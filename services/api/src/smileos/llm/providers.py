"""The server's own AI, and the ones that people pick for their own requests.

The addresses are ours: a request names a company, never a URL. A key comes with a request, is used for that request and
is kept nowhere. Which models there are is asked live, so no list here can go stale and a wrong key shows at once.
"""

from __future__ import annotations

import asyncio
import ipaddress
import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from functools import partial
from typing import Any

import httpx2
from pydantic import BaseModel, Field, SecretStr

from smileos.core.config import LLMProvider, Settings
from smileos.core.errors import BadRequest
from smileos.core.logging import log
from smileos.llm.client import ChatModel, OpenAICompatChatModel, Rationed
from smileos.llm.faults import LOCAL_NAME, YOURS_NAME, Fault, YourAIFailed, fault_in, fault_of, said
from smileos.llm.prices import CHECKED, READ, WRITTEN, WRITTEN_THINKING, Price, price_of
from smileos.llm.relay import Relay, RelayTransport
from smileos.observability.usage import UsageRecorder

LOCAL = "local"
YOURS = "yours"  # the visitor's computer, through their browser (relay.py)


@dataclass(frozen=True, slots=True)
class Host:
    label: str
    base_url: str
    default: str  # the one a server takes if it only has a key
    start_with: tuple[str, ...]  # what we'd try first, best first: quick, good at pictures and not the dearest


HOSTS = {
    "google": Host(
        "Google",
        "https://generativelanguage.googleapis.com/v1beta/openai/",
        "gemini-3.8-flash",
        ("gemini-3.8-flash", "flash"),
    ),
    "openai": Host("OpenAI", "https://api.openai.com/v1", "gpt-6.1-terra", ("terra", "mini")),
    "anthropic": Host("Anthropic", "https://api.anthropic.com/v1", "claude-sonnet-5-6", ("sonnet",)),
    "openrouter": Host(
        "OpenRouter",
        "https://openrouter.ai/api/v1",
        "google/gemini-3.8-flash",
        ("gemini-flash-latest", "gemini.*flash"),
    ),
}

_MODEL = re.compile(r"[\w~][\w.:/@+~-]{0,95}")
_KEY = re.compile(r"[!-~]{8,400}")  # printable, without spaces
# They look like models that can see, but they draw, talk, sort or act. And "latest" can be a dearer one tomorrow.
_OTHER_WORK = re.compile(
    r"image|banana|tts|audio|live|embed|robotics|computer|trans(?:cribe|late)|omni-|decision|realtime|search|codex|latest"
)
_OPENAI_SEES = re.compile(r"(?:gpt-(?:4o|4\.1|[5-9])|o[1-9])(?!.*(?:-pro|-\d{4}-\d\d-\d\d)$)")
LIST_TIMEOUT_S = 20


@dataclass(frozen=True, slots=True)
class Choice:
    """What somebody picked, for one request."""

    provider: str
    model: str
    key: SecretStr
    think: bool

    @classmethod
    def of(cls, provider: str, model: str | None, key: str | None, think: str | None) -> Choice:
        if not model or not _MODEL.fullmatch(model):
            raise BadRequest("Pick a model first.")
        return cls(provider=provider, model=model, key=checked_key(provider, key), think=think in ("1", "true"))


def checked_key(provider: str, key: str | None) -> SecretStr:
    """Checked by hand. FastAPI would send a key that it doesn't like right back in the error."""
    if provider == LOCAL:
        return SecretStr("")
    if provider == YOURS:
        return SecretStr(key or "")  # the name of the line, which only finds one that's open
    if provider not in HOSTS:
        raise BadRequest("We don't know this AI.")
    if not key:
        raise BadRequest(f"{HOSTS[provider].label} needs a key.")
    if not _KEY.fullmatch(key):
        raise BadRequest("This doesn't look like a key. Copy it once more, without anything around it.")
    return SecretStr(key)


class SeeingModel(BaseModel):
    """A model that can look at a photo and answer in the form we need."""

    id: str
    name: str
    thinks: bool = Field(description="It can think before it answers.")
    inr: float | None = Field(default=None, description="Rupees a photo costs, roughly. Nothing if we don't know.")
    inr_thinking: float | None = Field(default=None, description="The same if it thinks first.")


class SeeingModels(BaseModel):
    models: list[SeeingModel]
    start_with: str | None = Field(description="The one to begin with. Nothing if that's what you get without picking.")
    here: bool = Field(default=False, description="They run on this computer or next to it, so a photo stays here.")
    prices_from: date | None = Field(default=None, description="The day the prices are from. Nothing if they're free.")


OWN = "own"


