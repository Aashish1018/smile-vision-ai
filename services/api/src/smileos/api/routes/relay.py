"""The line to a browser that lends us the AI on its own computer. See `llm/relay.py`."""

from __future__ import annotations

import json
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field
from sse_starlette import EventSourceResponse

from smileos.api.deps import ContainerDep, PrincipalDep, RateLimiter
from smileos.core.errors import BadRequest, NotFound
from smileos.core.security import Principal
from smileos.llm.relay import Answer

router = APIRouter(prefix="/api/relay", tags=["ai"])
relay_limit = RateLimiter(limit=200, window_s=3600)

# Whoever knows it gets the photos that go down this line, so it's long and random, and sent like a key.
LineName = Annotated[str, Header(alias="X-AI-Key", min_length=32, max_length=64, pattern=r"^[0-9A-Za-z-]+$")]


class AnswerIn(BaseModel):
    status: int = Field(ge=0, le=599, description="What Ollama answered with, or 0 if it can't be reached.")
    body: str = Field(max_length=1_000_000)


@router.get("", summary="Lend us the AI on your computer, for as long as this stays open")
async def lend(c: ContainerDep, line: LineName, _: Annotated[Principal, Depends(relay_limit)]) -> EventSourceResponse:
    try:
        questions = c.relay.open(line)
    except ValueError as exc:
        raise BadRequest("This line is taken.") from exc

    async def events():
        async for about, question in questions:
            yield {"event": "ask", "data": json.dumps({"id": about, "request": question})}

    return EventSourceResponse(events(), ping=15)


@router.post("/{about}", status_code=204, summary="What your AI answered")
async def answer(about: str, body: AnswerIn, c: ContainerDep, line: LineName, _: PrincipalDep) -> Response:
    if not c.relay.answer(line, about, Answer(status=body.status, body=body.body)):
        raise NotFound()
    return Response(status_code=204)
