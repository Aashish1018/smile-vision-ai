"""The safety laws in CLAUDE.md, each written as an attempt to break it."""

import asyncio
import uuid
from datetime import UTC, datetime

import numpy as np
import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
from scipy import ndimage

from smileos.agents.care_plan import AgentDeps, AgentRun, PlanDraft, build_care_plan_graph
from smileos.api.schemas import ScanOut
from smileos.core.config import Settings
from smileos.core.errors import AppError, BadRequest, Forbidden, ModelUnavailable
from smileos.core.security import Principal
from smileos.db.models import CarePlan, Scan
from smileos.guardrails.safety import find_diagnostic_claims
from smileos.llm.providers import HOSTS, AIs, Choice
from smileos.observability.usage import MemoryUsageRecorder
from smileos.painting.canvas import OtherPicture, paint
from smileos.painting.looks import Look
from smileos.rag.answer import answer_stream
from smileos.services import plans
from smileos.vision.measured import Measured, add_measured
from smileos.vision.screening import screen_photo
from smileos.vision.triage import TriageLevel, triage
from tests.conftest import FakeChatModel
from tests.hosts import FakeHosts, all_logs, fails_with
from tests.test_imaging import _jpeg, synthetic_smile
from tests.test_painting import KEY, FakePainter, colour, lighter, mouth, moved, painted, teeth_of

CLAIM = "You have oral cancer."


def _step(code, quantity=1, citations=(1,), rationale="because"):
    return {"code": code, "quantity": quantity, "rationale": rationale, "citations": list(citations)}


def _plan(*steps, alternatives=(), summary="Draft pending your dentist's review."):
    return {"steps": list(steps), "alternatives": list(alternatives), "patient_summary": summary}


def _scan(findings, tri, **more) -> Scan:
    return Scan(
        id=uuid.uuid4(), owner_id="p", clinic_slug="c", created_at=datetime.now(UTC), model_meta={},
        findings=findings.model_dump(mode="json"), triage=tri.model_dump(mode="json"),
        **{"preview_applied": False, **more},
    )  # fmt: skip


async def _paused(retriever, catalog, findings, *, draft=None, clinic="demo-andheri"):
    llm = FakeChatModel(responses={"PlanDraft": PlanDraft.model_validate(draft)} if draft else {})
    graph = build_care_plan_graph(AgentDeps(retriever=retriever, catalog=catalog), InMemorySaver())
    config = {"configurable": {"thread_id": "t"}}
    state = await graph.ainvoke(
        {"scan_id": "s", "clinic": clinic, "findings": findings.model_dump(mode="json"),
         "triage": triage(findings).model_dump(mode="json")},
        config,
        context=AgentRun(llm=llm),
    )  # fmt: skip
    return graph, config, state


# --- Edited plans follow the same rules as drafted ones -----------------------------------------


@pytest.mark.parametrize(
    ("edit", "message"),
    [
        (_plan(_step("VENEER", 8)), "VENEER"),  # cosmetic work on an escalated case
        (_plan(_step("EXAM", citations=[])), "source"),
        (_plan(_step("EXAM", citations=[99])), "source"),
        (_plan(_step("EXAM"), _step("EXAM")), "twice"),
        (_plan(_step("EXAM"), alternatives=[_step("VENEER")]), "VENEER"),
    ],
)
async def test_an_edit_cannot_break_the_plan_rules(retriever, catalog, findings_factory, edit, message):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.8), ("discoloration", "marked", 0.9))
    graph, config, _ = await _paused(retriever, catalog, findings)
    with pytest.raises(BadRequest, match=message):
        await graph.ainvoke(Command(resume={"action": "approve", "draft": edit}), config)


async def test_an_edit_is_reordered_reworded_and_keeps_the_exam(retriever, catalog, findings_factory):
    findings = findings_factory(("discoloration", "moderate", 0.8), ("chipped_or_worn", "mild", 0.7))
    graph, config, _ = await _paused(retriever, catalog, findings, draft=_plan(_step("WHITEN_HOME")))
    edit = _plan(_step("BONDING", 2, rationale="You have gingivitis."), _step("WHITEN_HOME"), summary=CLAIM)
    final = await graph.ainvoke(Command(resume={"action": "approve", "draft": edit}), config)

    assert [s["code"] for s in final["draft"]["steps"]] == ["EXAM", "WHITEN_HOME", "BONDING"]
    assert [line["code"] for line in final["estimate"]["lines"]] == ["EXAM", "WHITEN_HOME", "BONDING"]
    assert not find_diagnostic_claims(str(final["draft"]))


