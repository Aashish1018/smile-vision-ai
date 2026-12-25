"""Picking the AI for your own requests, with your own key. The key is ours only for as long as a request takes."""

from __future__ import annotations

import json
import logging
import os

import httpx
import httpx2
import pytest
import structlog
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from pydantic import SecretStr
from sqlalchemy import text
from structlog.testing import capture_logs

from smileos.core.config import LLMProvider, Settings
from smileos.core.errors import BadRequest
from smileos.llm import client as llm_client
from smileos.llm.faults import YourAIFailed
from smileos.llm.prices import CHECKED, INR_PER_USD, price_of
from smileos.llm.providers import AIs, Choice, SeeingModels
from smileos.observability.usage import MemoryUsageRecorder
from smileos.vision.schemas import Findings
from tests.conftest import make_findings
from tests.hosts import FakeHosts, completion, fails_with, streamed
from tests.test_api import _jpeg, _login, _sse, open_app

DB_URL = os.environ.get("TEST_DATABASE_URL")

KEY = "sk-canary-4f1c9e77b2d04a"
FAILS = fails_with(KEY)
GOOGLE = "generativelanguage.googleapis.com"
OLLAMA = LLMProvider(name="ollama", base_url="http://ollama:11434/v1", chat_model="gemma", vision_model="gemma")
PLAN = {
    "steps": [{"code": "WHITEN_OFFICE", "quantity": 1, "rationale": "Yellowing.", "citations": [1]}],
    "alternatives": [],
    "patient_summary": "Draft pending your dentist's review.",
}


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(llm_client, "BREATHER_S", 0)


def _picked(provider="google", model="gemini-3.8-flash", key=KEY, think="0") -> dict[str, str]:
    return {"X-AI-Provider": provider, "X-AI-Model": model, "X-AI-Key": key, "X-AI-Think": think}


def _google(request: httpx2.Request) -> httpx2.Response:
    """Google when everything is fine, and nothing is fine without the key."""
    assert KEY in request.headers.get("authorization", "") + request.headers.get("x-goog-api-key", "")
    if request.method == "GET":
        talks = {"supportedGenerationMethods": ["generateContent", "countTokens"]}
        listed = [
            {"name": "models/gemini-2.5-pro", "displayName": "Gemini 2.5 Pro", "thinking": True, **talks},
            {"name": "models/gemini-2.5-flash-image", "displayName": "Nano Banana", **talks},
            {"name": "models/gemini-embedding-2", "supportedGenerationMethods": ["embedContent"]},
            {"name": "models/gemini-flash-latest", "displayName": "Gemini Flash Latest", "thinking": True, **talks},
            {"name": "models/gemini-3.8-flash", "displayName": "Gemini 3.8 Flash", "thinking": True, **talks},
        ]
        return httpx2.Response(200, json={"models": listed})
    body = json.loads(request.content)
    if body.get("stream"):
        return streamed("Whitening ", "lightens enamel [1].")
    if body["response_format"]["json_schema"]["name"] == "PlanDraft":
        return completion(json.dumps(PLAN))
    return completion(make_findings(("discoloration", "moderate", 0.8)).model_dump_json())


# --- Which models there are, asked live ---------------------------------------------------------------


async def _listed(provider: str, hosts: FakeHosts) -> SeeingModels:
    ais = AIs(Settings(llm_providers=[OLLAMA]), MemoryUsageRecorder(), hosts.http())
    return await ais.models(provider, SecretStr(KEY))


def _json(body: object) -> httpx2.Response:
    return httpx2.Response(200, json=body)


