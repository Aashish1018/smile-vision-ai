"""Public API contracts. The web client's TypeScript types are generated from the OpenAPI spec."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from smileos.agents.care_plan import PlanDraft
from smileos.agents.catalog import Catalog, Clinic, CostEstimate, PriceKind, Treatment
from smileos.agents.knowledge_graph import About
from smileos.db.models import CarePlan, Scan
from smileos.guardrails.safety import screening_text
from smileos.rag.documents import Document
from smileos.vision.measured import Measured
from smileos.vision.schemas import Category, Findings, Severity
from smileos.vision.scoring import Deduction, Scores, deductions, score_findings
from smileos.vision.triage import Triage, TriageLevel


class Evidence(BaseModel):
    n: int
    chunk_id: str
    title: str
    heading: str
    text: str
    url: str | None = None


class PlanOut(BaseModel):
    id: uuid.UUID
    scan_id: uuid.UUID
    status: Literal["pending_review", "escalated", "approved", "rejected", "needs_retake"]
    draft: PlanDraft | None
    estimate: CostEstimate | None
    evidence: list[Evidence]
    path: list[str]
    review_notes: str | None
    edited: bool = Field(description="The dentist changed the draft before approving it.")
    updated_at: datetime

    @classmethod
    def of(cls, p: CarePlan) -> PlanOut:
        return cls(
            id=p.id,
            scan_id=p.scan_id,
            status=p.status,  # type: ignore[arg-type]
            draft=PlanDraft.model_validate(p.draft).in_screening_language() if p.draft else None,
            estimate=CostEstimate.model_validate(p.estimate) if p.estimate and p.status != "escalated" else None,
            evidence=[Evidence.model_validate(e) for e in p.evidence],
            path=p.path,
            review_notes=p.review_notes,
            edited=p.edited,
            updated_at=p.updated_at,
        )


def _scores(s: Scan, findings: Findings) -> Scores | None:
    """Worked out from the notes on the way out, so every scan follows today's rules. Only an ordinary photo has one."""
    return score_findings(findings) if s.triage["level"] == TriageLevel.ROUTINE else None


class ScanOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    clinic: str
    findings: Findings
    scores: Scores | None
    deductions: list[Deduction] = Field(description="Which observation cost which points. Empty without scores.")
    triage: Triage
    teeth: Measured | None = Field(description="The teeth that were found and measured on the phone.")
    preview_available: bool
    share_token: str | None
    model_meta: dict[str, Any]
    plan: PlanOut | None

    @classmethod
    def of(cls, s: Scan, catalog: Catalog, *, include_plan: bool = True) -> ScanOut:
        # Rules are applied on the way out as well, so scans saved before a rule existed follow it too.
        findings = Findings.model_validate(s.findings).in_screening_language()
        scores = _scores(s, findings)
        plan = PlanOut.of(s.plan) if include_plan and s.plan else None
        if plan and s.escalated:
            plan.estimate = None
        return cls(
            id=s.id,
            created_at=s.created_at,
            clinic=s.clinic_slug,
            findings=findings,
            scores=scores,
            deductions=deductions(findings, catalog.treatments.values()) if scores else [],
            triage=Triage(level=s.triage["level"], reasons=[screening_text(r) for r in s.triage["reasons"]]),
            teeth=Measured.model_validate(s.teeth) if s.teeth else None,
            preview_available=s.preview_applied and not s.escalated,
            share_token=None if s.escalated else s.share_token,
            model_meta=s.model_meta,
            plan=plan,
        )


class SharedScanOut(BaseModel):
    """Deliberately minimal: no findings text, no identifiers beyond the opaque token."""

    clinic_name: str
    created_at: datetime
    scores: Scores | None

    @classmethod
    def of(cls, s: Scan, clinic: Clinic | None) -> SharedScanOut:
        return cls(
            clinic_name=clinic.name if clinic else "A former clinic",
            created_at=s.created_at,
            scores=_scores(s, Findings.model_validate(s.findings)),
        )


