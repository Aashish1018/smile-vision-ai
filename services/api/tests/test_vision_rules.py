"""Deterministic layers on top of the vision model: scoring and triage."""

from pathlib import Path

import pytest

from smileos.agents.catalog import load_catalog
from smileos.vision.schemas import Category, Severity
from smileos.vision.scoring import PART, POINTS, Scores, deductions, score_findings
from smileos.vision.triage import TriageLevel, triage

KNOWLEDGE = Path(__file__).parents[1] / "knowledge"


def score(findings) -> Scores:
    scores = score_findings(findings)
    assert scores
    return scores


def test_ten_means_that_nobody_would_notice_anything(findings_factory):
    assert set(score(findings_factory()).model_dump().values()) == {10}


def test_crooked_teeth_alone_cost_a_lot(findings_factory):
    """They used to get 9.3 of 10, however bad they were."""
    mild, moderate, marked = (score(findings_factory(("crowding", s, 0.9))) for s in Severity)
    assert (mild.overall, moderate.overall, marked.overall) == (9, 7.5, 6)
    assert moderate.alignment == 7.5 and moderate.color == 10


def test_a_mouth_with_a_lot_wrong_ends_up_at_the_bottom(findings_factory):
    """Five marked problems used to get 6.6."""
    kinds = ("crowding", "discoloration", "chipped_or_worn", "missing_tooth", "plaque_or_calculus")
    assert score(findings_factory(*((kind, "marked", 0.6) for kind in kinds))).overall == 1


def test_how_sure_the_model_was_makes_no_difference(findings_factory):
    assert score(findings_factory(("crowding", "mild", 0.5))) == score(findings_factory(("crowding", "mild", 0.95)))


def test_the_same_crookedness_only_counts_once(findings_factory):
    both = score(findings_factory(("crowding", "moderate", 0.7), ("misalignment", "mild", 0.7)))
    assert both == score(findings_factory(("crowding", "moderate", 0.7)))


def test_every_point_lost_belongs_to_a_note(findings_factory):
    f = findings_factory(
        ("crowding", "moderate", 0.7), ("plaque_or_calculus", "mild", 0.6), ("gum_recession", "marked", 0.6)
    )
    lost: dict[str, float] = {}
    for d in deductions(f):
        assert d.dimension == PART[f.observations[d.observation].category]
        lost[d.dimension] = max(lost.get(d.dimension, 0), d.points)
    parts = score(f).model_dump()
    overall = parts.pop("overall")
    assert parts == {part: 10 - lost.get(part, 0) for part in parts}
    assert overall == 10 - sum(lost.values())


def test_every_kind_of_note_counts_somewhere_but_a_spot_never_does():
    """What a spot is, nobody can tell from a photo. It's about being seen, not about looks."""
    assert set(Category) - set(PART) == {Category.SOFT_TISSUE_LESION}
    assert set(PART) == set(POINTS) and set(PART.values()) == set(Scores.model_fields) - {"overall"}
    for steps in POINTS.values():
        assert 0 < steps[Severity.MILD] < steps[Severity.MODERATE] < steps[Severity.MARKED] < 10


def _left(kind: str, severity: str, findings_factory) -> dict[str, float]:
    catalog = load_catalog(KNOWLEDGE / "catalog.yaml")
    [note] = deductions(findings_factory((kind, severity, 0.9)), catalog.treatments.values())
    return note.after


def test_a_treatment_gives_back_only_what_it_can_change(findings_factory):
    assert _left("crowding", "moderate", findings_factory) == {"ALIGNERS": 0, "BRACES": 0}
    assert _left("crowding", "marked", findings_factory) == {"BRACES": 0}  # too much for aligners
    assert _left("missing_tooth", "mild", findings_factory) == {"IMPLANT": 0, "BRIDGE": 0}


def test_some_treatments_leave_something(findings_factory):
    """A cleaning takes stains off but not the tooth's own colour, and gums don't grow back."""
    colour = _left("discoloration", "moderate", findings_factory)
    assert (
        colour["WHITEN_HOME"]
        == colour["WHITEN_OFFICE"]
        == 0
        < colour["CLEAN"]
        == POINTS[Category.DISCOLORATION]["mild"]
    )
    assert "SRP" not in _left("gum_recession", "marked", findings_factory)
    assert "RCT" not in _left("visible_decay", "marked", findings_factory)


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
