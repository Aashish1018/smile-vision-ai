"""Care-plan graph: routing, deterministic validation, redraft loop, and human-in-the-loop resume."""

import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from smileos.agents.care_plan import AgentDeps, PlanDraft, build_care_plan_graph
from smileos.core.errors import ModelUnavailable
from smileos.vision.schemas import Category
from smileos.vision.triage import triage
from tests.conftest import FakeChatModel


def _draft(*steps, alternatives=()):
    return PlanDraft.model_validate(
        {
            "steps": [{"code": c, "quantity": q, "rationale": "because", "citations": cites} for c, q, cites in steps],
            "alternatives": [
                {"code": c, "quantity": q, "rationale": "alt", "citations": cites} for c, q, cites in alternatives
            ],
            "patient_summary": "Draft plan pending your dentist's review.",
        }
    )


async def _run(retriever, catalog, findings, llm, thread="t1"):
    graph = build_care_plan_graph(AgentDeps(llm=llm, retriever=retriever, catalog=catalog), InMemorySaver())
    config = {"configurable": {"thread_id": thread}}
    state = await graph.ainvoke(
        {"scan_id": "s", "clinic": "demo-andheri", "findings": findings.model_dump(mode="json"),
         "triage": triage(findings).model_dump(mode="json")},
        config,
    )  # fmt: skip
    return graph, config, state


async def test_routine_path_drafts_sequences_estimates_and_pauses(retriever, catalog, findings_factory):
    findings = findings_factory(("discoloration", "moderate", 0.8), ("chipped_or_worn", "mild", 0.7))
    # Deliberately out of clinical order: bonding before whitening.
    llm = FakeChatModel(responses={"PlanDraft": _draft(("BONDING", 2, [1]), ("WHITEN_OFFICE", 1, [1]))})
    graph, config, state = await _run(retriever, catalog, findings, llm)

    assert state["path"] == ["gate", "retrieve", "draft", "validate", "estimate"]
    codes = [s["code"] for s in state["draft"]["steps"]]
    # A check-up and a cleaning are added, and whitening moves before bonding.
    assert codes == ["EXAM", "CLEAN", "WHITEN_OFFICE", "BONDING"]
    est = state["estimate"]
    assert est["currency"] == "INR"
    assert est["total_low"] == 500 + 1800 + 12000 + 2 * 5000
    assert state["status"] == "pending_review"
    assert (await graph.aget_state(config)).next == ("review",)  # paused for the dentist

    final = await graph.ainvoke(Command(resume={"action": "approve", "notes": "ok"}), config)
    assert final["status"] == "approved"
    assert final["path"][-1] == "review"


async def test_dentist_edit_recomputes_estimate(retriever, catalog, findings_factory):
    findings = findings_factory(("discoloration", "moderate", 0.8))
    llm = FakeChatModel(responses={"PlanDraft": _draft(("WHITEN_OFFICE", 1, [1]))})
    graph, config, _ = await _run(retriever, catalog, findings, llm)
    edited = _draft(("EXAM", 1, [1]), ("WHITEN_HOME", 1, [1])).model_dump()
    final = await graph.ainvoke(Command(resume={"action": "approve", "draft": edited}), config)
    assert [line["code"] for line in final["estimate"]["lines"]] == ["EXAM", "WHITEN_HOME"]


async def test_invalid_codes_and_missing_citations_trigger_a_redraft(retriever, catalog, findings_factory):
    findings = findings_factory(("misalignment", "moderate", 0.8))
    drafts = iter([
        _draft(("IMPLANT", 1, [1]), ("ALIGNERS", 1, [])),  # wrong code, uncited step
        _draft(("ALIGNERS", 1, [1])),
    ])  # fmt: skip
    llm = FakeChatModel(responses={"PlanDraft": lambda _: next(drafts)})
    _, _, state = await _run(retriever, catalog, findings, llm)

    assert state["path"].count("draft") == 2
    assert "not in the allowed list" in llm.calls[1]["user"]  # errors fed back to the model
    assert [s["code"] for s in state["draft"]["steps"]] == ["EXAM", "ALIGNERS"]


async def test_lesion_escalates_without_calling_the_llm(retriever, catalog, findings_factory):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.8), ("discoloration", "marked", 0.9))
    llm = FakeChatModel()
    _, _, state = await _run(retriever, catalog, findings, llm)

    assert state["path"] == ["gate", "escalate"]
    assert [s["code"] for s in state["draft"]["steps"]] == ["EXAM", "SPECIALIST_REFERRAL"]
    assert not any(s["code"].startswith("WHITEN") for s in state["draft"]["steps"])
    assert state["status"] == "escalated"
    assert llm.calls == []