# --- Only a signed-in clinician confirms --------------------------------------------------------


async def test_an_agent_cannot_review_a_plan():
    agent = Principal(sub="mcp:x", role="dentist", clinic="demo-andheri", is_agent=True)
    with pytest.raises(Forbidden):
        await plans.review_plan(None, agent, uuid.uuid4(), "approve", None, None)  # type: ignore[arg-type]


async def test_mcp_offers_no_way_to_approve():
    from smileos.mcp.server import _agent, mcp

    assert _agent().is_agent
    assert {t.name for t in await mcp.list_tools()} == {
        "search_knowledge", "list_treatments", "estimate_cost", "pending_reviews",
    }  # fmt: skip


# --- Model text is reworded before anyone reads it ----------------------------------------------


async def test_every_text_field_of_a_scan_is_reworded(findings_factory):
    findings = findings_factory(("soft_tissue_lesion", "moderate", 0.8))
    findings.summary = CLAIM + " " + "x" * 570  # near the 600 limit, so the notice must still fit
    findings.quality_issues = [CLAIM]
    findings.observations[0].evidence = "This is a tumour. " + "y" * 220
    findings.observations[0].location = "tongue, this is cancer"
    result = await screen_photo(_jpeg(synthetic_smile()), llm=FakeChatModel({"Findings": findings}), max_side=640)

    assert not find_diagnostic_claims(result.findings.model_dump_json())
    assert not find_diagnostic_claims(" ".join(result.triage.reasons))
    type(findings).model_validate(result.findings.model_dump())  # still within the schema's limits


@pytest.mark.parametrize("claim", ["You have gum disease", "Your gums are infected", "You've got early tooth decay"])
async def test_nobody_is_told_in_plain_words_what_they_have(findings_factory, claim):
    """Looks for the words themselves. Asking the filter what it missed can't find anything that it doesn't know."""
    findings = findings_factory(("gum_inflammation", "moderate", 0.8))
    findings.summary = findings.observations[0].evidence = f"{claim}."
    result = await screen_photo(_jpeg(synthetic_smile()), llm=FakeChatModel({"Findings": findings}), max_side=640)
    assert claim not in result.findings.model_dump_json()


async def test_plan_rationales_are_reworded(retriever, catalog, findings_factory):
    draft = _plan(
        _step("WHITEN_HOME", rationale=CLAIM),
        alternatives=[_step("WHITEN_OFFICE", rationale=CLAIM)],
        summary=CLAIM + " " + "x" * 870,
    )
    _, _, state = await _paused(retriever, catalog, findings_factory(("discoloration", "mild", 0.8)), draft=draft)
    assert not find_diagnostic_claims(str(state["draft"]))
    PlanDraft.model_validate(state["draft"])


# --- Escalation is a rule -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("location", "evidence"),
    [
        ("Tongue", "No clear edge."),  # a place
        ("N/A", "A white patch."),  # something was seen
        ("None observed", "No sores, but a small white patch on the gum."),
        ("None observed", "No visible lumps. There may be a red spot on the cheek."),
        ("Not specified", "No clear border on a red lump."),
        ("None of the teeth, the left cheek", "No other sores."),
    ],
)
def test_a_possible_lesion_is_only_dropped_when_it_says_twice_that_it_is_nothing(findings_factory, location, evidence):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.8))
    findings.observations[0].location, findings.observations[0].evidence = location, evidence
    assert triage(findings.seen()).level == TriageLevel.SEE_DENTIST


