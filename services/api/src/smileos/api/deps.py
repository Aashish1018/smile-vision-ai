from __future__ import annotations

import time
from collections import defaultdict, deque
from dataclasses import replace
from typing import Annotated

from fastapi import Depends, Header, Request
from sqlalchemy.dialects.postgresql import insert

from smileos.container import Container
from smileos.core.errors import AppError, Unauthorized
from smileos.core.security import Principal
from smileos.db.models import Profile
from smileos.llm.providers import Choice


def get_container(request: Request) -> Container:
    return request.app.state.container


ContainerDep = Annotated[Container, Depends(get_container)]


AI_HEADERS = ["X-AI-Provider", "X-AI-Model", "X-AI-Key", "X-AI-Think"]


async def with_your_ai(
    c: ContainerDep,
    provider: Annotated[str | None, Header(alias="X-AI-Provider")] = None,
    model: Annotated[str | None, Header(alias="X-AI-Model")] = None,
    key: Annotated[str | None, Header(alias="X-AI-Key")] = None,
    think: Annotated[str | None, Header(alias="X-AI-Think")] = None,
) -> Container:
    """The same container, with the AI that the person picked. Without these headers it's the server's own."""
    if not provider:
        return c
    choice = Choice.of(provider, model, key, think)
    return replace(c, llm=c.ais.model(choice), choice=choice)


YourContainerDep = Annotated[Container, Depends(with_your_ai)]


async def get_principal(c: ContainerDep, authorization: Annotated[str | None, Header()] = None) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise Unauthorized()
    claims = await c.verifier.verify(authorization.split(" ", 1)[1])
    sub = claims["sub"]
    meta = claims.get("app_metadata") or {}

    async with c.sessionmaker.begin() as session:
        profile = await session.get(Profile, sub)
        if profile is None:  # a new visitor's page asks for several things at once, and only one of them can be first
            await session.execute(insert(Profile).values(user_id=sub, role="patient").on_conflict_do_nothing())
            profile = await session.get_one(Profile, sub)
        # Role and clinic come from server-controlled app_metadata, never from user-editable fields.
        if role := meta.get("smileos_role"):
            profile.role = role
            profile.clinic_slug = meta.get("smileos_clinic")
        return Principal(sub=sub, role=profile.role, clinic=profile.clinic_slug, only=meta.get("smileos_only"))  # type: ignore[arg-type]


PrincipalDep = Annotated[Principal, Depends(get_principal)]


class TooManyRequests(AppError):
    status_code = 429
    code = "rate_limited"
    public_message = "Too many requests. Please wait a moment and try again."


class RateLimiter:
    """Sliding-window limiter, keyed per user. In-process only: one replica, or swap in Redis."""

    def __init__(self, limit: int, window_s: float) -> None:
        self.limit, self.window = limit, window_s
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def __call__(self, principal: PrincipalDep) -> Principal:
        now = time.monotonic()
        q = self._hits[principal.sub]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            raise TooManyRequests()
        q.append(now)
        return principal
