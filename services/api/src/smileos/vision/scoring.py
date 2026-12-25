"""Deterministic smile-aesthetics index derived from structured findings.

These are not clinical measurements. Each dimension starts at 100 and loses points for every
observation that affects it, weighted by severity and the model's confidence:

    dimension = 100 - sum(SEVERITY_PENALTY[severity] * confidence)   (clamped to 0..100)
    overall   = weighted mean of the dimensions (WEIGHTS)

The same findings always give the same scores, and `deductions` traces every point lost back to
the observation that took it, so the UI can show why.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from smileos.vision.schemas import Category, Findings, Severity

SEVERITY_PENALTY: dict[Severity, float] = {
    Severity.MILD: 10.0,
    Severity.MODERATE: 22.0,
    Severity.MARKED: 38.0,
}

DIMENSIONS: dict[str, tuple[Category, ...]] = {
    "color": (Category.DISCOLORATION, Category.PLAQUE_OR_CALCULUS),
    "alignment": (Category.MISALIGNMENT, Category.CROWDING),
    "spacing": (Category.SPACING, Category.MISSING_TOOTH, Category.CROWDING),
    "tooth_integrity": (Category.CHIPPED_OR_WORN, Category.VISIBLE_DECAY, Category.MISSING_TOOTH),
    "gum_health": (Category.GUM_INFLAMMATION, Category.GUM_RECESSION, Category.PLAQUE_OR_CALCULUS),
}

WEIGHTS: dict[str, float] = {
    "color": 0.20,
    "alignment": 0.20,
    "spacing": 0.15,
    "tooth_integrity": 0.20,
    "gum_health": 0.25,
}


class Scores(BaseModel):
    color: int
    alignment: int
    spacing: int
    tooth_integrity: int
    gum_health: int
    overall: int


class Deduction(BaseModel):
    """Points that one observation took from one dimension."""

    dimension: str
    observation: int = Field(description="Its position in the list of observations, from 0.")
    points: float


def deductions(findings: Findings) -> list[Deduction]:
    return [
        Deduction(dimension=dim, observation=i, points=SEVERITY_PENALTY[o.severity] * o.confidence)
        for dim, categories in DIMENSIONS.items()
        for i, o in enumerate(findings.observations)
        if o.category in categories
    ]


def score_findings(findings: Findings) -> Scores | None:
    """Return None when the photo can't support scoring (poor quality or no teeth visible)."""
    if findings.image_quality == "poor" or not findings.teeth_visible:
        return None
    lost = dict.fromkeys(DIMENSIONS, 0.0)
    for d in deductions(findings):
        lost[d.dimension] += d.points
    dims = {dim: round(max(0.0, 100.0 - points)) for dim, points in lost.items()}
    overall = round(sum(dims[d] * w for d, w in WEIGHTS.items()))
    return Scores(**dims, overall=overall)