async def test_only_what_can_look_at_a_photo_is_offered_and_our_first_pick_comes_first():
    google = await _listed("google", FakeHosts({GOOGLE: _google}))
    assert [(m.id, m.name, m.thinks) for m in google.models] == [
        ("gemini-3.8-flash", "Gemini 3.8 Flash", True),
        ("gemini-2.5-pro", "Gemini 2.5 Pro", True),
    ]
    assert google.start_with == "gemini-3.8-flash"

    names = ["gpt-6.3-astra", "gpt-6.1-terra", "gpt-6.1-terra-pro", "gpt-6.1-terra-2026-08-01", "gpt-4o", "gpt-3.5-turbo",
             "gpt-4o-transcribe", "gpt-realtime-2", "gpt-image-3", "text-embedding-3-large", "o3"]  # fmt: skip
    openai = await _listed("openai", FakeHosts({"api.openai.com": _json({"data": [{"id": n} for n in names]})}))
    assert [m.id for m in openai.models] == ["gpt-6.1-terra", "gpt-6.3-astra", "gpt-4o", "o3"]

    def claude(name: str, sees: bool, fills_in_forms: bool) -> dict:
        can = {"image_input": {"supported": sees}, "structured_outputs": {"supported": fills_in_forms}}
        return {"id": name, "display_name": name.title(), "capabilities": can}

    data = [claude("claude-opus", True, True), claude("claude-sonnet", True, True), claude("claude-old", True, False)]
    anthropic = await _listed("anthropic", FakeHosts({"api.anthropic.com": _json({"data": data})}))
    assert [m.id for m in anthropic.models] == ["claude-sonnet", "claude-opus"]


async def test_openrouter_is_asked_about_the_key_first_because_anybody_can_read_its_list():
    def model(name: str, *, sees=True, can=("structured_outputs", "reasoning"), price="0.0000015") -> dict:
        kinds = {"input_modalities": ["text", "image"] if sees else ["text"], "output_modalities": ["text"]}
        pricing = {"prompt": price, "completion": price}
        return {"id": name, "architecture": kinds, "supported_parameters": list(can), "pricing": pricing}

    listed = [model("maker/big"), model("maker/big:batch"), model("maker/blind", sees=False), model("maker/loose", can=()),
              model("maker/free:free", price="0"), model("openrouter/auto", price="-1"),
              model("~google/gemini-flash-latest")]  # fmt: skip
    hosts = FakeHosts({"openrouter.ai": [_json({"data": {"label": "SmileOS"}}), _json({"data": listed})]})
    found = await _listed("openrouter", hosts)
    assert [r.url.path for r in hosts.sent] == ["/api/v1/key", "/api/v1/models"]
    prices = {m.id: m.inr for m in found.models}
    a_photo = pytest.approx(2_600 * 1.5e-6 * INR_PER_USD, rel=1e-3)
    assert prices == {
        "~google/gemini-flash-latest": a_photo,
        "maker/big": a_photo,
        "maker/free:free": 0,
        "openrouter/auto": None,
    }
    assert found.start_with == "~google/gemini-flash-latest"

    with pytest.raises(YourAIFailed) as failed:
        await _listed("openrouter", FakeHosts({"openrouter.ai": FAILS["OpenAI: wrong key"][0]}))
    assert failed.value.code == "ai_key"


async def test_this_computer_offers_what_ollama_says_can_see():
    can = {
        "gemma": ["completion", "vision", "thinking"],
        "qwen-vl": ["completion", "vision"],
        "mistral": ["completion"],
    }

    def ollama(request: httpx2.Request) -> httpx2.Response:
        if request.url.path == "/api/tags":
            return _json({"models": [{"name": n} for n in ("qwen-vl", "gemma", "mistral", "gone")]})
        name = json.loads(request.content)["model"]
        return _json({"capabilities": can[name]}) if name in can else httpx2.Response(404)

    found = await _listed("local", FakeHosts(ollama=ollama))
    assert [(m.id, m.thinks) for m in found.models] == [("gemma", True), ("qwen-vl", False)]
    assert found.here and found.start_with is None  # that's the one from the settings, so nobody has to pick it
    can.pop("gemma")
    assert (await _listed("local", FakeHosts(ollama=ollama))).start_with == "qwen-vl"

    # Something else that speaks the same language has no such list. Then there's the one from the settings.
    assert [m.id for m in (await _listed("local", FakeHosts(ollama=httpx2.Response(404)))).models] == ["gemma"]
    with pytest.raises(YourAIFailed, match="away") as failed:
        await _listed("local", FakeHosts(ollama=httpx2.ConnectError("refused")))
    assert "Start Ollama" in failed.value.public_message