async def test_poor_photo_asks_for_retake(retriever, catalog, findings_factory):
    _, _, state = await _run(retriever, catalog, findings_factory(quality="poor"), FakeChatModel())
    assert state["path"] == ["gate", "retake"]
    assert state["status"] == "needs_retake"


@pytest.mark.parametrize("code", ["SPECIALIST_REFERRAL", "RCT"])
async def test_model_cannot_add_codes_outside_the_menu(retriever, catalog, findings_factory, code):
    findings = findings_factory(("discoloration", "mild", 0.9))
    llm = FakeChatModel(responses={"PlanDraft": _draft(("WHITEN_HOME", 1, [1]), (code, 1, [1]))})
    _, _, state = await _run(retriever, catalog, findings, llm)
    assert code not in [s["code"] for s in state["draft"]["steps"]]


async def test_redundant_treatments_for_the_same_finding_become_alternatives(retriever, catalog, findings_factory):
    # Seen with a real 3.8B model: aligners *and* bonding proposed for one small gap.
    findings = findings_factory(("discoloration", "moderate", 0.8), ("spacing", "mild", 0.7))
    llm = FakeChatModel(
        responses={
            "PlanDraft": _draft(("CLEAN", 1, [1]), ("ALIGNERS", 1, [1]), ("WHITEN_HOME", 1, [1]), ("BONDING", 1, [1]))
        }
    )
    _, _, state = await _run(retriever, catalog, findings, llm)
    assert [s["code"] for s in state["draft"]["steps"]] == ["EXAM", "CLEAN", "WHITEN_HOME", "BONDING"]
    assert [a["code"] for a in state["draft"]["alternatives"]] == ["ALIGNERS", "WHITEN_OFFICE"]
    assert "ALIGNERS" not in [line["code"] for line in state["estimate"]["lines"]]


@pytest.mark.parametrize(
    ("finding", "steps", "alternatives"),
    [
        # Crooked teeth are moved. Nobody grinds them down for veneers, and trays can't do the hard cases.
        (("crowding", "moderate", 0.9), ["EXAM", "ALIGNERS"], ["BRACES"]),
        (("crowding", "marked", 0.9), ["EXAM", "BRACES"], []),
        (("spacing", "mild", 0.9), ["EXAM", "BONDING"], ["ALIGNERS"]),
        (("gum_recession", "mild", 0.7), ["EXAM", "CLEAN"], []),  # a normal cleaning, not a deep one
        (("plaque_or_calculus", "mild", 0.7), ["EXAM", "CLEAN"], []),
        (("missing_tooth", "moderate", 0.8), ["EXAM", "BRIDGE"], ["IMPLANT"]),
    ],
)
async def test_the_rules_alone_make_the_right_plan(retriever, catalog, findings_factory, finding, steps, alternatives):
    """No model answers, or it writes about something else. What was noticed gets what fits its size."""

    class Asleep(FakeChatModel):
        async def structured(self, **_):
            raise ModelUnavailable()

    beside_the_point = FakeChatModel(responses={"PlanDraft": _draft(("EXAM", 1, [1]))})
    for llm in (Asleep(), beside_the_point):
        _, _, state = await _run(retriever, catalog, findings_factory(finding), llm)
        assert [s["code"] for s in state["draft"]["steps"]] == steps
        assert [a["code"] for a in state["draft"]["alternatives"]] == alternatives
        assert all(s["citations"] for s in state["draft"]["steps"])
        assert state["estimate"]["total_low"] > 0


async def test_every_treatment_is_the_right_size(catalog, findings_factory):
    def fits(*finding):
        return {t.code for t in catalog.helping_with(findings_factory(finding).worst())}

    assert fits("crowding", "moderate", 0.9) == {"ALIGNERS", "BRACES"}
    assert fits("crowding", "marked", 0.9) == {"BRACES"}
    assert "VENEER" in fits("misalignment", "mild", 0.9) and "VENEER" not in fits("misalignment", "moderate", 0.9)
    assert fits("gum_recession", "mild", 0.9) == set()
    assert "SRP" not in fits("plaque_or_calculus", "mild", 0.9)
    assert fits("crowding", "marked", 0.4) == set()  # a guess


def test_prune_keeps_disease_control_and_gentlest_cosmetic(catalog, findings_factory):
    from smileos.agents.care_plan import PlanStep, prune_redundant

    steps = [
        PlanStep(code=c, quantity=1, rationale="r", citations=[1]) for c in ["VENEER", "WHITEN_OFFICE", "SRP", "CLEAN"]
    ]
    findings = findings_factory(("discoloration", "marked", 0.9), ("gum_inflammation", "moderate", 0.9))
    kept, moved = prune_redundant(steps, catalog, findings.worst())
    assert {s.code for s in kept} == {"WHITEN_OFFICE", "SRP", "CLEAN"}
    assert [s.code for s in moved] == ["VENEER"]


def _articles(state) -> set[str]:
    return {e["chunk_id"].split("#")[0] for e in state["evidence"]}


