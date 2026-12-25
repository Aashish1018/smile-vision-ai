"""Provider fallback and schema-repair behaviour, against a mocked OpenAI-compatible HTTP API."""

import httpx2
import pytest
from pydantic import BaseModel, Field
from structlog.testing import capture_logs

from smileos.core.config import LLMProvider, Settings
from smileos.core.errors import ModelUnavailable
from smileos.llm import client
from smileos.llm.client import OpenAICompatChatModel
from smileos.llm.faults import YourAIFailed
from smileos.observability.usage import MemoryUsageRecorder
from tests.hosts import FakeHosts, completion, fails_with, particular, streamed


class Answer(BaseModel):
    answer: str
    confidence: float


class Part(BaseModel):
    name: str = Field(max_length=20, description="What it's called.")
    share: float = Field(ge=0, le=1)


class Nested(BaseModel):
    parts: list[Part] = Field(default_factory=list, max_length=3)
    note: str = ""


KEY = "sk-canary-4f1c9e77b2d04a"
FAILS = fails_with(KEY)


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(client, "BREATHER_S", 0)


def _settings() -> Settings:
    return Settings(
        llm_providers=[
            LLMProvider(name="local", base_url="http://local.test/v1", chat_model="small", vision_model="small-vl"),
            LLMProvider(name="hosted", base_url="http://hosted.test/v1", chat_model="big", vision_model="big-vl"),
        ],
        llm_timeout_s=5,
    )


def _model(hosts: FakeHosts, settings: Settings, recorder: MemoryUsageRecorder, **more) -> OpenAICompatChatModel:
    return OpenAICompatChatModel(settings, recorder, http_client=hosts.http(), **more)


async def test_falls_back_to_next_provider_on_server_error():
    hosts = FakeHosts(local=httpx2.Response(500), hosted=completion('{"answer": "ok", "confidence": 0.9}'))
    recorder = MemoryUsageRecorder()
    result = await _model(hosts, _settings(), recorder).structured(operation="t", system="s", user="u", schema=Answer)
    assert result.answer == "ok"
    assert [h for h, _ in hosts.requests] == ["local", "hosted"]
    assert [(c.provider, c.ok) for c in recorder.calls] == [("local", False), ("hosted", True)]
    assert recorder.calls[-1].prompt_tokens == 10


async def test_repairs_invalid_json_once():
    hosts = FakeHosts(
        local=[
            completion('{"answer": "missing confidence"}'),
            completion('```json\n{"answer": "fixed", "confidence": 1}\n```'),
        ]
    )
    recorder = MemoryUsageRecorder()
    result = await _model(hosts, _settings(), recorder).structured(operation="t", system="s", user="u", schema=Answer)
    assert result.answer == "fixed"
    assert "did not match the required JSON schema" in hosts.requests[1][1]["messages"][-1]["content"]
    assert recorder.calls[-1].repairs == 1


