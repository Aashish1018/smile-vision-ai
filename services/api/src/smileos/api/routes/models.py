from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from smileos.api.deps import ContainerDep, RateLimiter
from smileos.core.security import Principal
from smileos.llm.providers import LOCAL, SeeingModels, checked_key

router = APIRouter(prefix="/api", tags=["ai"])
models_limit = RateLimiter(limit=120, window_s=3600)


@router.get("/models", response_model=SeeingModels, summary="Which AI models can look at a photo")
async def seeing_models(
    c: ContainerDep,
    response: Response,
    _: Annotated[Principal, Depends(models_limit)],
    provider: Annotated[str, Header(alias="X-AI-Provider")] = LOCAL,
    key: Annotated[str | None, Header(alias="X-AI-Key")] = None,
) -> SeeingModels:
    """The ones on this computer, or with a company and a key, what that key can use. A wrong key is told at once."""
    response.headers["Cache-Control"] = "no-store"
    return await c.ais.models(provider, checked_key(provider, key))