async def test_every_treatment_the_plan_may_contain_brings_its_own_source(retriever, catalog, findings_factory):
    # A search for "discoloration on upper front teeth" finds crowns and gum disease, but nothing about whitening.
    seen = [c for c in Category if c != Category.SOFT_TISSUE_LESION]
    findings = findings_factory(*((c.value, "moderate", 0.8) for c in seen))
    llm = FakeChatModel(responses={"PlanDraft": _draft(("WHITEN_HOME", 1, [1]))})
    _, _, state = await _run(retriever, catalog, findings, llm)

    menu = {"EXAM", *(t.code for t in catalog.helping_with(findings.worst()))}
    assert {catalog.treatments[code].kb for code in menu} <= _articles(state)
    exam = state["draft"]["steps"][0]
    assert exam["code"] == "EXAM"
    assert [e["heading"] for e in state["evidence"] if e["n"] in exam["citations"]] == ["Check-ups"]


@pytest.mark.parametrize(
    ("findings", "steps", "alternatives"),
    [
        # The hard case needs braces, and those also do what the trays would have done.
        ((("spacing", "mild", 0.9), ("misalignment", "moderate", 0.9), ("crowding", "marked", 0.9)), ["BRACES"], []),
        # Moving the teeth closes the gap too, so nobody fills it as well.
        ((("spacing", "mild", 0.9), ("crowding", "moderate", 0.9)), ["ALIGNERS"], ["BRACES"]),
    ],
)
async def test_nobody_gets_two_treatments_for_the_same_thing(
    retriever, catalog, findings_factory, findings, steps, alternatives
):
    for draft in (_draft(("EXAM", 1, [1])), _draft(("EXAM", 1, [1]), ("ALIGNERS", 1, [2]), ("BRACES", 1, [2]))):
        llm = FakeChatModel(responses={"PlanDraft": draft})
        _, _, state = await _run(retriever, catalog, findings_factory(*findings), llm)
        assert [s["code"] for s in state["draft"]["steps"]] == ["EXAM", *steps]
        assert [a["code"] for a in state["draft"]["alternatives"]] == alternatives


async def test_what_the_model_chose_stays_and_what_it_forgot_is_added(retriever, catalog, findings_factory):
    findings = findings_factory(("discoloration", "mild", 0.9), ("spacing", "mild", 0.9))
    llm = FakeChatModel(responses={"PlanDraft": _draft(("EXAM", 1, [1]), ("ALIGNERS", 1, [2]))})
    _, _, state = await _run(retriever, catalog, findings, llm)
    assert [s["code"] for s in state["draft"]["steps"]] == ["EXAM", "CLEAN", "ALIGNERS", "WHITEN_HOME"]


async def test_a_mouth_with_a_lot_going_on_gets_a_plan_that_can_be_read(retriever, catalog, findings_factory):
    """Health first. What doesn't fit into one plan is offered next to it."""
    findings = findings_factory(*((c.value, "moderate", 0.8) for c in Category))
    _, _, state = await _run(
        retriever, catalog, findings, FakeChatModel(responses={"PlanDraft": _draft(("EXAM", 1, [1]))})
    )
    steps = [s["code"] for s in state["draft"]["steps"]]
    assert len(steps) == 6 and {"EXAM", "CLEAN", "FILLING"} <= set(steps)
    assert "BRIDGE" in [a["code"] for a in state["draft"]["alternatives"]]


async def test_the_library_also_says_something_about_the_findings_themselves(retriever, catalog, findings_factory):
    llm = FakeChatModel(responses={"PlanDraft": _draft(("ALIGNERS", 1, [1]))})
    _, _, state = await _run(retriever, catalog, findings_factory(("crowding", "moderate", 0.8)), llm)
    assert "crowding-and-spacing" in _articles(state)


@pytest.mark.parametrize(
    ("finding", "headings"),
    [
        (("visible_decay", "marked", 0.8), ["Check-ups"]),
        (("gum_inflammation", "marked", 0.8), ["Check-ups"]),
        (("soft_tissue_lesion", "marked", 0.8), ["Check-ups", "Warning signs to get checked"]),
    ],
)
async def test_a_visit_cites_only_what_it_is_about(retriever, catalog, findings_factory, finding, headings):
    """Nobody with a dark spot on a tooth should be handed an article on mouth cancer."""
    _, _, state = await _run(retriever, catalog, findings_factory(finding), FakeChatModel())
    assert [e["heading"] for e in state["evidence"]] == headings
    assert [s["citations"] for s in state["draft"]["steps"]] == [[n] for n in range(1, len(headings) + 1)]


def test_every_treatment_has_a_passage_to_cite(catalog, chunks):
    assert {t.source_id for t in catalog.treatments.values()} <= {c.id for c in chunks}
