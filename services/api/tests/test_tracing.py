"""What ends up in a trace. Somebody else may run the place where traces go, so nothing private may be in one."""

import json

import httpx2
import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from smileos.agents.care_plan import AgentDeps, AgentRun, build_care_plan_graph
from smileos.core.config import LLMProvider, Settings
from smileos.core.errors import ModelUnavailable
from smileos.llm import client
from smileos.llm.client import OpenAICompatChatModel
from smileos.main import create_app
from smileos.observability import tracing
from smileos.observability.usage import MemoryUsageRecorder
from smileos.rag.answer import answer_stream
from smileos.vision.triage import triage
from tests.conftest import make_findings
from tests.hosts import FakeHosts, completion, streamed

TYPED, ANSWERED, KEY, TOKEN = "marigold-typed", "marigold-answered", "sk-marigold-key", "marigold-token"


@pytest.fixture
def spans(monkeypatch):
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    monkeypatch.setattr(tracing, "tracer", provider.get_tracer("test"))
    monkeypatch.setattr(trace, "_TRACER_PROVIDER", provider)  # libraries that trace by themselves use this one
    monkeypatch.setattr(client, "BREATHER_S", 0)
    return exporter


def _model(hosts: FakeHosts) -> OpenAICompatChatModel:
    provider = LLMProvider(name="local", base_url="http://local.test/v1", api_key=KEY, chat_model="m", vision_model="v")
    return OpenAICompatChatModel(Settings(llm_providers=[provider]), MemoryUsageRecorder(), http_client=hosts.http())


def _names(exporter) -> list[str]:
    return [s.name for s in exporter.get_finished_spans()]


async def test_a_plan_is_one_trace_with_every_step_and_the_search(spans, retriever, catalog):
    draft = {
        "steps": [{"code": "CLEAN", "quantity": 1, "rationale": ANSWERED, "citations": [1]}],
        "alternatives": [],
        "patient_summary": ANSWERED,
    }
    llm = _model(FakeHosts(local=completion(json.dumps(draft))))
    findings = make_findings(("discoloration", "mild", 0.8))
    graph = build_care_plan_graph(AgentDeps(retriever=retriever, catalog=catalog), InMemorySaver())
    with tracing.span("request"):
        await graph.ainvoke(
            {"scan_id": "s", "clinic": "demo-andheri", "findings": findings.model_dump(mode="json"),
             "triage": triage(findings).model_dump(mode="json")},
            {"configurable": {"thread_id": "t"}}, context=AgentRun(llm=llm),
        )  # fmt: skip
    done = spans.get_finished_spans()
    assert {"plan.gate", "plan.retrieve", "plan.draft", "plan.validate", "plan.estimate"} <= {s.name for s in done}
    parents = {s.context.span_id: s.name for s in done}
    of = {s.name: parents.get(s.parent.span_id) for s in done if s.parent}
    assert of["rag.search"] == "plan.retrieve" and of["llm.care_plan.draft"] == "plan.draft"
    assert len({s.context.trace_id for s in done}) == 1
    assert not [s for s in done if s.status.status_code is trace.StatusCode.ERROR]


@pytest.mark.parametrize("answer", [streamed(ANSWERED), httpx2.Response(400, json={"error": f"{TYPED} {KEY}"})])
async def test_nothing_that_was_typed_answered_or_secret_is_in_a_trace(spans, retriever, answer):
    llm = _model(FakeHosts(local=answer))
    try:
        async for _ in answer_stream(
            question=TYPED, history=[{"role": "user", "content": TYPED}], retriever=retriever, llm=llm
        ):
            pass
    except ModelUnavailable:
        pass
    assert {"rag.search", "llm.answer"} <= set(_names(spans))
    _nothing_private(spans)


async def test_a_failure_leaves_its_kind_and_not_its_words(spans):
    with pytest.raises(ValueError), tracing.span("step"):
        raise ValueError(f"can't read {TYPED}")
    [done] = spans.get_finished_spans()
    assert done.status.status_code is trace.StatusCode.ERROR and done.attributes["error.type"] == "ValueError"
    _nothing_private(spans)


async def test_a_photo_and_a_picture_model_answer_stay_out(spans):
    from smileos.vision.schemas import Findings

    llm = _model(FakeHosts(local=completion(f'{{"wrong": "{ANSWERED}"}}')))
    with pytest.raises(ModelUnavailable):
        await llm.structured(operation="vision", system="s", user=TYPED, schema=Findings, images=[b"marigold-photo"])
    assert "llm.vision" in _names(spans)
    _nothing_private(spans)


def test_a_request_is_named_by_its_route_and_never_by_what_is_in_the_link(spans):
    api = TestClient(create_app(Settings(env="test")), raise_server_exceptions=False)  # no database, so it fails inside
    assert api.get(f"/api/public/share/{TOKEN}?q={TYPED}", headers={"X-AI-Key": KEY}).status_code == 500
    api.get(f"/api/{TYPED}")
    api.get("/healthz")
    assert _names(spans) == ["GET /api/public/share/{token}", "GET, no such page"]
    _nothing_private(spans)


def _nothing_private(exporter) -> None:
    import base64

    told = "".join(s.to_json() for s in exporter.get_finished_spans())
    photo = base64.b64encode(b"marigold-photo").decode()
    assert told and "marigold" not in told and photo not in told
