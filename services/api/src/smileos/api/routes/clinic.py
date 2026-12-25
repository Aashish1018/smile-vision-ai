"""The dentist's side: review queue, plan decisions, and how well the AI is doing."""

from __future__ import annotations

import uuid

from fastapi import APIRouter

from smileos.api.deps import ContainerDep, PrincipalDep
from smileos.api.schemas import MetricsOut, PlanOut, ReviewIn, ScanOut
from smileos.services import plans
from smileos.services.metrics import clinic_metrics

router = APIRouter(prefix="/api/clinic", tags=["clinic"])


@router.get("/reviews", response_model=list[ScanOut])
async def review_queue(c: ContainerDep, principal: PrincipalDep) -> list[ScanOut]:
    pending = await plans.pending_reviews(c, principal)
    out = []
    for p in pending:
        scan = p.scan
        scan.plan = p
        out.append(ScanOut.of(scan, c.catalog))
    return out


@router.post("/plans/{plan_id}/review", response_model=PlanOut)
async def review(plan_id: uuid.UUID, body: ReviewIn, c: ContainerDep, principal: PrincipalDep) -> PlanOut:
    plan = await plans.review_plan(
        c, principal, plan_id, body.action, body.notes, body.draft.model_dump() if body.draft else None
    )
    return PlanOut.of(plan)


@router.get("/metrics", response_model=MetricsOut)
async def metrics(c: ContainerDep, principal: PrincipalDep) -> MetricsOut:
    """What dentists made of the AI's drafts, how fast and reliable it is, and the last quality checks."""
    return MetricsOut.model_validate(await clinic_metrics(c, principal))
