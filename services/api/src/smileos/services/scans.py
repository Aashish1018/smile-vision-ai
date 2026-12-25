"""Scan lifecycle and access control.

Access rules: patients see only their own scans. Dentists see scans submitted to their
clinic. Public share links expose only the before/after images and scores, and only after the
owner explicitly opts in.
"""

from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from smileos.container import Container
from smileos.core.errors import BadRequest, Conflict, Forbidden, NotFound
from smileos.core.security import Principal
from smileos.db.models import Scan
from smileos.vision.measured import Measured
from smileos.vision.screening import StageCallback, screen_photo
from smileos.vision.triage import TriageLevel


def _can_read(principal: Principal, scan: Scan) -> bool:
    if scan.owner_id == principal.sub:
        return True
    return principal.role == "dentist" and principal.clinic == scan.clinic_slug


async def create_scan(
    c: Container,
    principal: Principal,
    clinic_slug: str,
    raw: bytes,
    on_stage: StageCallback,
    measured: Measured | None = None,
) -> Scan:
    if clinic_slug not in c.catalog.clinics:
        raise BadRequest("Unknown clinic.")
    scan = Scan(id=uuid.uuid4(), owner_id=principal.sub, clinic_slug=clinic_slug)
    scan.teeth = measured.model_dump(mode="json") if measured else None
    return await _screen(c, scan, raw, measured, on_stage)


async def look_again(
    c: Container, principal: Principal, scan_id: uuid.UUID, on_stage: StageCallback, measured: Measured | None = None
) -> Scan:
    """The same photo once more. It's still there, and so is what was measured on it, unless there's something newer."""
    scan = await get_scan(c, principal, scan_id)
    if scan.owner_id != principal.sub:
        raise NotFound()
    if scan.plan is not None:
        raise Conflict("There's already a plan for this photo, so please start a new scan.")
    if measured:
        scan.teeth = measured.model_dump(mode="json")
    elif scan.teeth:
        measured = Measured.model_validate(scan.teeth)
    return await _screen(c, scan, await c.objects.get(scan.original_key), measured, on_stage)


async def _screen(c: Container, scan: Scan, raw: bytes, measured: Measured | None, on_stage: StageCallback) -> Scan:
    result = await screen_photo(
        raw,
        llm=c.llm,
        max_side=c.settings.max_image_side,
        measured=measured,
        patience_s=c.ais.patience(c.choice, c.settings.scan_patience_s),
        on_stage=on_stage,
    )

    await on_stage("saving")
    original_key = f"scans/{scan.id}/original.jpg"
    await c.objects.put(original_key, result.photo)
    preview_key = None
    if result.preview and result.preview.applied:
        preview_key = f"scans/{scan.id}/preview.jpg"
        await c.objects.put(preview_key, result.preview.image)
    scan.original_key, scan.preview_key, scan.preview_applied = original_key, preview_key, bool(preview_key)
    scan.findings = result.findings.model_dump(mode="json")
    scan.triage = result.triage.model_dump(mode="json")
    scan.model_meta = {
        "prompt_version": result.prompt_version,
        "latency_ms": result.latency_ms,
        "preview_method": result.preview.method if result.preview else None,
        "mask_coverage": result.preview.mask_coverage if result.preview else None,
        "looked": c.ais.who(c.choice) if result.looked else None,
    }
    async with c.sessionmaker.begin() as session:
        session.add(scan)
    return scan


async def get_scan(c: Container, principal: Principal, scan_id: uuid.UUID) -> Scan:
    async with c.sessionmaker() as session:
        scan = await session.get(Scan, scan_id, options=[selectinload(Scan.plan)])
    if scan is None:
        raise NotFound()
    if not _can_read(principal, scan):
        raise NotFound()  # don't reveal existence
    return scan


async def dentist_first(c: Container, principal: Principal) -> bool:
    """Does the newest photo that somebody looked at show something that can't wait? One that was too dark, or that got
    no answer, doesn't lift an earlier warning (apps/web does the same with `lastWord`)."""
    level = Scan.triage["level"].astext
    stmt = (
        select(level)
        .where(Scan.owner_id == principal.sub, level.in_([TriageLevel.ROUTINE, TriageLevel.SEE_DENTIST]))
        .order_by(Scan.created_at.desc())
        .limit(1)
    )
    async with c.sessionmaker() as session:
        return (await session.execute(stmt)).scalar() == TriageLevel.SEE_DENTIST


async def list_scans(c: Container, principal: Principal) -> list[Scan]:
    stmt = select(Scan).options(selectinload(Scan.plan)).order_by(Scan.created_at.desc()).limit(100)
    if principal.role == "dentist" and principal.clinic:
        stmt = stmt.where(Scan.clinic_slug == principal.clinic)
    else:
        stmt = stmt.where(Scan.owner_id == principal.sub)
    async with c.sessionmaker() as session:
        return list((await session.execute(stmt)).scalars())


async def delete_scan(c: Container, principal: Principal, scan_id: uuid.UUID) -> None:
    async with c.sessionmaker.begin() as session:
        scan = await session.get(Scan, scan_id)
        if scan is None or scan.owner_id != principal.sub:
            raise NotFound()
        await session.delete(scan)
    await c.objects.delete_prefix(f"scans/{scan_id}")


async def set_sharing(c: Container, principal: Principal, scan_id: uuid.UUID, enabled: bool) -> Scan:
    async with c.sessionmaker.begin() as session:
        scan = await session.get(Scan, scan_id)
        if scan is None or scan.owner_id != principal.sub:
            raise NotFound()
        if enabled and (scan.escalated or not scan.preview_applied):
            raise BadRequest("This scan has no preview to share.")
        scan.share_token = secrets.token_urlsafe(16) if enabled else None
        scan.shared_at = datetime.now(UTC) if enabled else None
    return scan


async def get_shared(c: Container, token: str) -> Scan:
    async with c.sessionmaker() as session:
        scan = (await session.execute(select(Scan).where(Scan.share_token == token))).scalar_one_or_none()
    if scan is None or scan.escalated:
        raise NotFound()
    return scan


def require_dentist(principal: Principal) -> str:
    if principal.role != "dentist" or not principal.clinic:
        raise Forbidden()
    return principal.clinic


def require_clinician(principal: Principal) -> str:
    """For decisions only a signed-in person may make. An agent acting for a clinic is refused."""
    if principal.is_agent:
        raise Forbidden("Only a signed-in dentist can review a care plan.")
    return require_dentist(principal)
