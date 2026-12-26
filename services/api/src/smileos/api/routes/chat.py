from __future__ import annotations

import json
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sse_starlette import EventSourceResponse

from smileos.api.deps import ContainerDep, RateLimiter, YourContainerDep
from smileos.api.schemas import ArticleOut, ChatIn, SearchHit
from smileos.api.streams import Send, streamed
from smileos.core.security import Principal
from smileos.rag.answer import answer_stream
from smileos.services.scans import get_scan
from smileos.vision.schemas import Findings

router = APIRouter(prefix="/api", tags=["knowledge"])
chat_limit = RateLimiter(limit=60, window_s=3600)
search_limit = RateLimiter(limit=120, window_s=3600)


@router.post("/chat", summary="Ask a question; answer streams with citations")
async def chat(
    body: ChatIn, c: YourContainerDep, principal: Annotated[Principal, Depends(chat_limit)]
) -> EventSourceResponse:
    scan_context = None
    if body.scan_id:
        scan = await get_scan(c, principal, body.scan_id)
        scan_context = Findings.model_validate(scan.findings).describe()

    async def answer(send: Send) -> None:
        async for event, payload in answer_stream(
            question=body.question,
            history=[t.model_dump() for t in body.history],
            retriever=c.retriever,
            llm=c.llm,
            scan_context=scan_context,
            top_k=c.settings.retrieval_top_k,
        ):
            await send(event, json.dumps(payload))

    return streamed(answer, crashed="chat_crashed")


@router.get("/knowledge/articles", response_model=list[ArticleOut], summary="The library that answers are drawn from")
async def articles(c: ContainerDep, response: Response) -> list[ArticleOut]:
    response.headers["Cache-Control"] = "public, max-age=3600"
    return [ArticleOut.of(d) for d in c.articles]


@router.get("/knowledge/search", response_model=list[SearchHit], summary="Inspect hybrid retrieval for a query")
async def search(
    c: ContainerDep,
    _: Annotated[Principal, Depends(search_limit)],
    q: Annotated[str, Query(min_length=2, max_length=300)],
    k: Annotated[int, Query(ge=1, le=10)] = 5,
) -> list[SearchHit]:
    hits = await c.retriever.retrieve(q, k=k)
    return [
        SearchHit(
            chunk_id=h.chunk.id,
            title=h.chunk.doc_title,
            heading=h.chunk.heading,
            text=h.chunk.text,
            score=h.score,
            dense_rank=h.dense_rank,
            sparse_rank=h.sparse_rank,
        )
        for h in hits
    ]