def own_provider(settings: Settings) -> list[LLMProvider]:
    """The AI that the server was given: a key, or whole addresses in LLM_PROVIDERS. Nothing if it has none."""
    if settings.ai_key is None:
        return settings.llm_providers
    host = HOSTS[settings.ai_provider]
    model = settings.ai_model or host.default
    # Under a name of its own, so what visitors ask with their own key at the same company isn't counted with it.
    return [
        LLMProvider(
            name=OWN,
            base_url=host.base_url,
            api_key=settings.ai_key,
            chat_model=model,
            vision_model=model,
            reasoning_effort="low",
        )
    ]


class AIs:
    def __init__(
        self, settings: Settings, recorder: UsageRecorder, http: httpx2.AsyncClient, relay: Relay | None = None
    ) -> None:
        self._settings = settings
        self._recorder = recorder
        self._http = http
        self._relay = relay or Relay()

    @property
    def _own(self) -> LLMProvider | None:
        return next(iter(self._settings.llm_providers), None)

    def model(self, choice: Choice) -> ChatModel:
        both = {"chat_model": choice.model, "vision_model": choice.model}
        http = self._http
        if choice.provider == LOCAL:
            label = LOCAL_NAME
            if self._own is None:
                raise YourAIFailed(Fault.AWAY, LOCAL_NAME, "This server has no AI of its own. Pick another one.")
            hosted = not _is_here(self._own.base_url)
            if hosted and choice.model != self._own.vision_model:
                raise BadRequest("This server's own AI is the only one you can use without a key.")  # it's paid for
            quick = self._own.reasoning_effort or "none" if hosted else "none"
            provider = self._own.model_copy(update={**both, "reasoning_effort": "medium" if choice.think else quick})
        elif choice.provider == YOURS:
            label = YOURS_NAME
            http = httpx2.AsyncClient(transport=RelayTransport(self._relay, choice.key.get_secret_value()))
            effort = "medium" if choice.think else "none"
            provider = LLMProvider(name=YOURS, base_url="http://your-computer/v1", reasoning_effort=effort, **both)  # type: ignore[arg-type]
        else:
            host = HOSTS[choice.provider]
            label = host.label
            # Most hosted models always think a little, so "low" is as short as it gets.
            provider = LLMProvider(
                name=choice.provider,
                base_url=host.base_url,
                api_key=choice.key,
                reasoning_effort="medium" if choice.think else "low",
                **both,
            )
        settings = self._settings.model_copy(
            update={"llm_providers": [provider], "llm_timeout_s": self.patience(choice, self._settings.llm_timeout_s)}
        )
        model = OpenAICompatChatModel(settings, self._recorder, http_client=http, picked=label)
        return self.rationed(model) if choice.provider == LOCAL else model

    def rationed(self, model: ChatModel) -> ChatModel:
        """The server's own AI, as often a day as its owner allows."""
        if self._settings.ai_calls_a_day is None or self._own is None:
            return model
        return Rationed(model, self._settings.ai_calls_a_day, partial(self._recorder.asked_today, self._own.name))

    def who(self, choice: Choice | None) -> dict[str, str] | None:
        """Which AI that was, to keep with a scan. With several of our own we can't tell which one it came to."""
        if choice:
            return {"provider": choice.provider, "model": choice.model}
        if self._own and len(self._settings.llm_providers) == 1:
            return {"provider": LOCAL, "model": self._own.vision_model}
        return None

    def patience(self, choice: Choice | None, seconds: float) -> float:
        return seconds * self._settings.think_factor if choice and choice.think else seconds

    async def models(self, provider: str, key: SecretStr) -> SeeingModels:
        """What there is to pick from. With a wrong key this says so, before anybody sends a photo."""
        if provider == LOCAL:
            return await self._on_this_computer()
        if provider == YOURS:
            raise BadRequest("Only your browser can see what's on your computer.")
        host, secret = HOSTS[provider], key.get_secret_value()
        bearer = {"Authorization": f"Bearer {secret}"}

        async def get(url: str, headers: dict[str, str] = bearer) -> Any:
            return await self._get(host.label, secret, url, headers)

        if provider == "google":
            url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"
            found = list(_google(await get(url, {"x-goog-api-key": secret})))
        elif provider == "openai":
            found = list(_openai(await get(f"{host.base_url}/models")))
        elif provider == "anthropic":
            headers = {"x-api-key": secret, "anthropic-version": "2026-10-21"}
            found = list(_anthropic(await get(f"{host.base_url}/models?limit=1000", headers)))
        else:
            await get(f"{host.base_url}/key")  # their list is public, so it proves nothing
            found = list(_openrouter(await get(f"{host.base_url}/models?sort=top-weekly")))
        good = (m for wish in host.start_with for m in found if re.search(wish, m.id))
        first = next(good, found[0] if found else None)
        return SeeingModels(
            models=sorted(found, key=lambda m: m is not first),
            start_with=first.id if first else None,
            prices_from=datetime.now(UTC).date() if provider == "openrouter" else CHECKED,
        )

    async def _on_this_computer(self) -> SeeingModels:
        """What Ollama has. Another server doesn't say what it has, and then there's the one from the settings."""
        if self._own is None:
            return SeeingModels(models=[], start_with=None)
        root = self._own.base_url.rstrip("/").removesuffix("/v1")
        here = _is_here(self._own.base_url)
        price = Price(0, 0) if here else price_of(self._own.vision_model)
        prices_from = None if here else CHECKED
        own = _model(self._own.vision_model, None, thinks=False, price=price)
        try:
            tags = await self._http.get(f"{root}/api/tags", timeout=LIST_TIMEOUT_S)
            if not tags.is_success:
                return SeeingModels(models=[own], start_with=None, here=here, prices_from=prices_from)
            names = [m["name"] for m in tags.json()["models"]]
            asked = (self._http.post(f"{root}/api/show", json={"model": n}, timeout=LIST_TIMEOUT_S) for n in names)
            can = [r.json().get("capabilities") or [] if r.is_success else [] for r in await asyncio.gather(*asked)]
        except httpx2.HTTPError as exc:
            fault = fault_in(exc)
        else:
            found = [
                _model(name, None, thinks="thinking" in abilities, price=Price(0, 0))
                for name, abilities in zip(names, can, strict=True)
                if "vision" in abilities
            ]
            found.sort(key=lambda m: m.id != own.id)
            missing = found and found[0].id != own.id
            return SeeingModels(models=found, start_with=found[0].id if missing else None, here=here)
        raise YourAIFailed(fault, LOCAL_NAME)

    async def _get(self, who: str, key: str, url: str, headers: dict[str, str]) -> Any:
        try:
            r = await self._http.get(url, headers=headers, timeout=LIST_TIMEOUT_S)
        except httpx2.HTTPError as exc:
            fault, why = fault_in(exc), exc
        else:
            why = _json(r)
            if r.is_success and isinstance(why, dict) and "error" not in why:
                return why
            fault = fault_of(None if r.is_success else r.status_code, why)
        log.warning("ai_list_failed", who=who, fault=fault, said=said(why, key))
        raise YourAIFailed(fault, who)


