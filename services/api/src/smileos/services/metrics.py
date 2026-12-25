"""How well the AI is doing: what dentists made of its drafts, how long it takes, and the last quality checks."""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import Integer, case, func, select

from smileos.container import Container
from smileos.core.security import Principal
from smileos.db.models import CarePlan, LLMCallRecord, Scan
from smileos.services.scans import require_dentist

WINDOW_DAYS = 30
LAST_CALLS = 48  # per kind of call


async def clinic_metrics(c: Container, principal: Principal) -> dict[str, Any]:
    """Plans and photos are the clinic's own. Model calls carry no clinic, so those are the whole server's."""
    clinic = require_dentist(principal)
    call = LLMCallRecord
    kind = (call.operation, call.model)
    recently = call.created_at > func.now() - func.make_interval(0, 0, 0, WINDOW_DAYS)
    newest_first = func.row_number().over(partition_by=kind, order_by=call.created_at.desc())
    last = (
        select(*kind, call.created_at, call.latency_ms, call.ok, call.repairs, newest_first.label("nth"))
        .where(recently)
        .subquery()
    )
    level = Scan.triage["level"].astext
    async with c.sessionmaker() as session:
        kinds = await session.execute(
            select(
                *kind,
                func.count(),
                func.avg(call.ok.cast(Integer)),
                func.percentile_cont(0.5).within_group(call.latency_ms).filter(call.ok),
                func.percentile_cont(0.95).within_group(call.latency_ms).filter(call.ok),
                func.sum(call.prompt_tokens),
                func.sum(call.completion_tokens),
                func.avg(call.repairs),
            )
            .where(recently)
            .group_by(*kind)
        )
        calls = await session.execute(select(last).where(last.c.nth <= LAST_CALLS).order_by(last.c.created_at))
        photos = await session.execute(select(level, func.count()).where(Scan.clinic_slug == clinic).group_by(level))
        previews = select(func.avg(case((Scan.preview_applied, 1.0), else_=0.0))).where(Scan.clinic_slug == clinic)
        plans = await session.execute(
            select(CarePlan.status, func.count()).join(Scan).where(Scan.clinic_slug == clinic).group_by(CarePlan.status)
        )
        edited = select(func.count()).select_from(CarePlan).join(Scan)
        beats: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for op, model, at, ms, ok, repairs, _ in calls:
            beats.setdefault((op, model), []).append({"at": at, "ms": ms, "ok": ok, "repairs": repairs})
        return {
            "window_days": WINDOW_DAYS,
            "llm": [
                {
                    "operation": op,
                    "model": model,
                    "calls": n,
                    "success_rate": round(float(ok or 0), 3),
                    "p50_ms": int(p50 or 0),
                    "p95_ms": int(p95 or 0),
                    "prompt_tokens": int(pt or 0),
                    "completion_tokens": int(ct or 0),
                    "avg_repairs": round(float(rep or 0), 3),
                    "last": beats.get((op, model), []),
                }
                for op, model, n, ok, p50, p95, pt, ct, rep in kinds
            ],
            "triage": dict(photos.tuples().all()),
            "plans": dict(plans.tuples().all()),
            "plans_edited": await session.scalar(edited.where(Scan.clinic_slug == clinic, CarePlan.edited)) or 0,
            "preview_rate": round(float(await session.scalar(previews) or 0), 3),
            "checks": _latest_checks(c),
        }


def _latest_checks(c: Container) -> dict[str, Any] | None:
    """The last published run of `evals`. It comes with the code, so it's about the version that's running."""
    path = c.settings.eval_results
    return json.loads(path.read_text()) if path.exists() else None