@pytest.mark.parametrize(
    ("url", "here"),
    [
        ("http://localhost:11434/v1", True),
        ("http://host.docker.internal:11434/v1", True),
        ("http://192.168.0.2:11434/v1", True),
        ("https://api.groq.com/openai/v1", False),
        ("https://8.8.8.8/v1", False),
    ],
)
async def test_nobody_is_told_that_a_photo_stays_here_when_the_server_sends_it_elsewhere(url, here):
    own = OLLAMA.model_copy(update={"base_url": url})
    hosts = FakeHosts({httpx2.URL(url).host: httpx2.Response(404)})
    ais = AIs(Settings(llm_providers=[own]), MemoryUsageRecorder(), hosts.http())
    assert (await ais.models("local", SecretStr(""))).here is here


async def test_a_price_is_known_or_said_to_be_unknown():
    google = await _listed("google", FakeHosts({GOOGLE: _google}))
    flash, old = google.models
    assert flash.inr and flash.inr_thinking and 0.5 < flash.inr < flash.inr_thinking < 3
    assert old.inr is old.inr_thinking is None and google.prices_from == CHECKED
    dated = price_of("claude-haiku-4-5-20251001")
    assert dated and dated == price_of("claude-haiku-4-5") and price_of("claude-haiku-9") is None

    here = await _listed("local", FakeHosts(ollama=httpx2.Response(404)))
    assert here.models[0].inr == 0 and here.prices_from is None
    own = OLLAMA.model_copy(update={"base_url": "https://api.openai.com/v1", "vision_model": "gpt-6.1-terra"})
    ais = AIs(Settings(llm_providers=[own]), MemoryUsageRecorder(), FakeHosts(api=httpx2.Response(404)).http())
    assert (await ais.models("local", SecretStr(""))).models[0].inr  # not free, only because it's ours


@pytest.mark.parametrize("name", FAILS)
async def test_a_list_that_cannot_be_had_says_why(name):
    reply, fault = FAILS[name]
    with pytest.raises(YourAIFailed) as failed:
        await _listed("google", FakeHosts({GOOGLE: reply}))
    assert failed.value.code == f"ai_{fault}"


# --- What somebody picks ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("provider", "model", "key", "says"),
    [
        ("http://evil.test", "m", KEY, "don't know this AI"),
        ("google", "", KEY, "Pick a model"),
        ("google", "a b", KEY, "Pick a model"),
        ("google", "gemini", None, "Google needs a key"),
        ("google", "gemini", f"{KEY} and more", "doesn't look like a key"),
        ("google", "gemini", f"{KEY}…", "doesn't look like a key"),
        ("google", "gemini", KEY * 40, "doesn't look like a key"),
    ],
)
def test_what_makes_no_sense_is_refused_without_repeating_it(provider, model, key, says):
    with pytest.raises(BadRequest) as refused:
        Choice.of(provider, model, key, None)
    assert says in refused.value.public_message
    assert KEY not in repr(refused.value) + refused.value.public_message


async def test_thinking_first_takes_longer_and_only_what_was_picked_is_asked():
    hosts = FakeHosts({GOOGLE: _google, "ollama": completion('{"image_quality": "good"}')})
    ais = AIs(Settings(llm_providers=[OLLAMA]), MemoryUsageRecorder(), hosts.http())
    ask = {"operation": "t", "system": "s", "user": "u", "schema": Findings, "images": [b"jpeg"]}
    for think in ("0", "1"):
        await ais.model(Choice.of("google", "gemini-3.8-flash", KEY, think)).structured(**ask)
        with pytest.raises(YourAIFailed):
            await ais.model(Choice.of("local", "qwen-vl", None, think)).structured(**ask, max_repairs=0)
    asked = [(host, body["model"], body["reasoning_effort"]) for host, body in hosts.requests]
    assert asked == [
        ("generativelanguage", "gemini-3.8-flash", "low"),
        ("ollama", "qwen-vl", "none"),
        ("generativelanguage", "gemini-3.8-flash", "medium"),
        ("ollama", "qwen-vl", "medium"),
    ]
    quick, slow = (Choice.of("local", "m", None, think) for think in ("0", "1"))
    assert ais.patience(None, 90) == ais.patience(quick, 90) == 90 < ais.patience(slow, 90)


