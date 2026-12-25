"""Rule-based triage on top of the model's findings.

Escalation is deliberately not left to the LLM, and it's for extreme cases only: something that nobody could miss, and
that a model is sure about. It takes everything else off the screen, so a guess must never do that. Whatever is milder
stays a note that says who should look, next to the scores, the treatments and the try-on.
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel

from smileos.vision.schemas import Category, Findings, Observation, Severity


class TriageLevel(StrEnum):
    RETAKE = "retake"  # photo can't support screening
    ROUTINE = "routine"  # cosmetic / maintenance only
    SEE_DENTIST = "see_dentist"  # extreme: a visit comes before anything else
    UNSEEN = "unseen"  # the model didn't answer, so nobody has looked for spots, sores or decay yet


class Triage(BaseModel):
    level: TriageLevel
    reasons: list[str]


SURE_ENOUGH = 0.7
_EXTREME = {
    Category.SOFT_TISSUE_LESION: "A sore, patch or lump that stands out ({}) should be examined in person.",
    Category.VISIBLE_DECAY: "What looks like deep decay ({}) should be treated first.",
    Category.GUM_INFLAMMATION: "Badly swollen or bleeding gums ({}) should be treated first.",
}


def is_extreme(o: Observation) -> bool:
    return o.category in _EXTREME and o.severity == Severity.MARKED and o.confidence >= SURE_ENOUGH


def triage(findings: Findings, *, looked: bool = True) -> Triage:
    if not looked:
        return Triage(level=TriageLevel.UNSEEN, reasons=["Nobody has looked at the gums, the colour or for spots yet."])
    if findings.image_quality == "poor" or not findings.teeth_visible:
        return Triage(level=TriageLevel.RETAKE, reasons=findings.quality_issues or ["Teeth not clearly visible"])

    reasons = [_EXTREME[o.category].format(o.location) for o in findings.observations if is_extreme(o)]
    if reasons:
        return Triage(level=TriageLevel.SEE_DENTIST, reasons=reasons)
    return Triage(level=TriageLevel.ROUTINE, reasons=[])
