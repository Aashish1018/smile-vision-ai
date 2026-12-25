"""Deterministic layers on top of the vision model: scoring and triage."""

import pytest

from smileos.vision.schemas import Severity
from smileos.vision.scoring import WEIGHTS, deductions, score_findings
from smileos.vision.triage import TriageLevel, triage


def test_weights_sum_to_one():
    assert abs(sum(WEIGHTS.values()) - 1.0) < 1e-9


def test_clean_smile_scores_100(findings_factory):
    scores = score_findings(findings_factory())
    assert scores is not None
    assert scores.overall == 100


def test_penalty_scales_with_severity_and_confidence(findings_factory):
    mild = score_findings(findings_factory(("discoloration", "mild", 0.5)))
    marked = score_findings(findings_factory(("discoloration", "marked", 0.9)))
    assert mild and marked
    assert mild.color == 95  # 100 - 10 * 0.5
    assert marked.color == 66  # 100 - 38 * 0.9
    assert marked.alignment == 100  # unrelated dimension untouched


def test_scores_are_deterministic(findings_factory):
    f = findings_factory(("crowding", "moderate", 0.7), ("gum_inflammation", "mild", 0.6))
    assert score_findings(f) == score_findings(f)


def test_every_point_lost_belongs_to_an_observation(findings_factory):
    f = findings_factory(("crowding", "moderate", 0.7), ("plaque_or_calculus", "mild", 0.6), ("spacing", "mild", 0.4))
    scores = score_findings(f)
    assert scores
    lost: dict[str, float] = {}
    for d in deductions(f):
        assert d.dimension in WEIGHTS and 0 <= d.observation < len(f.observations)
        lost[d.dimension] = lost.get(d.dimension, 0) + d.points
    assert {dim: round(100 - lost.get(dim, 0)) for dim in WEIGHTS} == scores.model_dump(exclude={"overall"})


def test_poor_photo_is_not_scored(findings_factory):
    assert score_findings(findings_factory(quality="poor")) is None
    assert triage(findings_factory(quality="poor")).level == TriageLevel.RETAKE


@pytest.mark.parametrize("category", ["soft_tissue_lesion", "visible_decay"])
def test_only_an_extreme_case_comes_before_everything_else(findings_factory, category):
    assert triage(findings_factory((category, "marked", 0.8))).level == TriageLevel.SEE_DENTIST
    for severity, confidence in (("marked", 0.6), ("moderate", 0.95), ("mild", 0.95)):
        assert triage(findings_factory((category, severity, confidence))).level == TriageLevel.ROUTINE


def test_swollen_gums_are_said_first_but_hide_nothing(findings_factory):
    """A good model called the pink gums of somebody who doesn't exist "marked", and was 0.9 sure."""
    findings = findings_factory(("gum_inflammation", "marked", 0.9), ("spacing", "moderate", 0.9))
    result = triage(findings)
    assert result.level == TriageLevel.ROUTINE and score_findings(findings)
    assert "before anything cosmetic" in result.reasons[0] and findings.observations[0].location in result.reasons[0]
    assert not triage(findings_factory(("gum_inflammation", "moderate", 0.9))).reasons


def test_a_spot_that_a_small_model_made_up_hides_nothing(findings_factory):
    """What a local model really said about a healthy lip. It used to hide every treatment, price and preview."""
    findings = findings_factory(("soft_tissue_lesion", "mild", 0.6), ("gum_recession", "mild", 0.7))
    findings.observations[0].location = "Inner aspect of the lower lip"
    findings.observations[0].evidence = "There is a small area that appears slightly different in color."
    assert triage(findings).level == TriageLevel.ROUTINE
    assert score_findings(findings)


def test_the_same_thing_in_several_places_is_one_note(findings_factory):
    findings = findings_factory(*[("plaque_or_calculus", "moderate", 0.9)] * 3, ("discoloration", "mild", 0.8))
    places = ("upper right teeth", "upper left teeth", "upper right teeth", "upper front teeth")
    for o, place in zip(findings.observations, places, strict=True):
        o.location = place
    findings.observations[1].severity = Severity.MARKED
    plaque, colour = findings.seen().observations
    assert (plaque.severity, plaque.location) == ("marked", "upper left teeth, upper right teeth")
    assert {16, 26} <= set(plaque.teeth) and colour.category == "discoloration"


def test_a_guess_is_not_a_note(findings_factory):
    findings = findings_factory(("soft_tissue_lesion", "marked", 0.4), ("discoloration", "mild", 0.5)).seen()
    assert [o.category for o in findings.observations] == ["discoloration"]


@pytest.mark.parametrize(
    ("location", "evidence"),
    [
        # What a small local model really wrote, with a confidence of 0.95. It sent somebody to a dentist for nothing.
        ("None observed", "No visible sores, patches, or lumps noted on the lips, cheeks, tongue, or gums."),
        ("N/A", "None."),
        ("none", "Nothing unusual."),
        ("Not applicable", "No lesions are visible."),
    ],
)
def test_an_observation_that_nothing_was_seen_is_not_a_note(findings_factory, location, evidence):
    findings = findings_factory(("soft_tissue_lesion", "mild", 0.95), ("discoloration", "mild", 0.7))
    findings.observations[0].location, findings.observations[0].evidence = location, evidence
    seen = findings.seen()
    assert [o.category for o in seen.observations] == ["discoloration"]
    assert triage(seen).level == TriageLevel.ROUTINE


def test_cosmetic_findings_are_routine(findings_factory):
    f = findings_factory(("discoloration", "marked", 0.9), ("spacing", "moderate", 0.8))
    assert triage(f).level == TriageLevel.ROUTINE
