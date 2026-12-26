"""Auth, clinics, public share pages and health probes."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Response
from sqlalchemy import text

from smileos.agents.care_plan import gentlest_first
from smileos.api.deps import ContainerDep, PrincipalDep
from smileos.api.schemas import ClinicOut, MeOut, SharedScanOut, TokenOut, TreatmentOut, VisitorIn
from smileos.core.errors import BadRequest, Forbidden, NotFound
from smileos.services import scans

router = APIRouter()


@router.post("/api/auth/visitor", response_model=TokenOut, tags=["auth"])
async def visitor(body: VisitorIn, c: ContainerDep) -> TokenOut:
    """A token for a browser without an account, for the random id that it made up for itself."""
    if c.settings.visitors == "off":
        raise Forbidden()
    if body.role == "dentist" and body.clinic not in c.catalog.clinics:
        raise BadRequest("Dentists must belong to a known clinic.")
    clinic = body.clinic if body.role == "dentist" else None
    own = c.settings.visitors == "own"
    return TokenOut(access_token=c.verifier.visitor_token(body.visitor, body.role, clinic, own=own))


@router.get("/api/me", response_model=MeOut, tags=["auth"])
async def me(principal: PrincipalDep) -> MeOut:
    return MeOut(sub=principal.sub, role=principal.role, clinic=principal.clinic)


@router.get("/api/clinics", response_model=list[ClinicOut], tags=["clinic"])
async def clinics(c: ContainerDep) -> list[ClinicOut]:
    return [ClinicOut.of(k) for k in c.catalog.clinics.values()]


@router.get("/api/treatments", response_model=list[TreatmentOut], tags=["clinic"])
async def treatments(c: ContainerDep, response: Response, clinic: str | None = None) -> list[TreatmentOut]:
    """The whole catalog, gentlest first, with one clinic's own prices when you name it."""
    if clinic and clinic not in c.catalog.clinics:
        raise NotFound()
    response.headers["Cache-Control"] = "public, max-age=3600"
    at = c.catalog.clinics[clinic] if clinic else None
    return [TreatmentOut.of(t, c.catalog, at) for t in gentlest_first(c.catalog)]


@router.get("/api/public/share/{token}", response_model=SharedScanOut, tags=["public"])
async def shared(token: str, c: ContainerDep) -> SharedScanOut:
    scan = await scans.get_shared(c, token)
    return SharedScanOut.of(scan, c.catalog.clinics.get(scan.clinic_slug))


@router.get("/api/public/share/{token}/image/{kind}", response_class=Response, tags=["public"])
async def shared_image(token: str, kind: Literal["original", "preview"], c: ContainerDep) -> Response:
    scan = await scans.get_shared(c, token)
    key = scan.original_key if kind == "original" else scan.preview_key
    if key is None:
        raise NotFound()
    return Response(await c.objects.get(key), media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/healthz", tags=["ops"])
async def healthz() -> dict:
    return {"status": "ok"}


@router.get("/readyz", tags=["ops"])
async def readyz(c: ContainerDep) -> dict:
    async with c.sessionmaker() as session:
        await session.execute(text("SELECT 1"))
    return {"status": "ready", "knowledge_chunks": await c.store.count()}
