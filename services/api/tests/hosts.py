"""Scripted AI companies: the real client and the real addresses, without the real companies."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

import httpx2
import structlog
from structlog.testing import capture_logs

from smileos.core.logging import log

Reply = httpx2.Response | Exception | Callable[[httpx2.Request], httpx2.Response]


@contextmanager
def all_logs() -> Iterator[list]:
    """What's logged from here on. A logger that was used before the app set its logging up would hold on to the old one."""
    vars(log).pop("bind", None)
    with capture_logs(processors=[structlog.processors.format_exc_info]) as lines:
        yield lines


class FakeHosts:
    """Answers by host, given as its whole name or its first part. A list is played one reply at a time."""

    def __init__(self, hosts: dict[str, Reply | list[Reply]] | None = None, **more: Reply | list[Reply]) -> None:
        self.hosts = {h: list(r) if isinstance(r, list) else r for h, r in {**(hosts or {}), **more}.items()}
        self.sent: list[httpx2.Request] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.sent.append(request)
        name = request.url.host
        reply = self.hosts[name if name in self.hosts else name.split(".")[0]]
        if isinstance(reply, list):
            reply = reply.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, httpx2.Response) else reply(request)

    @property
    def requests(self) -> list[tuple[str, dict]]:
        return [(r.url.host.split(".")[0], json.loads(r.content or "{}")) for r in self.sent]

    def http(self) -> httpx2.AsyncClient:
        return httpx2.AsyncClient(transport=httpx2.MockTransport(self))


def completion(content: str) -> httpx2.Response:
    return httpx2.Response(
        200,
        json={
            "id": "x", "object": "chat.completion", "created": 0, "model": "m",
            "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
        },
    )  # fmt: skip


def streamed(*tokens: str) -> httpx2.Response:
    chunk: dict[str, Any] = {"id": "x", "object": "chat.completion.chunk", "created": 0, "model": "m"}
    chunks = [{**chunk, "choices": [{"index": 0, "delta": {"content": t}}]} for t in tokens]
    chunks.append({**chunk, "choices": [], "usage": {"prompt_tokens": 7, "completion_tokens": 2, "total_tokens": 9}})
    text = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"
    return httpx2.Response(200, text=text, headers={"content-type": "text/event-stream"})


def particular(request: httpx2.Request) -> httpx2.Response:
    """Google's real answer to a field that it doesn't know. The others ignore a seed or pass it on."""
    if "seed" in json.loads(request.content):
        words = 'Invalid JSON payload received. Unknown name "seed": Cannot find field.'
        error = {"code": 400, "message": words, "status": "INVALID_ARGUMENT"}
        return httpx2.Response(400, json=[{"error": error}])
    return completion('{"answer": "ok", "confidence": 1}')


def fails_with(secret: str) -> dict[str, tuple[Reply, str]]:
    """How the companies say no, each time with the secret somewhere in it, and what we make of it."""

    def openai(status: int, code: str, words: str = "Sorry") -> httpx2.Response:
        error = {"message": f"{words}: {secret}", "type": "invalid_request_error", "code": code}
        return httpx2.Response(status, json={"error": error})

    def google(status: int, words: str) -> httpx2.Response:
        return httpx2.Response(status, json=[{"error": {"code": status, "message": f"{words} {secret}"}}])

    def anthropic(status: int, kind: str, code: str | None = None) -> httpx2.Response:
        details = {"details": {"error_code": code}} if code else {}
        return httpx2.Response(status, json={"type": "error", "error": {"type": kind, "message": secret, **details}})

    return {
        "OpenAI: wrong key": (openai(401, "invalid_api_key", "Incorrect API key provided"), "key"),
        "Google: wrong key": (google(400, "Please pass a valid API key."), "key"),
        "Google: leaked key": (google(403, "Your API key was reported as leaked."), "key"),
        "Anthropic: wrong key": (anthropic(401, "authentication_error"), "key"),
        "OpenRouter: no credit": (openai(402, "payment_required"), "credit"),
        "OpenAI: no credit": (openai(429, "credit_balance_exhausted"), "credit"),
        "OpenAI: spend limit": (openai(429, "project_spend_limit_exceeded"), "credit"),
        "Anthropic: spend limit": (anthropic(429, "rate_limit_error", "enforced_spend_limit_reached"), "credit"),
        "Google: free limit": (google(429, "You exceeded your current quota, please check your billing."), "limit"),
        "Anthropic: too fast": (anthropic(429, "rate_limit_error"), "limit"),
        "OpenAI: no such model": (openai(404, "model_not_found"), "model"),
        "OpenRouter: no such model": (openai(400, "400", "x is not a valid model ID"), "model"),
        "OpenRouter: filtered": (openai(403, "content_policy_violation"), "unable"),
        "OpenAI: can't": (openai(400, "invalid_json_schema"), "unable"),
        "Anthropic: overloaded": (anthropic(529, "overloaded_error"), "busy"),
        "Google: overloaded": (google(503, "The model is overloaded."), "busy"),
        "OpenRouter: failed late": (httpx2.Response(200, json={"error": {"code": 502, "message": secret}}), "busy"),
        "timed out on their side": (httpx2.Response(504, text=secret), "slow"),
        "timed out on ours": (httpx2.ReadTimeout(secret), "slow"),
        "nobody there": (httpx2.ConnectError(secret), "away"),
        "not an AI at all": (httpx2.Response(200, text=f"<html>{secret}</html>"), "busy"),
        "cut off": (
            httpx2.Response(200, text=f'{{"a": "{secret}', headers={"content-type": "application/json"}),
            "busy",
        ),
    }