def _is_here(url: str) -> bool:
    """A name without a dot is a neighbour in Docker."""
    host = httpx2.URL(url).host
    try:
        return ipaddress.ip_address(host).is_private
    except ValueError:
        return "." not in host or host == "host.docker.internal"


def _json(r: httpx2.Response) -> Any:
    try:
        return r.json()
    except ValueError:
        return None


def _model(name: str, label: str | None, *, thinks: bool, price: Price | None) -> SeeingModel:
    return SeeingModel(
        id=name,
        name=label or name,
        thinks=thinks,
        inr=price and price.inr(READ, WRITTEN),
        inr_thinking=price and price.inr(READ, WRITTEN_THINKING) if thinks else None,
    )


def _google(listed: dict[str, Any]) -> Iterator[SeeingModel]:
    for m in listed.get("models", []):
        name = m["name"].removeprefix("models/")
        writes = "generateContent" in m.get("supportedGenerationMethods", [])
        if name.startswith("gemini") and writes and not _OTHER_WORK.search(name):
            yield _model(name, m.get("displayName"), thinks=bool(m.get("thinking")), price=price_of(name))


def _openai(listed: dict[str, Any]) -> Iterator[SeeingModel]:
    """Theirs is a list of names and nothing else. All the current ones see pictures."""
    for m in listed.get("data", []):
        name = m["id"]
        if _OPENAI_SEES.match(name) and not _OTHER_WORK.search(name):
            yield _model(name, None, thinks=not name.startswith("gpt-4"), price=price_of(name))


def _anthropic(listed: dict[str, Any]) -> Iterator[SeeingModel]:
    for m in listed.get("data", []):
        can = m.get("capabilities") or {}
        if all((can.get(c) or {}).get("supported") for c in ("image_input", "structured_outputs")):
            # Newer ones always think, and there's no way to say how long through the interface we use.
            yield _model(m["id"], m.get("display_name"), thinks=False, price=price_of(m["id"]))


def _openrouter(listed: dict[str, Any]) -> Iterator[SeeingModel]:
    for m in listed.get("data", []):
        kinds, can = m.get("architecture") or {}, m.get("supported_parameters") or []
        sees = "image" in kinds.get("input_modalities", []) and kinds.get("output_modalities") == ["text"]
        if not sees or "structured_outputs" not in can or m["id"].endswith((":batch", ":tee")):
            continue
        yield _model(m["id"], m.get("name"), thinks="reasoning" in can, price=_openrouter_price(m.get("pricing") or {}))


def _openrouter_price(each: dict[str, Any]) -> Price | None:
    """Theirs is for a single token, and below nothing means that it depends."""
    try:
        read, written = (float(each[what]) * 1e6 for what in ("prompt", "completion"))
    except (KeyError, TypeError, ValueError):
        return None
    return Price(read, written) if min(read, written) >= 0 else None
