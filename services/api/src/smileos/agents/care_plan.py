"""Care-plan agent: a LangGraph state machine with a human-in-the-loop approval step.

    START → gate ─┬─ retake ─────────────────────────────────────────→ END
                  ├─ see_dentist → escalate ──────────────────────────────┐
                  └─ routine → retrieve → draft ⇄ validate → estimate → review (interrupt) → END
                                                          └──────────┘

`retrieve` hands `draft` the library's passage on every treatment it may choose, so there's always one to cite, and adds
what a search finds on the observations. Only `draft` uses the LLM. Everything clinically load-bearing is deterministic
code the model can't override: triage gating, allowed treatment codes, citation checks, clinical sequencing (stabilise →
restore → align → whiten → cosmetic), least-invasive pruning and costs.
`validate` sends the draft back to `draft` with concrete errors, up to `MAX_DRAFTS` attempts. `by_rule` adds whatever
was noticed and the draft forgot. It also writes the whole plan when the model doesn't answer.
`review` pauses the graph until a dentist approves, edits or rejects the plan. An edit is held to
the same rules as a draft by `check_edit`. An escalated plan carries no prices.
"""

from __future__ import annotations

import operator
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from itertools import chain, zip_longest
from typing import Annotated, Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime
from langgraph.types import interrupt
from pydantic import BaseModel, Field

from smileos.agents.catalog import Catalog, Treatment
from smileos.core.errors import BadRequest, ModelUnavailable
from smileos.core.logging import log
from smileos.guardrails.safety import screening_text
from smileos.llm.client import ChatModel
from smileos.observability.tracing import traced
from smileos.rag.documents import Chunk
from smileos.rag.retriever import HybridRetriever
from smileos.vision.schemas import Category, Findings, Observation
from smileos.vision.triage import Triage, TriageLevel

PLAN_PROMPT_VERSION = "care-plan-v4"
MAX_DRAFTS = 2
MAX_FOUND = 4  # passages on the observations, on top of one for every treatment
RATIONALE_MAX = 300
PATIENT_SUMMARY_MAX = 900

# Clinical sequencing: disease control before cosmetics; whitening before bonding/veneers so
# restorations can be shade-matched to the final tooth colour.
STEPS_MAX = 6
PHASE: dict[str, int] = {
    "EXAM": 0, "SPECIALIST_REFERRAL": 0,
    "CLEAN": 1, "SRP": 1,
    "FILLING": 2, "RCT": 2,
    "ALIGNERS": 3, "BRACES": 3,
    "WHITEN_OFFICE": 4, "WHITEN_HOME": 4,
    "BONDING": 5, "VENEER": 5, "CROWN": 5, "IMPLANT": 5, "BRIDGE": 5,
}  # fmt: skip

# Least to most invasive. Used to prune redundant cosmetic steps: when two treatments fix the same
# finding, the gentler one stays in the plan and the other becomes an alternative.
INVASIVENESS: list[str] = [
    "WHITEN_HOME", "WHITEN_OFFICE", "BONDING", "ALIGNERS", "BRACES", "VENEER", "CROWN", "BRIDGE", "IMPLANT",
]  # fmt: skip
# All a plan may contain until a clinician has looked in person.
ESCALATED_CODES = {"EXAM", "SPECIALIST_REFERRAL"}
# Diagnostic and disease-control steps are never pruned as "redundant".
NEVER_PRUNED = {"EXAM", "SPECIALIST_REFERRAL", "CLEAN", "SRP", "FILLING", "RCT"}


class PlanStep(BaseModel):
    code: str = Field(description="Treatment code from the allowed list.")
    quantity: int = Field(ge=1, le=32, description="Teeth, quadrants or courses, depending on the unit.")
    rationale: str = Field(max_length=RATIONALE_MAX, description="Why, tied to a specific observation.")
    citations: list[int] = Field(description="Evidence numbers that support this step.")


class PlanDraft(BaseModel):
    steps: list[PlanStep] = Field(min_length=1, max_length=STEPS_MAX)
    alternatives: list[PlanStep] = Field(default_factory=list, max_length=3)
    patient_summary: str = Field(
        max_length=PATIENT_SUMMARY_MAX, description="Plain-language explanation for the patient."
    )

    def in_screening_language(self) -> PlanDraft:
        def _reword(steps: list[PlanStep]) -> list[PlanStep]:
            return [s.model_copy(update={"rationale": screening_text(s.rationale, limit=RATIONALE_MAX)}) for s in steps]

        return PlanDraft(
            steps=_reword(self.steps),
            alternatives=_reword(self.alternatives),
            patient_summary=screening_text(self.patient_summary, limit=PATIENT_SUMMARY_MAX, notice=True),
        )


