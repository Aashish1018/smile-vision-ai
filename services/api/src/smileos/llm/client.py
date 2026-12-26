"""Provider-agnostic chat model client.

Every provider we target (Ollama locally, Google, OpenAI, Anthropic and OpenRouter hosted) exposes an
OpenAI-compatible `/chat/completions` endpoint, so one client covers all of them. Providers are tried in order, and
whatever goes wrong with one falls through to the next. Structured outputs are requested with a JSON schema, then
validated with Pydantic.

People pay for these calls, so nothing is asked more than twice: once more if the last provider is busy, or if its
answer didn't fit the schema, and then with the error message.

An error of a provider never leaves this file as it is, because its text can hold the key. See `faults.py`.
"""

from __future__ import annotations

import asyncio
import base64
import re
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from typing import Any, Protocol, TypeVar

import httpx2
import openai
from pydantic import BaseModel, ValidationError

from smileos.core.config import LLMProvider, Settings
from smileos.core.errors import EnoughForToday, ModelUnavailable
from smileos.core.logging import log
from smileos.llm.faults import ERRORS, Fault, YourAIFailed, fault_in, fault_of, said
from smileos.observability.tracing import failed, span, span_beside
from smileos.observability.usage import LLMCall, UsageRecorder

T = TypeVar("T", bound=BaseModel)

_THINK_BLOCK = re.compile(r"<think>.*?</think>", re.DOTALL)
_JSON_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")
MOST_TOKENS = 8_000  # for one answer, its thinking included, so a paid model that can't stop doesn't cost a fortune
BREATHER_S = 1.0  # before a provider that's busy is asked once more

#: They want a closed JSON schema, and refuse what they don't know: Google a seed, the others a temperature.
_PARTICULAR = ("googleapis.com", "openai.com", "anthropic.com", "openrouter.ai")
#: What a request can do without, and how a refusal of it reads.
_OPTIONAL = {
    "reasoning_effort": re.compile(r"reason|think", re.IGNORECASE),
    "max_completion_tokens": re.compile(r"max_\w*tokens"),
    "temperature": re.compile(r"temperature"),
    "seed": re.compile(r"seed"),
}


class ChatModel(Protocol):
    async def structured(
        self,
        *,
        operation: str,
        system: str,
        user: str,
        schema: type[T],
        images: Sequence[bytes] = (),
        max_repairs: int = 1,
    ) -> T: ...

    def stream(self, *, operation: str, system: str, messages: list[dict]) -> AsyncIterator[str]: ...


class Rationed:
    """The server's own AI, which visitors use for free, so there's an end to it every day."""

    def __init__(self, model: ChatModel, a_day: int, asked_today: Callable[[], Awaitable[int]]) -> None:
        self._model, self._a_day, self._asked_today = model, a_day, asked_today

    async def _check(self) -> None:
        if await self._asked_today() >= self._a_day:
            raise EnoughForToday()

    async def structured(self, **asked: Any) -> Any:
        await self._check()
        return await self._model.structured(**asked)

    async def stream(self, **asked: Any) -> AsyncIterator[str]:
        await self._check()
        async for word in self._model.stream(**asked):
            yield word


def _user_content(text: str, images: Sequence[bytes]) -> str | list[dict]:
    if not images:
        return text
    parts: list[dict] = [{"type": "text", "text": text}]
    for img in images:
        b64 = base64.b64encode(img).decode()
        parts.append({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}})
    return parts


def _clean_json(raw: str) -> str:
    return _JSON_FENCE.sub("", _THINK_BLOCK.sub("", raw).strip())


_IN_WORDS = {
    "maxLength": "At most {} characters.",
    "minItems": "At least {}.",
    "maxItems": "At most {}.",
    "minimum": "Not below {}.",
    "maximum": "Not above {}.",
}


