from __future__ import annotations

import json
import uuid
from collections.abc import Awaitable, Callable
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, Response, UploadFile
from pydantic import ValidationError
from sse_starlette import EventSourceResponse

from smileos.api.deps import ContainerDep, PrincipalDep, RateLimiter, YourContainerDep
from smileos.api.schemas import LookIn, PlanOut, ScanOut, ShareIn
from smileos.api.streams import Send, streamed
from smileos.container import Container
from smileos.core.errors import BadRequest, NotFound
from smileos.core.security import Principal
from smileos.db.models import Scan
from smileos.services import plans, scans
from smileos.vision.measured import Measured
from smileos.vision.screening import StageCallback

router = APIRouter(prefix="/api/scans", tags=["scans"])
scan_limit = RateLimiter(limit=20, window_s=3600)


_EVENTS = (
    "Server-sent events: `stage` (normalizing → screening → scoring → preview → saving), "
    "then `scan` with the result, or `error`."
)


def _stream(c: Container, work: Callable[[StageCallback], Awaitable[Scan]]) -> EventSourceResponse:
    async def run(send: Send) -> None:
        async def on_stage(stage: str) -> None:
            await send("stage", json.dumps({"stage": stage}))

        await send("scan", ScanOut.of(await work(on_stage), c.catalog, include_plan=False).model_dump_json())

    return streamed(run, crashed="scan_crashed")


@router.post("", summary="Upload a smile photo and stream screening progress", description=_EVENTS)
async def create_scan(
    c: YourContainerDep,
    principal: Annotated[Principal, Depends(scan_limit)],
    image: UploadFile,
    clinic: Annotated[str, Form()],
    teeth: Annotated[
        str | None, Form(max_length=60_000, description="What the phone measured, as JSON. See `Measured`.")
    ] = None,
) -> EventSourceResponse:
    raw = await image.read(c.settings.max_upload_bytes + 1)
    if len(raw) > c.settings.max_upload_bytes:
        raise BadRequest(f"Photos must be under {c.settings.max_upload_bytes // (1024 * 1024)} MB.")
    try:
        measured = Measured.model_validate_json(teeth) if teeth else None
    except ValidationError as exc:
        raise BadRequest("The measured teeth don't make sense.", detail=str(exc)) from exc
    return _stream(c, lambda on_stage: scans.create_scan(c, principal, clinic, raw, on_stage, measured))


@router.post("/{scan_id}/look", summary="Look again at a photo that has no plan yet", description=_EVENTS)
async def look_again(
    scan_id: uuid.UUID, body: LookIn, c: YourContainerDep, principal: Annotated[Principal, Depends(scan_limit)]
) -> EventSourceResponse:
    return _stream(c, lambda on_stage: scans.look_again(c, principal, scan_id, on_stage, body.teeth))


@router.get("", response_model=list[ScanOut])
async def list_scans(c: ContainerDep, principal: PrincipalDep) -> list[ScanOut]:
    return [ScanOut.of(s, c.catalog) for s in await scans.list_scans(c, principal)]


@router.get("/{scan_id}", response_model=ScanOut)
async def get_scan(scan_id: uuid.UUID, c: ContainerDep, principal: PrincipalDep) -> ScanOut:
    return ScanOut.of(await scans.get_scan(c, principal, scan_id), c.catalog)


@router.get("/{scan_id}/image/{kind}", response_class=Response, responses={200: {"content": {"image/jpeg": {}}}})
async def get_image(
    scan_id: uuid.UUID, kind: Literal["original", "preview"], c: ContainerDep, principal: PrincipalDep
) -> Response:
    scan = await scans.get_scan(c, principal, scan_id)
    key = scan.original_key if kind == "original" else scan.preview_key
    if key is None or (kind == "preview" and scan.escalated):
        raise NotFound()
    return Response(
        await c.objects.get(key), media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"}
    )


@router.delete("/{scan_id}", status_code=204)
async def delete_scan(scan_id: uuid.UUID, c: ContainerDep, principal: PrincipalDep) -> Response:
    await scans.delete_scan(c, principal, scan_id)
    return Response(status_code=204)


@router.put("/{scan_id}/share", response_model=ScanOut)
async def share_scan(scan_id: uuid.UUID, body: ShareIn, c: ContainerDep, principal: PrincipalDep) -> ScanOut:
    if body.enabled and not body.consent:
        raise BadRequest("Sharing requires your explicit consent.")
    await scans.set_sharing(c, principal, scan_id, body.enabled)
    return ScanOut.of(await scans.get_scan(c, principal, scan_id), c.catalog)


@router.post("/{scan_id}/plan", response_model=PlanOut, summary="Generate (or fetch) the AI care-plan draft")
async def create_plan(scan_id: uuid.UUID, c: YourContainerDep, principal: PrincipalDep) -> PlanOut:
    return PlanOut.of(await plans.generate_plan(c, principal, scan_id))