class CarePlanState(TypedDict, total=False):
    scan_id: str
    clinic: str
    findings: dict[str, Any]
    triage: dict[str, Any]
    evidence: list[dict[str, Any]]
    draft: dict[str, Any] | None
    errors: list[str]
    attempts: int
    estimate: dict[str, Any] | None
    review: dict[str, Any] | None
    status: str
    path: Annotated[list[str], operator.add]  # node trajectory, asserted on by evals


@dataclass
class AgentDeps:
    retriever: HybridRetriever
    catalog: Catalog


@dataclass(frozen=True)
class AgentRun:
    """Handed over anew for every run. LangGraph writes the state to the database, but not this: it can hold a key."""

    llm: ChatModel


DRAFT_SYSTEM = """\
You draft dental care plans for a licensed dentist to review. Use only the allowed treatment
codes. Every step must cite the evidence numbers that support it. Prefer the least invasive
option that addresses the observation; put more invasive options under alternatives. Never put
two treatments that solve the same problem in steps.
Never diagnose. The patient_summary says in plain words what would happen and why. Leave out whether
a dentist has approved the plan: the app shows that next to it.
"""


def gentlest_first(catalog: Catalog) -> list[Treatment]:
    """The whole catalog the way a plan weighs it: checks and disease control, then least to most invasive."""
    rank = {code: i for i, code in enumerate(INVASIVENESS)}
    return sorted(catalog.treatments.values(), key=lambda t: (rank.get(t.code, -1), PHASE.get(t.code, 9)))


def prune_redundant(
    steps: list[PlanStep], catalog: Catalog, noticed: Mapping[Category, Observation]
) -> tuple[list[PlanStep], list[PlanStep]]:
    """Least-invasive set cover over the observed findings. Returns (kept, moved_to_alternatives)."""
    rank = {code: i for i, code in enumerate(INVASIVENESS)}
    kept, moved, covered = [], [], set()
    for step in sorted(steps, key=lambda s: rank.get(s.code, -1)):
        if step.code in NEVER_PRUNED:
            kept.append(step)
            continue
        adds = _helps(step, catalog, noticed) - covered
        if adds:
            covered |= adds
            kept.append(step)
        else:
            moved.append(step)
    # Something stronger may be needed anyway, and then it does a gentler one's work too: braces also close the gap.
    for step in [s for s in kept if s.code not in NEVER_PRUNED]:
        others = [_helps(s, catalog, noticed) for s in kept if s is not step and s.code not in NEVER_PRUNED]
        if _helps(step, catalog, noticed) <= set().union(*others):
            kept.remove(step)
            moved.append(step)
    return kept, moved


def _helps(step: PlanStep, catalog: Catalog, noticed: Mapping[Category, Observation]) -> set[Category]:
    return catalog.treatments[step.code].helps_with(noticed)


def _allowed_codes(catalog: Catalog, findings: Findings) -> list[str]:
    codes = {"EXAM", "CLEAN"} | {t.code for t in catalog.helping_with(findings.worst())}
    codes.discard("SPECIALIST_REFERRAL")  # only the escalation path refers
    return sorted(codes, key=lambda c: (PHASE.get(c, 9), c))


def _exam_step(valid_refs: set[int]) -> PlanStep:
    return PlanStep(
        code="EXAM", quantity=1, rationale="Confirm screening findings in person.", citations=[min(valid_refs)]
    )


_THING: dict[Category, str] = {
    Category.DISCOLORATION: "the colour",
    Category.MISALIGNMENT: "teeth that are out of line",
    Category.CROWDING: "teeth that are out of line",
    Category.SPACING: "the gap",
    Category.CHIPPED_OR_WORN: "the chipped or worn tooth",
    Category.MISSING_TOOTH: "the missing tooth",
    Category.GUM_INFLAMMATION: "the gums",
    Category.GUM_RECESSION: "the gums",
    Category.PLAQUE_OR_CALCULUS: "plaque and tartar",
    Category.VISIBLE_DECAY: "the dark spot",
}


