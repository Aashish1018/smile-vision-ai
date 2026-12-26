"""Answers that arrive bit by bit, and that end honestly even when the server is told to stop."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable

import anyio
from sse_starlette import EventSourceResponse

from smileos.core.errors import AppError, Restarting, honestly
from smileos.core.logging import log

type Send = Callable[[str, str], Awaitable[None]]

# AWS stops us 30 seconds after it asked, and uvicorn leaves at 28 (see the Dockerfile). Before that we say goodbye.
FINISH_WITHIN_S = 24


def streamed(work: Callable[[Send], Awaitable[None]], *, crashed: str) -> EventSourceResponse:
    """Runs `work`, which sends events as they come. A deploy waits for it, and says so if that takes too long."""
    queue: asyncio.Queue[tuple[str, str] | None] = asyncio.Queue()
    leaving = anyio.Event()

    async def send(event: str, data: str) -> None:
        await queue.put((event, data))

    async def sorry(error: AppError) -> None:
        await send("error", json.dumps({"code": error.code, "message": error.public_message}))

    async def run() -> None:
        try:
            await work(send)
        except Exception as exc:
            error = honestly(exc)
            if type(error) is AppError:  # nobody expected this one
                log.exception(crashed)
            else:
                log.info(crashed.replace("crashed", "failed"), code=error.code, detail=str(exc))
            await sorry(error)
        finally:
            await queue.put(None)

    async def last_call() -> None:
        await leaving.wait()
        await asyncio.sleep(FINISH_WITHIN_S)
        await sorry(Restarting())
        await queue.put(None)

    async def events() -> AsyncIterator[dict[str, str]]:
        tasks = [asyncio.create_task(run()), asyncio.create_task(last_call())]
        try:
            while item := await queue.get():
                yield {"event": item[0], "data": item[1]}
        finally:
            for task in tasks:
                task.cancel()

    return EventSourceResponse(events(), ping=15, shutdown_event=leaving, shutdown_grace_period=FINISH_WITHIN_S + 2)