def closed(schema: Any) -> Any:
    """The same schema the way hosted models take it: every field has to be there and no others. They refuse numbers as
    limits, so they're told in words, and Pydantic checks them afterwards."""
    if isinstance(schema, list):
        return [closed(s) for s in schema]
    if not isinstance(schema, dict):
        return schema
    if "$ref" in schema:
        return {"$ref": schema["$ref"]}
    kept = {k: closed(v) for k, v in schema.items() if k not in _IN_WORDS and k != "default"}
    limits = [words.format(schema[k]) for k, words in _IN_WORDS.items() if k in schema]
    if limits:
        kept["description"] = " ".join([*filter(None, [kept.get("description")]), *limits])
    if schema.get("type") == "object":
        kept |= {"additionalProperties": False, "required": list(schema.get("properties", {}))}
    return kept


class OpenAICompatChatModel:
    def __init__(
        self,
        settings: Settings,
        recorder: UsageRecorder,
        *,
        http_client: httpx2.AsyncClient | None = None,
        picked: str | None = None,
    ) -> None:
        """`picked` is what people call the AI that somebody picked. With it, they hear what went wrong."""
        self._providers = settings.llm_providers
        self._seed = settings.llm_seed
        self._recorder = recorder
        self._picked = picked
        self._clients = {
            p.name: openai.AsyncOpenAI(
                base_url=p.base_url,
                api_key=p.api_key.get_secret_value(),
                timeout=settings.llm_timeout_s,
                max_retries=0,
                http_client=http_client,
            )
            for p in self._providers
        }
        self._particular = {p.name for p in self._providers if httpx2.URL(p.base_url).host.endswith(_PARTICULAR)}

    async def structured(
        self,
        *,
        operation: str,
        system: str,
        user: str,
        schema: type[T],
        images: Sequence[bytes] = (),
        max_repairs: int = 1,
    ) -> T:
        messages: list[Any] = [
            {"role": "system", "content": system},
            {"role": "user", "content": _user_content(user, images)},
        ]
        fault = Fault.AWAY
        for provider in self._providers:
            model = provider.vision_model if images else provider.chat_model
            json_schema: dict[str, Any] = {"name": schema.__name__, "schema": schema.model_json_schema()}
            if provider.name in self._particular:
                json_schema |= {"schema": closed(json_schema["schema"]), "strict": True}
            convo, repairs = list(messages), 0
            for more in range(max_repairs, -1, -1):
                started = time.perf_counter()
                with span(f"llm.{operation}", **_asking(provider, model), **{"smileos.repair": repairs}) as current:
                    try:
                        resp = await self._ask(
                            provider,
                            temperature=0,
                            model=model,
                            messages=convo,
                            response_format={"type": "json_schema", "json_schema": json_schema},
                        )
                    except ERRORS as exc:
                        fault = await self._went_wrong(operation, provider, model, started, exc)
                        failed(current, fault)
                        if fault is Fault.BUSY and more and provider is self._providers[-1]:
                            await asyncio.sleep(BREATHER_S)
                            continue
                        break  # next provider
                    usage = resp.usage
                    if usage:
                        current.set_attributes(_used(usage))
                    raw = resp.choices[0].message.content or ""
                    try:
                        parsed = schema.model_validate_json(_clean_json(raw))
                    except ValidationError as exc:
                        fault = Fault.ANSWER
                        failed(current, fault)
                        await self._record(
                            operation, provider, model, started, ok=False, error=fault, usage=usage, repairs=repairs
                        )
                        if resp.choices[0].finish_reason == "length":
                            break  # it ran out of room, and would again
                        repairs += 1
                        convo += [
                            {"role": "assistant", "content": raw},
                            {
                                "role": "user",
                                "content": "Your reply did not match the required JSON schema. "
                                f"Errors:\n{exc}\nReturn only corrected JSON.",
                            },
                        ]
                        continue
                    await self._record(operation, provider, model, started, ok=True, usage=usage, repairs=repairs)
                    return parsed
        raise self._failed(operation, fault)

    async def stream(self, *, operation: str, system: str, messages: list[dict]) -> AsyncIterator[str]:
        convo: list[Any] = [{"role": "system", "content": system}, *messages]
        fault = Fault.AWAY
        for provider in self._providers:
            started = time.perf_counter()
            emitted = False
            usage = None
            current = span_beside(f"llm.{operation}", **_asking(provider, provider.chat_model))
            try:
                stream = await self._ask(
                    provider,
                    temperature=0.2,
                    model=provider.chat_model,
                    messages=convo,
                    stream=True,
                    stream_options={"include_usage": True},
                )
                async for chunk in stream:
                    if chunk.usage:
                        usage = chunk.usage
                    delta = chunk.choices[0].delta.content if chunk.choices else None
                    if delta:
                        emitted = True
                        yield delta
                if not emitted:
                    raise _NoAnswer(Fault.BUSY, "an answer without a word in it")
            except ERRORS as exc:
                fault = await self._went_wrong(operation, provider, provider.chat_model, started, exc)
                failed(current, fault)
                if emitted:  # can't transparently switch providers mid-answer
                    break
                continue
            finally:
                if usage:
                    current.set_attributes(_used(usage))
                current.end()
            await self._record(operation, provider, provider.chat_model, started, ok=True, usage=usage)
            return
        raise self._failed(operation, fault)

    async def _ask(self, provider: LLMProvider, *, temperature: float, **request: Any) -> Any:
        """Asks once. What a refusal names is left out and asked without, because a refused request costs nothing."""
        if provider.reasoning_effort:
            request["reasoning_effort"] = provider.reasoning_effort
        if provider.name in self._particular:
            request["max_completion_tokens"] = MOST_TOKENS
        else:
            request |= {"temperature": temperature, "seed": self._seed}
        while True:
            try:
                resp = await self._clients[provider.name].chat.completions.create(**request)
            except openai.BadRequestError as exc:
                refused = [name for name, words in _OPTIONAL.items() if name in request and words.search(str(exc.body))]
                if not refused:
                    raise
                log.info("llm_does_without", provider=provider.name, fields=refused)
                for name in refused:
                    del request[name]
                continue
            if not request.get("stream") and not getattr(resp, "choices", None):
                raise _instead_of_an_answer(resp)
            return resp

    async def _went_wrong(
        self, operation: str, provider: LLMProvider, model: str, started: float, exc: Exception
    ) -> Fault:
        fault = exc.fault if isinstance(exc, _NoAnswer) else fault_in(exc)
        await self._record(operation, provider, model, started, ok=False, error=fault)
        words = said(getattr(exc, "body", None) or exc, provider.api_key.get_secret_value())
        log.warning("llm_provider_failed", provider=provider.name, model=model, fault=fault, said=words)
        return fault

    def _failed(self, operation: str, fault: Fault) -> ModelUnavailable:
        if self._picked:
            return YourAIFailed(fault, self._picked)
        return ModelUnavailable(detail=f"{operation}: all providers failed ({fault})")

    async def _record(
        self,
        operation: str,
        provider: LLMProvider,
        model: str,
        started: float,
        *,
        ok: bool,
        error: str | None = None,
        usage: Any = None,
        repairs: int = 0,
    ) -> None:
        await self._recorder.record(
            LLMCall(
                operation=operation,
                provider=provider.name,
                model=model,
                latency_ms=int((time.perf_counter() - started) * 1000),
                ok=ok,
                error=error,
                repairs=repairs,
                prompt_tokens=getattr(usage, "prompt_tokens", None),
                completion_tokens=_written(usage) if usage else None,
            )
        )


def _asking(provider: LLMProvider, model: str) -> dict[str, str]:
    return {"gen_ai.system": provider.name, "gen_ai.request.model": model}


def _used(usage: Any) -> dict[str, int]:
    return {"gen_ai.usage.input_tokens": usage.prompt_tokens, "gen_ai.usage.output_tokens": _written(usage)}


def _written(usage: Any) -> int:
    """Thinking is paid for like words. Google leaves it out of these, and only the sum gives it away."""
    return max(usage.completion_tokens, usage.total_tokens - usage.prompt_tokens)


class _NoAnswer(ValueError):
    def __init__(self, fault: Fault, words: object) -> None:
        self.fault = fault
        super().__init__(words)


def _instead_of_an_answer(resp: Any) -> _NoAnswer:
    """OpenRouter can answer 200 and then only say what went wrong. A web page instead of an AI does the same."""
    error = (getattr(resp, "model_extra", None) or {}).get("error")
    code = error.get("code") if isinstance(error, dict) else None
    return _NoAnswer(fault_of(code if isinstance(code, int) else None, error), error or resp)