async def test_vision_requests_use_vision_model_and_inline_image():
    hosts = FakeHosts(local=completion('{"answer": "a", "confidence": 0.5}'))
    await _model(hosts, _settings(), MemoryUsageRecorder()).structured(
        operation="t", system="s", user="u", schema=Answer, images=[b"\xff\xd8jpeg"]
    )
    body = hosts.requests[0][1]
    assert body["model"] == "small-vl"
    assert body["temperature"] == 0 and body["seed"] == 7
    assert body["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


async def test_only_a_provider_that_was_told_so_hears_how_long_to_think():
    settings = _settings()
    settings.llm_providers[0].reasoning_effort = "none"
    hosts = FakeHosts(local=httpx2.Response(500), hosted=completion('{"answer": "ok", "confidence": 0.9}'))
    await _model(hosts, settings, MemoryUsageRecorder()).structured(operation="t", system="s", user="u", schema=Answer)
    assert [body.get("reasoning_effort", "unset") for _, body in hosts.requests] == ["none", "unset"]


async def test_raises_when_all_providers_fail():
    hosts = FakeHosts(local=httpx2.Response(503), hosted=httpx2.Response(503))
    with pytest.raises(ModelUnavailable):
        await _model(hosts, _settings(), MemoryUsageRecorder()).structured(
            operation="t", system="s", user="u", schema=Answer
        )


async def test_stream_yields_tokens_and_records_usage():
    hosts = FakeHosts(local=streamed("Hel", "lo"))
    recorder = MemoryUsageRecorder()
    tokens = [t async for t in _model(hosts, _settings(), recorder).stream(operation="t", system="s", messages=[])]
    assert "".join(tokens) == "Hello"
    assert hosts.requests[0][1]["stream_options"] == {"include_usage": True}
    assert (recorder.calls[-1].prompt_tokens, recorder.calls[-1].completion_tokens) == (7, 2)


# --- Hosted models: stricter about the question, and with more ways to say no -------------------------


def _hosted(**more) -> Settings:
    """One of the big companies, known by its address. Nobody has to set that."""
    provider = LLMProvider(name="hosted", base_url="https://hosted.openai.com/v1", api_key=KEY,
                           chat_model="big", vision_model="big", **more)  # fmt: skip
    return Settings(llm_providers=[provider])


async def test_a_hosted_model_gets_a_closed_schema_and_no_dice():
    """Anthropic refuses an open schema, numbers as limits, and a temperature. OpenAI refuses fields that may be left out."""
    hosts = FakeHosts(hosted=completion('{"parts": [], "note": ""}'))
    await _model(hosts, _hosted(), MemoryUsageRecorder()).structured(operation="t", system="s", user="u", schema=Nested)
    body = hosts.requests[0][1]
    assert not body.keys() & {"temperature", "seed", "reasoning_effort"}
    asked = body["response_format"]["json_schema"]
    assert asked["strict"] is True
    whole, part = asked["schema"], asked["schema"]["$defs"]["Part"]
    assert whole["additionalProperties"] is part["additionalProperties"] is False
    assert whole["required"] == ["parts", "note"] and part["required"] == ["name", "share"]
    assert part["properties"]["name"]["description"] == "What it's called. At most 20 characters."
    assert part["properties"]["share"]["description"] == "Not below 0. Not above 1."
    for limit in ("maxLength", "maxItems", "minimum", "maximum", '"default"'):
        assert limit not in str(asked)


async def test_a_model_that_cannot_be_told_how_long_to_think_is_asked_without_it():
    picky = httpx2.Response(400, json={"error": {"message": "Unrecognized request argument: reasoning_effort"}})
    hosts = FakeHosts(hosted=[picky, completion('{"answer": "ok", "confidence": 1}'), picky, streamed("Hi")])
    model = _model(hosts, _hosted(reasoning_effort="medium"), MemoryUsageRecorder())
    assert (await model.structured(operation="t", system="s", user="u", schema=Answer)).answer == "ok"
    assert [t async for t in model.stream(operation="t", system="s", messages=[])] == ["Hi"]
    assert [body.get("reasoning_effort") for _, body in hosts.requests] == ["medium", None, "medium", None]


@pytest.mark.parametrize("name", FAILS)
async def test_who_picked_an_ai_hears_what_went_wrong_with_it(name):
    reply, fault = FAILS[name]
    model = _model(FakeHosts(hosted=reply), _hosted(), MemoryUsageRecorder(), picked="OpenRouter")
    with pytest.raises(YourAIFailed) as failed:
        await model.structured(operation="t", system="s", user="u", schema=Answer)
    assert failed.value.code == f"ai_{fault}"
    with pytest.raises(YourAIFailed) as failed:
        [t async for t in model.stream(operation="t", system="s", messages=[])]
    assert failed.value.code == f"ai_{fault}"


@pytest.mark.parametrize("name", FAILS)
async def test_whatever_goes_wrong_with_our_own_ai_the_next_one_is_asked(name):
    """A key that has run out used to end a scan with "Something went wrong"."""
    settings = _settings()
    hosts = FakeHosts(local=FAILS[name][0], hosted=completion('{"answer": "ok", "confidence": 1}'))
    answer = await _model(hosts, settings, MemoryUsageRecorder()).structured(
        operation="t", system="s", user="u", schema=Answer
    )
    assert answer.answer == "ok"


async def test_an_answer_that_stops_halfway_is_not_passed_off_as_a_whole_one():
    async def halfway():
        yield streamed("Whitening ").content.split(b"data: [DONE]")[0]
        raise httpx2.ReadError("the line dropped")

    reply = httpx2.Response(200, stream=httpx2.AsyncByteStream(), headers={"content-type": "text/event-stream"})
    reply.stream = type("Halfway", (httpx2.AsyncByteStream,), {"__aiter__": lambda self: halfway()})()
    model = _model(FakeHosts(hosted=reply), _hosted(), MemoryUsageRecorder(), picked="Google")
    heard = []
    with pytest.raises(YourAIFailed):
        async for token in model.stream(operation="t", system="s", messages=[]):
            heard.append(token)
    assert heard == ["Whitening "]


async def test_a_model_that_never_gets_the_form_right_is_named_as_such():
    hosts = FakeHosts(hosted=[completion("I see teeth."), completion("Still teeth.")])
    with pytest.raises(YourAIFailed) as failed:
        await _model(hosts, _hosted(), MemoryUsageRecorder(), picked="Google").structured(
            operation="t", system="s", user="u", schema=Answer
        )
    assert failed.value.code == "ai_answer"


async def test_our_own_settings_can_name_google_without_knowing_what_it_refuses():
    url = "https://generativelanguage.googleapis.com/v1beta/openai/"
    google = LLMProvider(name="gemini", base_url=url, api_key=KEY, chat_model="g", vision_model="g")
    hosts = FakeHosts(generativelanguage=particular)
    model = _model(hosts, Settings(llm_providers=[google]), MemoryUsageRecorder())
    assert (await model.structured(operation="t", system="s", user="u", schema=Answer)).answer == "ok"
    assert len(hosts.sent) == 1

    # Somebody else might be just as particular. Then the refusal says what to leave out.
    hosts = FakeHosts(local=particular)
    answer = await _model(hosts, _settings(), MemoryUsageRecorder()).structured(
        operation="t", system="s", user="u", schema=Answer
    )
    assert answer.answer == "ok" and ["seed" in body for _, body in hosts.requests] == [True, False]


async def test_a_refused_request_ends_in_our_words_and_theirs_are_in_the_log():
    """A 400 used to fly through everything as the error that the client library raised."""
    words = 'Invalid JSON payload received. Unknown name "response_format": Cannot find field.'
    google = httpx2.Response(400, json=[{"error": {"code": 400, "message": words, "status": "INVALID_ARGUMENT"}}])
    hosts = FakeHosts(local=google, hosted=FAILS["OpenAI: can't"][0])
    settings = _settings()
    settings.llm_providers[1].api_key = _hosted().llm_providers[0].api_key
    with capture_logs() as logs, pytest.raises(ModelUnavailable):
        await _model(hosts, settings, MemoryUsageRecorder()).structured(
            operation="t", system="s", user="u", schema=Answer
        )
    first, second = [line["said"] for line in logs if line["event"] == "llm_provider_failed"]
    assert words in first
    assert "invalid_json_schema" in second and "[key]" in second


@pytest.mark.parametrize("name", FAILS)
async def test_the_log_has_no_key_and_no_photo_whatever_they_say(name):
    photo = "data:image/jpeg;base64," + "/9j/4AAQSkZJRgABAQ" * 40
    for secret in (KEY, KEY[:12] + "…", f"({KEY[3:]}),", f"{KEY[:8]}****", photo):
        with capture_logs() as logs, pytest.raises(YourAIFailed):
            await _model(
                FakeHosts(hosted=fails_with(secret)[name][0]), _hosted(), MemoryUsageRecorder(), picked="OpenAI"
            ).structured(operation="t", system="s", user="u", schema=Answer)
        for part in (KEY[:8], KEY[3:11], KEY[-8:], "JRgAB"):
            assert part not in str(logs)


async def test_a_paid_call_is_never_made_more_than_twice():
    """One more try if they're busy, or to get the form right. Not both, and none for what would fail again."""
    busy, wrong = httpx2.Response(503), completion("I see teeth.")
    tries = {
        "busy, busy": [busy, busy],
        "wrong, wrong": [wrong, wrong],
        "busy, wrong": [busy, wrong],
        "wrong, busy": [wrong, busy],
    }
    for replies in tries.values():
        hosts = FakeHosts(hosted=[*replies, completion('{"answer": "a third time", "confidence": 1}')])
        with pytest.raises(YourAIFailed):
            await _model(hosts, _hosted(), MemoryUsageRecorder(), picked="OpenAI").structured(
                operation="t", system="s", user="u", schema=Answer
            )
        assert len(hosts.sent) == 2
    for name in ("OpenAI: wrong key", "OpenAI: no credit", "Anthropic: too fast", "timed out on ours", "nobody there"):
        hosts = FakeHosts(hosted=[FAILS[name][0], completion('{"answer": "again", "confidence": 1}')])
        with pytest.raises(YourAIFailed):
            await _model(hosts, _hosted(), MemoryUsageRecorder(), picked="OpenAI").structured(
                operation="t", system="s", user="u", schema=Answer
            )
        assert len(hosts.sent) == 1, name

    hosts = FakeHosts(hosted=[busy, completion('{"answer": "ok", "confidence": 1}')])
    recorder = MemoryUsageRecorder()
    answer = await _model(hosts, _hosted(), recorder, picked="OpenAI").structured(
        operation="t", system="s", user="u", schema=Answer
    )
    assert answer.answer == "ok" and [(c.ok, c.repairs) for c in recorder.calls] == [(False, 0), (True, 0)]


async def test_thinking_is_paid_for_so_it_counts():
    """Google leaves it out of what the model wrote, and only the sum gives it away."""
    reply = completion('{"answer": "ok", "confidence": 1}').json()
    reply["usage"] = {"prompt_tokens": 1554, "completion_tokens": 299, "total_tokens": 2453}
    recorder = MemoryUsageRecorder()
    await _model(FakeHosts(hosted=httpx2.Response(200, json=reply)), _hosted(), recorder).structured(
        operation="t", system="s", user="u", schema=Answer
    )
    assert (recorder.calls[-1].prompt_tokens, recorder.calls[-1].completion_tokens) == (1554, 899)