def test_measured_teeth_never_push_a_warning_out(findings_factory):
    """The phone's numbers come from outside. However many there are, what a dentist must look at stays and escalates."""
    worst = findings_factory(*[("discoloration", "mild", 0.9)] * 11, ("soft_tissue_lesion", "marked", 0.7))
    teeth = (13, 12, 11, 21, 22, 23, 43, 42, 41, 31, 32, 33)
    row = lambda tooth: "upper" if tooth < 30 else "lower"  # noqa: E731
    facts = [{"row": row(t), "kind": "behind", "tooth": t, "beside": None, "mm": 5} for t in teeth]
    pairs = ((11, 21), (41, 31), (12, 11), (42, 41))
    gaps = [{"row": row(a), "kind": "gap", "tooth": a, "beside": b, "mm": 3} for a, b in pairs]
    rows = [{"row": row, "uneven": 0} for row in ("upper", "lower")]
    forged = Measured.model_validate({"teeth": [], "rows": rows, "facts": facts + gaps})
    found = add_measured(worst, forged)
    assert triage(found).level == TriageLevel.SEE_DENTIST
    type(found).model_validate(found.model_dump())  # and it can still be saved and read


async def test_a_photo_nobody_looked_at_is_never_called_fine(catalog):
    """The model doesn't answer. The scan still ends, says so, and offers nothing that would need somebody to have looked."""

    class Asleep(FakeChatModel):
        async def structured(self, **_):
            raise ModelUnavailable()

    for teeth in (None, Measured.model_validate({"teeth": [], "rows": [{"row": "upper", "uneven": 1.8}], "facts": []})):
        result = await screen_photo(_jpeg(synthetic_smile()), llm=Asleep(), max_side=640, measured=teeth)
        assert result.triage.level == TriageLevel.UNSEEN
        assert "nobody has looked" in result.triage.reasons[0].lower()
        assert result.preview is None
        assert ScanOut.of(_scan(result.findings, result.triage), catalog).scores is None


async def test_waiting_for_the_model_has_an_end():
    class Slow(FakeChatModel):
        async def structured(self, **_):
            await asyncio.sleep(30)

    result = await screen_photo(_jpeg(synthetic_smile()), llm=Slow(), max_side=640, patience_s=0.01)
    assert result.triage.level == TriageLevel.UNSEEN


# --- Escalated means no prices, previews or scores ----------------------------------------------


async def test_an_escalated_scan_has_no_preview_or_score(findings_factory, catalog):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.8))
    result = await screen_photo(_jpeg(synthetic_smile()), llm=FakeChatModel({"Findings": findings}), max_side=640)
    assert result.triage.level == TriageLevel.SEE_DENTIST
    assert result.preview is None
    out = ScanOut.of(_scan(result.findings, result.triage), catalog)
    assert (out.scores, out.deductions) == (None, [])


async def test_an_escalated_plan_has_no_prices(retriever, catalog, findings_factory):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.8))
    graph, config, state = await _paused(retriever, catalog, findings)
    assert state["estimate"] is None
    final = await graph.ainvoke(
        Command(resume={"action": "approve", "draft": _plan(_step("EXAM"), _step("SPECIALIST_REFERRAL"))}), config
    )
    assert final["status"] == "approved"
    assert final["estimate"] is None


def test_scans_saved_before_the_rule_are_held_to_it(findings_factory, catalog):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.8))
    tri = triage(findings)
    findings.summary = CLAIM
    scan = _scan(findings, tri, preview_applied=True, share_token="t")
    scan.plan = CarePlan(
        id=uuid.uuid4(), scan_id=scan.id, status="approved", draft=_plan(_step("EXAM", rationale=CLAIM)), evidence=[],
        path=[], updated_at=scan.created_at, edited=False,
        estimate={"clinic": "c", "currency": "INR", "lines": [], "total_low": 1, "total_high": 2},
    )  # fmt: skip
    out = ScanOut.of(scan, catalog)
    assert (out.scores, out.preview_available, out.share_token) == (None, False, None)
    assert out.plan and out.plan.estimate is None
    assert not find_diagnostic_claims(out.model_dump_json())


# --- A painter decides nothing ------------------------------------------------------------------


