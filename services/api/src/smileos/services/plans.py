"""Care-plan orchestration: run the agent graph to its review interrupt, persist the draft, and
resume it when a dentist decides. The graph checkpoint lives in Postgres, keyed by `thread_id`,
so a review can arrive days later or on a different replica.
"""

from __future__ import annotations

import uuid
from typing import Any, Literal

from langgraph.types import Command
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from smileos.agents.care_plan import AgentRun, check_edit, evidence_from
from smileos.agents.catalog import Catalog
from smileos.container import Container
from smileos.core.errors import BadRequest, Conflict, NotFound
from smileos.core.security import Principal
from smileos.db.models import CarePlan, Scan
from smileos.rag.retriever import HybridRetriever
from smileos.services.scans import get_scan, require_clinician, require_dentist


def _config(thread_id: str) -> dict[str, Any]:
    return {"configurable": {"thread_id": thread_id}}


def _require_prices(c: Container, scan: Scan) -> None:
    if scan.clinic_slug not in c.catalog.clinics:
        raise BadRequest("This clinic is no longer on SmileOS, so its prices can't be looked up.")


async def generate_plan(c: Container, principal: Principal, scan_id: uuid.UUID) -> CarePlan:
    scan = await get_scan(c, principal, scan_id)
    if scan.plan is not None:
        return scan.plan
    if scan.unseen:
        raise Conflict("Nobody has looked at this photo yet, so there's nothing to plan with.")
    _require_prices(c, scan)

    thread_id = f"care-plan:{scan.id}"
    state = await c.care_plan_graph.ainvoke(
        {"scan_id": str(scan.id), "clinic": scan.clinic_slug, "findings": scan.findings, "triage": scan.triage},
        _config(thread_id),
        context=AgentRun(llm=c.llm),
    )
    plan = CarePlan(
        scan_id=scan.id,
        thread_id=thread_id,
        status=state.get("status", "pending_review"),
        draft=state.get("draft"),
        estimate=state.get("estimate"),
        evidence=state.get("evidence", []),
        path=state.get("path", []),
    )
    async with c.sessionmaker.begin() as session:
        session.add(plan)
    return plan


async def pending_reviews(c: Container, principal: Principal) -> list[CarePlan]:
    clinic = require_dentist(principal)
    stmt = (
        select(CarePlan)
        .join(Scan)
        .options(selectinload(CarePlan.scan))
        .where(Scan.clinic_slug == clinic, CarePlan.status.in_(["pending_review", "escalated"]))
        .order_by(CarePlan.created_at)
    )
    async with c.sessionmaker() as session:
        return list((await session.execute(stmt)).scalars())


async def with_sources(
    draft: dict[str, Any], evidence: list[dict[str, Any]], *, catalog: Catalog, retriever: HybridRetriever
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """A step that the dentist added comes without a source. The library's passage on that treatment becomes one."""
    evidence = list(evidence)
    numbers = {e["chunk_id"]: e["n"] for e in evidence}

    async def _cite(step: dict[str, Any]) -> dict[str, Any]:
        treatment = catalog.treatments.get(step["code"])
        if step["citations"] or treatment is None:
            return step
        source = treatment.source_id
        if source not in numbers:
            passages = await retriever.passages([source])
            if not passages:
                return step
            numbers[source] = max(numbers.values(), default=0) + 1
            evidence.append(evidence_from(numbers[source], passages[0]))
        return {**step, "citations": [numbers[source]]}

    parts = {part: [await _cite(s) for s in draft.get(part, [])] for part in ("steps", "alternatives")}
    return {**draft, **parts}, evidence


async def review_plan(
    c: Container,
    principal: Principal,
    plan_id: uuid.UUID,
    action: Literal["approve", "reject"],
    notes: str | None,
    edited_draft: dict[str, Any] | None,
) -> CarePlan:
    clinic = require_clinician(principal)
    async with c.sessionmaker() as session:
        plan = await session.get(CarePlan, plan_id, options=[selectinload(CarePlan.scan)])
    if plan is None or plan.scan.clinic_slug != clinic:
        raise NotFound()
    if plan.status not in ("pending_review", "escalated"):
        raise Conflict("This plan has already been reviewed.")
    _require_prices(c, plan.scan)
    evidence = plan.evidence
    if edited_draft is not None:
        edited_draft, evidence = await with_sources(edited_draft, evidence, catalog=c.catalog, retriever=c.retriever)
        # Checked before resuming, so a refused edit leaves the review open for another try.
        check_edit(
            edited_draft,
            findings=plan.scan.findings,
            triage=plan.scan.triage,
            evidence=evidence,
            catalog=c.catalog,
        )

    state = await c.care_plan_graph.ainvoke(
        Command(resume={"action": action, "notes": notes, "draft": edited_draft, "evidence": evidence}),
        _config(plan.thread_id),
    )
    async with c.sessionmaker.begin() as session:
        plan = await session.get(CarePlan, plan_id)
        assert plan is not None
        plan.edited = action == "approve" and edited_draft is not None and edited_draft != plan.draft
        plan.status = state["status"]
        plan.draft = state.get("draft")
        plan.estimate = state.get("estimate")
        plan.evidence = state.get("evidence", plan.evidence)
        plan.path = state.get("path", plan.path)
        plan.reviewer_id = principal.sub
        plan.review_notes = notes
    return plan
