from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Form, Header, Response, UploadFile
from pydantic import Field, SecretStr, TypeAdapter, ValidationError

from smileos.api.deps import ContainerDep, RateLimiter
from smileos.core.errors import BadRequest
from smileos.core.security import Principal
from smileos.llm.providers import checked_key
from smileos.painting.looks import Look
from smileos.services.painting import paint_look
from smileos.vision.measured import Outline

router = APIRouter(prefix="/api/paint", tags=["try-on"])
paint_limit = RateLimiter(limit=30, window_s=3600)

_OUTLINES = TypeAdapter(Annotated[list[Outline], Field(min_length=1, max_length=40)])


def _google_key(provider: str | None, key: str | None) -> SecretStr:
    if provider != "google":
        raise BadRequest("Painting needs your own key for Google. Add it where you pick your AI.")
    return checked_key(provider, key)


@router.post(
    "",
    summary="Paint a look on the teeth in a photo, through Google and with the person's own key",
    description="Returns only the painted teeth: a picture of the photo's shape that is see-through everywhere else. "
    "Nothing is kept. It is an example and not a prediction, and whoever shows it has to say so.",
    response_class=Response,
    responses={200: {"content": {"image/webp": {}}}},
)
async def paint(
    c: ContainerDep,
    principal: Annotated[Principal, Depends(paint_limit)],
    photo: UploadFile,
    look: Annotated[Look, Form()],
    teeth: Annotated[
        str, Form(max_length=60_000, description="The outline of every tooth, as a JSON list of `Outline`.")
    ],
    provider: Annotated[str | None, Header(alias="X-AI-Provider")] = None,
    key: Annotated[str | None, Header(alias="X-AI-Key")] = None,
) -> Response:
    google_key = _google_key(provider, key)
    raw = await photo.read(c.settings.max_upload_bytes + 1)
    if len(raw) > c.settings.max_upload_bytes:
        raise BadRequest(f"Photos must be under {c.settings.max_upload_bytes // (1024 * 1024)} MB.")
    try:
        outlines = _OUTLINES.validate_json(teeth)
    except ValidationError as exc:
        raise BadRequest("We need to know where the teeth are.", detail=str(exc)) from exc
    picture = await paint_look(c, principal, raw, outlines, look, google_key)
    return Response(picture, media_type="image/webp", headers={"Cache-Control": "no-store"})