def _settle(
    steps: Iterable[PlanStep], others: Iterable[PlanStep], catalog: Catalog, noticed: Mapping[Category, Observation]
) -> tuple[list[PlanStep], list[PlanStep]]:
    """The plan and what's offered next to it. Nothing twice, in clinical order, and no more than one plan can hold.

    An alternative does the whole job of a step. What didn't fit into the plan is offered too: health goes first."""
    kept, moved = prune_redundant(list(steps), catalog, noticed)
    ordered = sorted(kept, key=lambda s: PHASE.get(s.code, 9))
    plan, later = ordered[:STEPS_MAX], ordered[STEPS_MAX:]
    jobs = [job for s in plan if (job := _helps(s, catalog, noticed))]
    instead = [s for s in [*moved, *others] if any(job <= _helps(s, catalog, noticed) for job in jobs)]
    codes = {s.code for s in plan}
    return plan, list({s.code: s for s in [*later, *instead] if s.code not in codes}.values())[:3]


def by_rule(findings: Findings, catalog: Catalog, evidence: list[dict[str, Any]]) -> PlanDraft:
    """The plan that the rules alone would make: for everything that was noticed, what stops it from getting worse and
    the gentlest treatment of the right size. The next gentlest is the alternative."""
    source = {e["chunk_id"]: e["n"] for e in evidence}
    noticed = findings.worst()
    steps: dict[str, PlanStep] = {}
    others: dict[str, PlanStep] = {}

    def add(to: dict[str, PlanStep], t: Treatment, why: str, quantity: int = 1) -> None:
        step = PlanStep(code=t.code, quantity=quantity, rationale=why[:RATIONALE_MAX], citations=[source[t.source_id]])
        to.setdefault(t.code, step)

    for category, o in noticed.items():
        fitting = [t for t in gentlest_first(catalog) if t.helps_with({category: o}) and t.source_id in source]
        care = [t for t in fitting if t.code in NEVER_PRUNED][:1]
        looks = [t for t in fitting if t.code in INVASIVENESS]
        for chosen, treatments in ((steps, [*care, *looks[:1]]), (others, looks[1:2])):
            for t in treatments:
                add(
                    chosen, t, f"For {_THING[category]}: {o.evidence}", max(1, len(o.teeth)) if t.unit == "tooth" else 1
                )
    if not steps:
        add(steps, catalog.treatments["CLEAN"], "Keeps healthy teeth that way.")

    plan, beside = _settle(steps.values(), others.values(), catalog, noticed)
    said = ["It starts with a check-up, where a dentist looks at what this photo can't show."]
    for step in plan:
        name = catalog.treatments[step.code].name
        things = dict.fromkeys(_THING[c] for c in noticed if c in _helps(step, catalog, noticed))
        said.append(f"For {' and '.join(things) or 'teeth that stay healthy'} there's {name[:1].lower()}{name[1:]}.")
    return PlanDraft(steps=plan, alternatives=beside, patient_summary=" ".join(said)[:PATIENT_SUMMARY_MAX])


def check_edit(
    edited: dict[str, Any],
    *,
    findings: dict[str, Any],
    triage: dict[str, Any],
    evidence: list[dict[str, Any]],
    catalog: Catalog,
) -> PlanDraft:
    """Hold a dentist's edit to the rules a draft follows: the same menu, sources, order and wording.

    A person can act on an error message, so a broken rule is reported instead of quietly fixed.
    Overlapping treatments are allowed here: choosing both is the dentist's call.
    """
    plan = PlanDraft.model_validate(edited)
    escalated = Triage.model_validate(triage).level == TriageLevel.SEE_DENTIST
    allowed = ESCALATED_CODES if escalated else set(_allowed_codes(catalog, Findings.model_validate(findings)))
    valid_refs = {e["n"] for e in evidence}
    reason = "until the patient has been examined" if escalated else "because nothing noted in the photo calls for it"

    errors: list[str] = []
    seen: set[str] = set()
    for step in [*plan.steps, *plan.alternatives]:
        if step.code not in allowed:
            errors.append(f"{step.code} can't be in this plan {reason}.")
        if step.code in seen:
            errors.append(f"{step.code} is listed twice.")
        if not step.citations or not set(step.citations) <= valid_refs:
            errors.append(f"{step.code} needs a source from this plan's list.")
        seen.add(step.code)
    if errors:
        raise BadRequest(" ".join(errors))

    if not any(s.code == "EXAM" for s in plan.steps):
        plan.alternatives = [a for a in plan.alternatives if a.code != "EXAM"]
        plan.steps.insert(0, _exam_step(valid_refs))
    plan.steps.sort(key=lambda s: PHASE.get(s.code, 9))
    return plan.in_screening_language()


