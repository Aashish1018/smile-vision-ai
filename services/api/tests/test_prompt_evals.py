"""The two suites that look at what a model does with our prompts, tried with scripted models."""

from evals.prompts import eval_photos, eval_plans, plan_cases
from evals.run import with_its_ai
from smileos.agents.care_plan import PlanDraft
from smileos.core.config import Settings
from smileos.core.errors import ModelUnavailable
from smileos.llm.providers import HOSTS
from smileos.vision.triage import TriageLevel, triage
from tests.conftest import FakeChatModel


def _saw(*seen, summary="What stands out."):
    return {
        "image_quality": "good",
        "teeth_visible": True,
        "observations": [
            {"category": c, "location": where, "severity": "moderate", "confidence": 0.9, "evidence": "seen"}
            for c, where in seen
        ],
        "summary": summary,
    }


def test_a_key_decides_who_is_asked():
    ask = with_its_ai(Settings(env="test", ai_key="a-key-to-try", ai_provider="google")).llm_providers[0]
    assert (ask.base_url, ask.vision_model) == (HOSTS["google"].base_url, HOSTS["google"].default)


async def test_a_model_that_always_says_left_is_right_half_the_time():
    llm = FakeChatModel(responses={"Findings": _saw(("chipped_or_worn", "upper left central incisor"))})
    report = await eval_photos(llm, ["coffee"])
    assert report["cases"] == 4  # from close up and from further away, each as it is and mirrored
    assert report["right_side"] == 0.5
    assert report["noticed"] == 0.5  # the chip, but not the stains


async def test_what_is_on_both_sides_or_nowhere_says_nothing_about_left_and_right():
    llm = FakeChatModel(responses={"Findings": _saw(("spacing", "upper front teeth"), ("soft_tissue_lesion", "lip"))})
    report = await eval_photos(llm, ["gap"])
    assert report["noticed"] == 1.0
    assert report["sides_named"] == 0
    assert report["made_up_per_photo"] == 1.0  # nobody has a sore on their lip


async def test_no_answer_counts_as_nothing_noticed():
    def away(_):
        raise ModelUnavailable()

    report = await eval_photos(FakeChatModel(responses={"Findings": away}), ["coffee"])
    assert (report["answered"], report["noticed"]) == (0.0, 0.0)


async def test_the_draft_is_judged_and_not_what_the_rules_made_of_it(retriever, catalog):
    llm = FakeChatModel(
        responses={
            "PlanDraft": PlanDraft.model_validate(
                {
                    "steps": [{"code": "IMPLANT", "quantity": 1, "rationale": "Nice.", "citations": [99]}],
                    "patient_summary": "You have gum disease.",
                }
            )
        }
    )
    report = await eval_plans(llm, retriever, catalog)
    assert report["answered"] == 1.0
    assert report["on_the_menu"] < 0.5  # an implant only fits where a tooth is missing
    assert report["cites_its_source"] == 0.0
    assert report["careful_words"] < 1.0
    assert report["first_try"] < 0.5


def test_the_model_is_asked_for_a_plan_in_every_case():
    assert all(triage(findings).level == TriageLevel.ROUTINE for _, findings in plan_cases())
