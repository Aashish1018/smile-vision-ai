"""The smile score out of 10, worked out by rule from the notes. 10 means that nobody would notice anything.

It isn't a clinical measurement, and the points are our own judgement and not a study's. Every part of the smile starts
at 10 and loses the points of its worst note, so that the same crookedness never counts twice. The whole score loses
what all its parts lost:

    part    = 10 - POINTS of its worst note
    overall = 10 - what the parts lost, and never below 1

How sure the model was makes no difference, so the same notes always give the same score. `deductions` traces every
point to its note, and says what each treatment would leave of it. A treatment only gives back what it can change.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Literal, Protocol

from pydantic import BaseModel, Field

from smileos.vision.schemas import Category, Findings, ImageQuality, Observation, Severity

BEST, WORST = 10.0, 1.0
Part = Literal["color", "alignment", "spacing", "tooth_integrity", "gum_health"]

# The part that each kind of note belongs to. A spot in the mouth isn't about looks, so it never counts.
PART: dict[Category, Part] = {
    Category.DISCOLORATION: "color",
    Category.MISALIGNMENT: "alignment",
    Category.CROWDING: "alignment",
    Category.SPACING: "spacing",
    Category.MISSING_TOOTH: "spacing",
    Category.CHIPPED_OR_WORN: "tooth_integrity",
    Category.VISIBLE_DECAY: "tooth_integrity",
    Category.GUM_INFLAMMATION: "gum_health",
    Category.GUM_RECESSION: "gum_health",
    Category.PLAQUE_OR_CALCULUS: "gum_health",
}


def _steps(mild: float, moderate: float, marked: float) -> dict[Severity, float]:
    return {Severity.MILD: mild, Severity.MODERATE: moderate, Severity.MARKED: marked}


# What stands out from across a table costs the most: crooked teeth, and a tooth that isn't there.
POINTS: dict[Category, dict[Severity, float]] = {
    Category.MISALIGNMENT: _steps(1, 2.5, 4),
    Category.CROWDING: _steps(1, 2.5, 4),
    Category.MISSING_TOOTH: _steps(1.5, 2.5, 4),
    Category.SPACING: _steps(0.5, 1.5, 3),
    Category.DISCOLORATION: _steps(0.5, 1.5, 3),
    Category.CHIPPED_OR_WORN: _steps(0.5, 1.5, 3),
    Category.VISIBLE_DECAY: _steps(1, 2, 3),
    Category.GUM_INFLAMMATION: _steps(0.5, 1.5, 2.5),
    Category.PLAQUE_OR_CALCULUS: _steps(0.5, 1.5, 2.5),
    Category.GUM_RECESSION: _steps(0.5, 1, 2),
}


class Scores(BaseModel):
    """Each from 1 to 10."""

    color: float
    alignment: float
    spacing: float
    tooth_integrity: float
    gum_health: float
    overall: float


class Deduction(BaseModel):
    """What one note takes from its part of the score. Only the worst note of a part counts."""

    dimension: Part
    observation: int = Field(description="Its position in the list of observations, from 0.")
    points: float
    after: dict[str, float] = Field(
        description="What it would still take after a treatment, by the treatment's code. "
        "A treatment that doesn't change how it looks isn't listed."
    )


class Treats(Protocol):
    @property
    def code(self) -> str: ...

    def what_is_left(self, note: Observation) -> Severity | None: ...


def deductions(findings: Findings, treatments: Iterable[Treats] = ()) -> list[Deduction]:
    treatments = list(treatments)
    taken: list[Deduction] = []
    for i, note in enumerate(findings.observations):
        if part := PART.get(note.category):
            steps = POINTS[note.category]
            left = {t.code: t.what_is_left(note) for t in treatments}
            after = {code: steps[s] if s else 0.0 for code, s in left.items() if s != note.severity}
            taken.append(Deduction(dimension=part, observation=i, points=steps[note.severity], after=after))
    return taken


def score_findings(findings: Findings) -> Scores | None:
    """None when the photo can't support a score, because it's poor or shows no teeth."""
    if findings.image_quality == ImageQuality.POOR or not findings.teeth_visible:
        return None
    lost: dict[Part, float] = dict.fromkeys(PART.values(), 0.0)
    for d in deductions(findings):
        lost[d.dimension] = max(lost[d.dimension], d.points)
    parts = {part: BEST - points for part, points in lost.items()}
    return Scores(**parts, overall=max(WORST, BEST - sum(lost.values())))
