"""The AI on a visitor's own computer, asked through their browser."""

import asyncio
import json

import pytest
from pydantic import BaseModel

from smileos.core.config import Settings
from smileos.llm.faults import YourAIFailed
from smileos.llm.providers import AIs, Choice
from smileos.llm.relay import Answer, Relay
from smileos.observability.usage import MemoryUsageRecorder

LINE = "l" * 32


class Colour(BaseModel):
    name: str


def _said(text: str) -> str:
    message = {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": text}}
    return json.dumps({"id": "1", "object": "chat.completion", "created": 0, "model": "m", "choices": [message]})


async def _browser(relay: Relay, answers: list[Answer]) -> list[dict]:
    """What the page does: asks Ollama, and brings back what it says."""
    asked: list[dict] = []
    async for about, question in relay.open(LINE):
        asked.append(json.loads(question))
        assert relay.answer(LINE, about, answers.pop(0))
        if not answers:
            break
    return asked


def _yours(relay: Relay, line: str = LINE, **how):
    ais = AIs(Settings(env="test", **how), MemoryUsageRecorder(), None, relay)  # type: ignore[arg-type] - it needs no network
    return ais.model(Choice.of("yours", "qwen3-vl:4b", line, None))


def _ask(model):
    return model.structured(operation="x", system="s", user="u", schema=Colour)


async def test_a_question_goes_down_the_line_and_comes_back_checked():
    relay = Relay()
    page = asyncio.create_task(_browser(relay, [Answer(200, _said("blue")), Answer(200, _said('{"name": "blue"}'))]))
    await asyncio.sleep(0)
    assert (await _ask(_yours(relay))).name == "blue"  # after the same second chance that every model gets
    first, second = await page
    assert first["model"] == "qwen3-vl:4b" and len(second["messages"]) == len(first["messages"]) + 2


async def test_a_streamed_answer_arrives_whole():
    relay = Relay()
    chunk = {"id": "1", "object": "chat.completion.chunk", "created": 0, "model": "m"}
    lines = [{**chunk, "choices": [{"index": 0, "delta": {"content": w}}]} for w in ("Brush ", "twice")]
    body = "".join(f"data: {json.dumps(line)}\n\n" for line in lines) + "data: [DONE]\n\n"
    page = asyncio.create_task(_browser(relay, [Answer(200, body)]))
    await asyncio.sleep(0)
    words = [w async for w in _yours(relay).stream(operation="chat", system="s", messages=[])]
    await page
    assert "".join(words) == "Brush twice"


@pytest.mark.parametrize("line", [LINE, "somebody-elses-line-that-isnt-open"])
async def test_without_ollama_or_without_a_page_it_says_what_to_do(line):
    relay = Relay()
    page = asyncio.create_task(_browser(relay, [Answer(0, "")]))
    await asyncio.sleep(0)
    with pytest.raises(YourAIFailed, match="away") as failed:
        await _ask(_yours(relay, line))
    assert "Start Ollama" in failed.value.public_message
    page.cancel()


async def test_nobody_waits_for_a_page_that_was_closed():
    relay = Relay()
    questions = relay.open(LINE)
    asking = asyncio.create_task(_ask(_yours(relay)))
    await anext(questions)
    await questions.aclose()  # type: ignore[attr-defined]
    with pytest.raises(YourAIFailed, match="away"):
        await asyncio.wait_for(asking, 2)


async def test_a_slow_computer_runs_out_of_time():
    relay = Relay()
    questions = relay.open(LINE)
    with pytest.raises(YourAIFailed, match="slow"):
        await _ask(_yours(relay, llm_timeout_s=0.05))
    await questions.aclose()  # type: ignore[attr-defined]


def test_only_the_line_that_was_asked_can_answer():
    relay = Relay()
    relay.open(LINE)
    assert not relay.answer(LINE, "guessed", Answer(200, ""))
    assert not relay.answer("other", "guessed", Answer(200, ""))
    with pytest.raises(ValueError):
        relay.open(LINE)