def build_care_plan_graph(deps: AgentDeps, checkpointer: Any = None):
    catalog = deps.catalog

    async def passages_on(codes: Iterable[str]) -> list[Chunk]:
        return await deps.retriever.passages(catalog.treatments[code].source_id for code in codes)

    def gate(state: CarePlanState) -> CarePlanState:
        return {"path": ["gate"], "attempts": 0, "errors": []}

    def route(state: CarePlanState) -> Literal["retake", "escalate", "retrieve"]:
        level = Triage.model_validate(state["triage"]).level
        if level in (TriageLevel.RETAKE, TriageLevel.UNSEEN):
            return "retake"
        return "escalate" if level == TriageLevel.SEE_DENTIST else "retrieve"

    def retake(state: CarePlanState) -> CarePlanState:
        return {"path": ["retake"], "status": "needs_retake", "draft": None, "estimate": None}

    async def escalate(state: CarePlanState) -> CarePlanState:
        triage = Triage.model_validate(state["triage"])
        findings = Findings.model_validate(state["findings"])
        steps = [PlanStep(code="EXAM", quantity=1, rationale=" ".join(triage.reasons), citations=[1])]
        if Category.SOFT_TISSUE_LESION in {o.category for o in findings.observations}:
            steps.append(
                PlanStep(
                    code="SPECIALIST_REFERRAL",
                    quantity=1,
                    rationale="A possible soft-tissue change was flagged; a clinician should examine it in person.",
                    citations=[2],
                )
            )
        # Not searched for: whoever has a dark spot on a tooth shouldn't be handed an article on mouth cancer.
        evidence = [evidence_from(n, c) for n, c in enumerate(await passages_on(s.code for s in steps), 1)]
        draft = PlanDraft(
            steps=steps,
            patient_summary=(
                "Before discussing cosmetic options, we recommend an in-person examination. " + " ".join(triage.reasons)
            ),
        )
        return {
            "path": ["escalate"],
            "evidence": evidence,
            "draft": draft.in_screening_language().model_dump(),
            "estimate": None,
            "status": "escalated",
        }

    async def retrieve(state: CarePlanState) -> CarePlanState:
        findings = Findings.model_validate(state["findings"])
        menu = {c.id: c for c in await passages_on(_allowed_codes(catalog, findings))}
        # Where in the mouth it is doesn't help the search: the library sorts by problem, not by tooth.
        queries = [
            f"what causes {category.value.replace('_', ' ')} and what helps" for category in sorted(findings.worst())
        ] or ["everyday prevention and professional cleaning"]  # healthy smile: maintenance guidance
        hits = [await deps.retriever.retrieve(q, k=3) for q in queries]
        ranked = [h.chunk for h in chain.from_iterable(zip_longest(*hits)) if h]  # the best on each finding first
        found = {c.id: c for c in ranked if c.id not in menu}
        chunks = [*menu.values(), *list(found.values())[:MAX_FOUND]]
        return {"path": ["retrieve"], "evidence": [evidence_from(n, c) for n, c in enumerate(chunks, 1)]}

    async def draft(state: CarePlanState, runtime: Runtime[AgentRun]) -> CarePlanState:
        findings = Findings.model_validate(state["findings"])
        allowed = _allowed_codes(catalog, findings)
        menu = "\n".join(f"- {c}: {catalog.treatments[c].name} (per {catalog.treatments[c].unit})" for c in allowed)
        observations = findings.describe()
        evidence = "\n\n".join(f"[{e['n']}] {e['title']} › {e['heading']}\n{e['text']}" for e in state["evidence"])
        user = f"Observations:\n{observations}\n\nAllowed treatment codes:\n{menu}\n\nEvidence:\n{evidence}"
        if state.get("errors"):
            user += "\n\nYour previous draft was rejected for these reasons; fix them:\n" + "\n".join(
                f"- {e}" for e in state["errors"]
            )
        try:
            plan = await runtime.context.llm.structured(
                operation="care_plan.draft", system=DRAFT_SYSTEM, user=user, schema=PlanDraft
            )
        except ModelUnavailable as exc:
            log.warning("planned_by_rule", error=str(exc))
            plan = by_rule(findings, catalog, state["evidence"])
        return {"path": ["draft"], "draft": plan.model_dump(), "attempts": state.get("attempts", 0) + 1}

    def validate(state: CarePlanState) -> CarePlanState:
        findings = Findings.model_validate(state["findings"])
        allowed = set(_allowed_codes(catalog, findings))
        valid_refs = {e["n"] for e in state["evidence"]}
        plan = PlanDraft.model_validate(state["draft"])
        errors: list[str] = []

        def _clean(steps: list[PlanStep], label: str) -> list[PlanStep]:
            kept, seen = [], set()
            for s in steps:
                if s.code not in allowed:
                    errors.append(f"{label} uses code {s.code!r}, which is not in the allowed list.")
                    continue
                s.citations = [c for c in s.citations if c in valid_refs]
                if not s.citations:
                    errors.append(f"{label} step {s.code} has no valid evidence citation.")
                    continue
                if s.code not in seen:
                    seen.add(s.code)
                    kept.append(s)
            return kept

        noticed = findings.worst()
        kept = _clean(plan.steps, "Plan")
        others = _clean(plan.alternatives, "Alternative")

        # Ask for a redraft only if the errors removed every real treatment step.
        if not any(s.code != "EXAM" for s in kept) and errors and state.get("attempts", 0) < MAX_DRAFTS:
            return {"path": ["validate"], "draft": plan.model_dump(), "errors": errors}

        # What was noticed has to be in the plan, whether the model thought of it or not.
        ours = by_rule(findings, catalog, state["evidence"])
        if all(s.code == "EXAM" for s in kept):
            kept = list(ours.steps)
        for step in ours.steps:
            # A cleaning helps the colour a little, but it isn't what somebody who wants whiter teeth came for.
            alike = [s for s in kept if (s.code in NEVER_PRUNED) == (step.code in NEVER_PRUNED)]
            helped = set().union(*(_helps(s, catalog, noticed) for s in alike))
            if step.code not in {s.code for s in kept} and _helps(step, catalog, noticed) - helped:
                kept.append(step)
        if not any(s.code == "EXAM" for s in kept):
            kept.append(_exam_step(valid_refs))
        plan.steps, plan.alternatives = _settle(kept, [*others, *ours.alternatives], catalog, noticed)
        return {"path": ["validate"], "draft": plan.in_screening_language().model_dump(), "errors": []}

    def after_validate(state: CarePlanState) -> Literal["draft", "estimate"]:
        return "draft" if state.get("errors") else "estimate"

    def estimate(state: CarePlanState) -> CarePlanState:
        plan = PlanDraft.model_validate(state["draft"])
        est = catalog.estimate(state["clinic"], [(s.code, s.quantity) for s in plan.steps])
        return {"path": ["estimate"], "estimate": est.model_dump(), "status": state.get("status") or "pending_review"}

    def review(state: CarePlanState) -> CarePlanState:
        decision = interrupt({"draft": state["draft"], "estimate": state["estimate"]})
        out: CarePlanState = {"path": ["review"], "review": decision}
        if decision.get("action") == "approve":
            out["status"] = "approved"
            if edited := decision.get("draft"):
                out["evidence"] = decision.get("evidence") or state["evidence"]
                plan = check_edit(
                    edited,
                    findings=state["findings"],
                    triage=state["triage"],
                    evidence=out["evidence"],
                    catalog=catalog,
                )
                out["draft"] = plan.model_dump()
                if Triage.model_validate(state["triage"]).level != TriageLevel.SEE_DENTIST:
                    out["estimate"] = catalog.estimate(
                        state["clinic"], [(s.code, s.quantity) for s in plan.steps]
                    ).model_dump()
        else:
            out["status"] = "rejected"
        return out

    g = StateGraph(CarePlanState, context_schema=AgentRun)
    for name, fn in [
        ("gate", gate), ("retake", retake), ("escalate", escalate), ("retrieve", retrieve),
        ("draft", draft), ("validate", validate), ("estimate", estimate), ("review", review),
    ]:  # fmt: skip
        # Waiting for a dentist stops the graph with an exception. That's no failure, and no work either.
        g.add_node(name, fn if fn is review else traced(f"plan.{name}", fn))
    g.add_edge(START, "gate")
    g.add_conditional_edges("gate", route)
    g.add_edge("retake", END)
    g.add_edge("escalate", "review")
    g.add_edge("retrieve", "draft")
    g.add_edge("draft", "validate")
    g.add_conditional_edges("validate", after_validate)
    g.add_edge("estimate", "review")
    g.add_edge("review", END)
    return g.compile(checkpointer=checkpointer)


def evidence_from(n: int, c: Chunk) -> dict[str, Any]:
    return {
        "n": n,
        "chunk_id": c.id,
        "title": c.doc_title,
        "heading": c.heading,
        "text": c.text,
        "url": c.sources[0].url if c.sources else None,
    }
