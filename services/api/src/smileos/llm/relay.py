"""The AI on a visitor's own computer, for a server that's somewhere else.

A server on the internet can't reach the Ollama on somebody's laptop, and nobody should open their laptop to the
internet for it. But the page in their browser can. So the browser keeps a line open to us, we send the question down
that line, the browser asks its Ollama and brings the answer back. To the model client it's an ordinary HTTP request, so
the same prompts, schemas and checks apply.

Lines and questions live in this process: one instance, like the rate limits (api/deps.py).
"""

from __future__ import annotations

import asyncio
import secrets
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

import httpx2

MOST_WAITING = 4  # questions on one line
MOST_LINES = 200


@dataclass
class Answer:
    status: int
    body: str


@dataclass
class _Line:
    questions: asyncio.Queue[tuple[str, str]] = field(default_factory=asyncio.Queue)
    waiting: dict[str, asyncio.Future[Answer]] = field(default_factory=dict)


class Relay:
    def __init__(self) -> None:
        self._lines: dict[str, _Line] = {}

    def open(self, name: str) -> AsyncIterator[tuple[str, str]]:
        """Questions for this line as they come, each with its id. The browser makes the name up, long and random."""
        if name in self._lines or len(self._lines) >= MOST_LINES:
            raise ValueError("taken")
        line = self._lines[name] = _Line()

        async def questions() -> AsyncIterator[tuple[str, str]]:
            try:
                while True:
                    yield await line.questions.get()
            finally:
                self.close(name)

        return questions()

    def close(self, name: str) -> None:
        if line := self._lines.pop(name, None):
            for answer in line.waiting.values():
                if not answer.done():
                    answer.set_exception(httpx2.ConnectError("the page was closed"))

    async def ask(self, name: str, question: str) -> Answer:
        line = self._lines.get(name)
        if line is None or len(line.waiting) >= MOST_WAITING:
            raise httpx2.ConnectError("nobody on this line")
        about = secrets.token_urlsafe(16)
        line.waiting[about] = asyncio.get_running_loop().create_future()
        try:
            line.questions.put_nowait((about, question))
            return await line.waiting[about]
        finally:
            line.waiting.pop(about, None)

    def answer(self, name: str, about: str, answer: Answer) -> bool:
        waiting = self._lines[name].waiting.get(about) if name in self._lines else None
        if waiting is None or waiting.done():
            return False
        waiting.set_result(answer)
        return True


class RelayTransport(httpx2.AsyncBaseTransport):
    """Sends a request down a line instead of over the network."""

    def __init__(self, relay: Relay, name: str) -> None:
        self._relay, self._name = relay, name

    async def handle_async_request(self, request: httpx2.Request) -> httpx2.Response:
        question = (await request.aread()).decode()
        seconds = (request.extensions.get("timeout") or {}).get("read")
        try:
            async with asyncio.timeout(seconds):
                answer = await self._relay.ask(self._name, question)
        except TimeoutError as exc:
            raise httpx2.ReadTimeout("no answer from the browser", request=request) from exc
        if answer.status == 0:
            raise httpx2.ConnectError("the browser can't reach it", request=request)
        kind = "text/event-stream" if '"stream":true' in question.replace(" ", "") else "application/json"
        return httpx2.Response(answer.status, text=answer.body, headers={"Content-Type": kind}, request=request)