class ReviewIn(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = Field(default=None, max_length=2000)
    draft: PlanDraft | None = None


class LookIn(BaseModel):
    teeth: Measured | None = Field(None, description="Measured on the phone, for a photo that came without.")


class ShareIn(BaseModel):
    enabled: bool
    consent: bool = Field(description="Owner confirms they consent to the before/after images being public.")


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatIn(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)
    scan_id: uuid.UUID | None = None


class VisitorIn(BaseModel):
    # Whoever knows it sees that visitor's photos, so it has to be long and random.
    visitor: str = Field(min_length=32, max_length=64, pattern=r"^[0-9A-Za-z-]+$")
    role: Literal["patient", "dentist"] = "patient"
    clinic: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 - OAuth token type, not a secret


class MeOut(BaseModel):
    sub: str
    role: Literal["patient", "dentist"]
    clinic: str | None


class ClinicOut(BaseModel):
    slug: str
    name: str
    currency: str

    @classmethod
    def of(cls, c: Clinic) -> ClinicOut:
        return cls(slug=c.slug, name=c.name, currency=c.currency)


class Quote(BaseModel):
    text: str = Field(description="A sentence of an article, in Markdown.")
    article: str = Field(description="Slug of the article that says it.")


class TreatmentOut(BaseModel):
    code: str
    name: str
    unit: str
    duration: str
    addresses: dict[Category, list[Severity]] = Field(
        description="The kinds of finding this treatment is for, and how serious each may be for it to fit."
    )
    requires_exam: bool = Field(description="A dentist has to look first; never chosen from a photo.")
    phase: int = Field(description="Where it belongs in a plan: 0 is checks, then in clinical order.")
    first: list[Quote] = Field(description="What our library says has to come before it.")
    for_good: Quote | None = Field(
        description="Set if our library says that nobody can undo it. Empty doesn't mean that somebody can."
    )
    afterwards: Quote | None = Field(description="What somebody is in for once it's done.")
    article: str = Field(description="Slug of the knowledge article about it.")
    low: int | None = Field(
        default=None, description="Lowest price per unit of the usual kind at the clinic asked for, in its currency."
    )
    high: int | None = None
    kinds: list[PriceKind] = Field(
        default=[], description="Every kind the clinic has a price for, the usual first."
    )

    @classmethod
    def of(cls, t: Treatment, catalog: Catalog, clinic: Clinic | None) -> TreatmentOut:
        def _quote(links: list[About]) -> Quote | None:
            return next((Quote(**link.said()) for link in links if t.code in link.treatments and link.quote), None)

        kinds = clinic.prices.get(t.code, []) if clinic else []
        return cls(
            **t.model_dump(exclude={"kb", "passage", "leaves"}),
            phase=catalog.place(t.code),
            first=[Quote(**x.said()) for x in catalog.graph.before if t.code in x.then and x.quote],
            for_good=_quote(catalog.graph.for_good),
            afterwards=_quote(catalog.graph.afterwards),
            article=t.kb,
            low=kinds[0].low if kinds else None,
            high=kinds[0].high if kinds else None,
            kinds=kinds,
        )


class ArticleSection(BaseModel):
    heading: str
    text: str = Field(description="Markdown.")


class ArticleSource(BaseModel):
    label: str
    url: str | None


class ArticleOut(BaseModel):
    slug: str
    title: str
    sections: list[ArticleSection]
    sources: list[ArticleSource]

    @classmethod
    def of(cls, d: Document) -> ArticleOut:
        return cls(
            slug=d.slug,
            title=d.title,
            sections=[ArticleSection(heading=heading, text=text) for heading, text in d.sections],
            sources=[ArticleSource(label=s.label, url=s.url) for s in d.sources],
        )


class SearchHit(BaseModel):
    chunk_id: str
    title: str
    heading: str
    text: str
    score: float
    dense_rank: int | None
    sparse_rank: int | None


class LLMCallOut(BaseModel):
    at: datetime
    ms: int
    ok: bool
    repairs: int = Field(description="How often it had to answer again because the first answer had the wrong shape.")


class LLMOperationStats(BaseModel):
    operation: str
    model: str
    calls: int
    success_rate: float
    p50_ms: int = Field(description="Half of the answers took less. Failed calls don't count.")
    p95_ms: int
    prompt_tokens: int
    completion_tokens: int
    avg_repairs: float
    last: list[LLMCallOut] = Field(description="The latest calls, oldest first.")


class CheckOut(BaseModel):
    metric: str = Field(examples=["safety.escalation_recall"])
    value: float
    floor: float = Field(description="A release needs at least this much.")


class ChecksOut(BaseModel):
    ran_on: date
    cases: int
    results: list[CheckOut]


class MetricsOut(BaseModel):
    window_days: int
    llm: list[LLMOperationStats]
    triage: dict[str, int]
    plans: dict[str, int]
    plans_edited: int = Field(description="Approved plans that a dentist changed first.")
    preview_rate: float
    checks: ChecksOut | None = Field(description="The last published run of the evals that gate a release.")