# --- The key is nowhere but in the request ------------------------------------------------------------


@pytest.fixture
def spans(monkeypatch) -> InMemorySpanExporter:
    exporter, provider = InMemorySpanExporter(), TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    monkeypatch.setattr(llm_client, "tracer", provider.get_tracer("test"))
    return exporter


@pytest.mark.db
@pytest.mark.skipif(not DB_URL, reason="TEST_DATABASE_URL not set")
async def test_your_key_is_kept_nowhere(tmp_path, caplog, spans):
    hosts = FakeHosts({GOOGLE: _google})
    said: list[str] = []  # everything that a browser gets to read

    async def ask(method: str, path: str, **kwargs) -> httpx.Response:
        r = await app.request(method, path, **{"headers": {**me, **_picked()}, **kwargs})
        said.append(r.text + str(r.headers))
        return r

    async def scan() -> dict[str, dict]:
        photo = {"image": ("smile.jpg", _jpeg(), "image/jpeg")}
        return dict(_sse((await ask("POST", "/api/scans", data={"clinic": "demo-andheri"}, files=photo)).text))

    async def chat() -> dict[str, dict]:
        return dict(_sse((await ask("POST", "/api/chat", json={"question": "Does whitening hurt?"})).text))

    caplog.set_level(logging.DEBUG)
    async with open_app(tmp_path, http=hosts.http()) as app:
        me = await _login(app, "key@example.com")
        with capture_logs(processors=[structlog.processors.format_exc_info]) as logs:
            # First everything as it should be.
            assert (await ask("GET", "/api/models")).json()["start_with"] == "gemini-3.8-flash"
            mine = (await scan())["scan"]
            assert mine["model_meta"]["looked"] == {"provider": "google", "model": "gemini-3.8-flash"}
            again = _sse((await ask("POST", f"/api/scans/{mine['id']}/look", json={})).text)
            assert dict(again)["scan"]["id"] == mine["id"]
            assert (await ask("POST", f"/api/scans/{mine['id']}/plan")).json()["status"] == "pending_review"
            assert "token" in await chat()
            assert len(hosts.sent) == 5

            # Then everything that can go wrong, while the company repeats the key in its answer.
            for reply, fault in FAILS.values():
                hosts.hosts[GOOGLE] = reply
                assert (await ask("GET", "/api/models")).json()["error"]["code"] == f"ai_{fault}"
                assert (await chat())["error"]["code"] == f"ai_{fault}"
            hosts.hosts[GOOGLE] = FAILS["OpenAI: wrong key"][0]
            assert (await scan())["error"]["code"] == "ai_key"
            hosts.hosts[GOOGLE] = _google
            mine = (await scan())["scan"]
            hosts.hosts[GOOGLE] = FAILS["OpenAI: no credit"][0]
            assert (await ask("POST", f"/api/scans/{mine['id']}/plan")).json()["draft"]  # by rule, without the AI

            # And a key that isn't one.
            for odd in (f"{KEY} {KEY}", KEY * 40):
                r = await ask("POST", f"/api/scans/{mine['id']}/plan", headers={**me, **_picked(key=odd)})
                assert r.status_code == 400

        async with app.container.sessionmaker() as session:
            named = await session.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))
            rows = {
                t: list((await session.execute(text(f'SELECT x::text FROM "{t}" x'))).scalars())
                for t in named.scalars().all()
            }

    assert len(rows["llm_calls"]) > len(FAILS) and len(rows["scans"]) == 2 and rows["checkpoint_writes"]
    assert len(spans.get_finished_spans()) >= 6 and logs
    places = {
        "an answer": said,
        "a log": [*map(str, logs), caplog.text],
        "a trace": [s.to_json() for s in spans.get_finished_spans()],
        "a file": [f.read_bytes().hex() for f in tmp_path.rglob("*") if f.is_file()],
        **{f"the table {t}": r for t, r in rows.items()},
    }
    for place, found in places.items():
        for one in found:
            assert KEY not in one and KEY.encode().hex() not in one, f"The key is in {place}: {one[:300]}"