@pytest.mark.parametrize(("name", "look"), [("gap", Look.STRAIGHT), ("urgent", Look.VENEERS), ("coffee", Look.CLEANED)])
async def test_only_the_teeth_can_change(name, look):
    before, _, covers = await painted(name, look, lambda photo, mask: photo + 3)
    teeth = teeth_of(name, before.shape)
    far = np.asarray(ndimage.distance_transform_edt(~teeth)) > before.shape[1] * 0.05
    assert not covers[far].any()  # the lips' other side, the skin, everything
    if look != Look.VENEERS:
        assert (covers[teeth] > 0.9).mean() > 0.95
        assert covers.max() == 1


@pytest.mark.parametrize(
    ("name", "look", "by"),
    [("coffee", Look.STRAIGHT, 14), ("gap", Look.CLOSED, 14), ("urgent", Look.STRAIGHT, -8)],
)
async def test_moving_teeth_doesnt_change_their_colour(name, look, by):
    before, after, _ = await painted(name, look, lighter(by, less_yellow=by / 2))
    teeth = teeth_of(name, before.shape)
    assert np.linalg.norm(colour(after, teeth) - colour(before, teeth)) < 1.5  # nobody can see that


@pytest.mark.parametrize(("name", "look"), [("coffee", Look.CLEANED), ("gap", Look.WHITER), ("urgent", Look.CLEANED)])
async def test_a_new_colour_doesnt_move_teeth(name, look):
    photo, teeth = mouth(name)
    with pytest.raises(OtherPicture):
        await paint(photo, teeth, look, FakePainter(moved(0.03)), KEY)
    await paint(photo, teeth, look, FakePainter(lighter(8, less_yellow=6)), KEY)


# --- Personal details never reach the model -----------------------------------------------------


async def test_chat_history_is_redacted(retriever):
    llm = FakeChatModel()
    history = [{"role": "user", "content": "I'm at jane@example.com, call 98765 43210"}]
    async for _ in answer_stream(question="How long?", history=history, retriever=retriever, llm=llm):
        pass
    sent = str(llm.calls[-1]["messages"])
    assert "jane@example.com" not in sent
    assert "98765" not in sent
    assert "[EMAIL]" in sent


# --- Unknown prices are shown as unknown --------------------------------------------------------


def test_a_missing_price_is_reported_not_dropped(catalog):
    c = catalog.model_copy(deep=True)
    del c.clinics["demo-andheri"].prices["VENEER"]
    est = c.estimate("demo-andheri", [("EXAM", 1), ("VENEER", 8), ("NOT_A_CODE", 1)])
    assert [line.code for line in est.lines] == ["EXAM"]
    assert [(u.code, u.quantity) for u in est.unpriced] == [("VENEER", 8), ("NOT_A_CODE", 1)]


def test_a_price_range_is_narrow_enough_to_help(catalog):
    for clinic in catalog.clinics.values():
        for code, kinds in clinic.prices.items():
            assert all(k.low < k.high <= k.low * 1.2 for k in kinds), (clinic.slug, code)


def test_every_demo_clinic_prices_the_whole_catalog(catalog):
    for clinic in catalog.clinics.values():
        assert clinic.prices.keys() == catalog.treatments.keys(), clinic.slug


# --- A key that somebody brings is used and forgotten -------------------------------------------
# test_your_ai.py looks for it in the database, the files and the traces as well.


@pytest.mark.parametrize("provider", HOSTS)
async def test_no_error_and_no_log_repeats_the_key(provider):
    key = "sk-canary-4f1c9e77b2d04a"
    recorder, heard = MemoryUsageRecorder(), []
    with all_logs() as logs:
        for reply, _ in fails_with(key).values():
            http = FakeHosts({HOSTS[provider].base_url.split("/")[2]: reply}).http()
            ais, choice = AIs(Settings(), recorder, http), Choice.of(provider, "model", key, "1")
            heard.append(repr(choice))
            for ask in (
                ais.models(provider, choice.key),
                ais.model(choice).structured(operation="t", system="s", user="u", schema=PlanDraft, max_repairs=0),
            ):
                with pytest.raises(AppError) as failed:
                    await ask
                heard.append(f"{failed.value!r} {failed.value.public_message}")
    assert len(logs) >= len(heard) / 2 and recorder.calls
    assert key not in f"{heard} {logs} {recorder.calls}"
