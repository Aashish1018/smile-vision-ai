"""Structured screening findings returned by the vision model.

The schema is the contract with the model: closed vocabularies, a confidence on every
observation, and a mandatory image-quality assessment so poor photos produce "retake"
instead of invented findings.
"""

from __future__ import annotations

import re
from enum import StrEnum

from pydantic import BaseModel, Field, computed_field

from smileos.guardrails.safety import screening_text
from smileos.vision.teeth import teeth_at

EVIDENCE_MAX = 240
SUMMARY_MAX = 600

# Small models fill in what they don't see: a "soft_tissue_lesion" at "None observed", because of "No visible sores,
# patches, or lumps". It only counts as nothing if the place is no place and the evidence says no more than "no".
_NO_PLACE = re.compile(
    r"\W*(?:none|nothing|n/?a|not applicable)(?: (?:seen|visible|observed|noted|found|present))?\W*", re.IGNORECASE
)
_NOTHING = re.compile(r"\W*(?:none|nothing|n/?a|no)\b", re.IGNORECASE)
_BUT = re.compile(
    r"\b(?:but|however|though|although|except|apart|other than|clear|may|might|could|possibl[ey]|likely)\b",
    re.IGNORECASE,
)


class Category(StrEnum):
    DISCOLORATION = "discoloration"
    MISALIGNMENT = "misalignment"
    CROWDING = "crowding"
    SPACING = "spacing"
    CHIPPED_OR_WORN = "chipped_or_worn"
    MISSING_TOOTH = "missing_tooth"
    GUM_INFLAMMATION = "gum_inflammation"
    GUM_RECESSION = "gum_recession"
    PLAQUE_OR_CALCULUS = "plaque_or_calculus"
    VISIBLE_DECAY = "visible_decay"
    SOFT_TISSUE_LESION = "soft_tissue_lesion"


class Severity(StrEnum):
    MILD = "mild"
    MODERATE = "moderate"
    MARKED = "marked"


class ImageQuality(StrEnum):
    GOOD = "good"
    ACCEPTABLE = "acceptable"
    POOR = "poor"


class Observation(BaseModel):
    category: Category
    location: str = Field(description="Where in the mouth, e.g. 'upper front teeth', 'lower left gum line'.")
    severity: Severity
    confidence: float = Field(ge=0, le=1, description="How sure you are this is visible in the photo.")
    evidence: str = Field(max_length=EVIDENCE_MAX, description="What in the image supports this, in plain words.")

    @computed_field(description="FDI numbers of the teeth `location` means. Empty if it can't be placed.")
    @property
    def teeth(self) -> list[int]:
        """Worked out by rule from the words, so it isn't part of what the model is asked for."""
        return teeth_at(self.location)

    def says_nothing_was_seen(self) -> bool:
        nothing = _NO_PLACE.fullmatch(self.location) and _NOTHING.match(self.evidence)
        return bool(nothing) and not _BUT.search(self.evidence)


class Findings(BaseModel):
    image_quality: ImageQuality
    quality_issues: list[str] = Field(default_factory=list, description="e.g. 'blurry', 'teeth not visible'.")
    teeth_visible: bool
    observations: list[Observation] = Field(default_factory=list, max_length=12)
    summary: str = Field(max_length=SUMMARY_MAX, description="Two or three neutral, plain-language sentences.")

    def seen(self) -> Findings:
        """A copy without the observations that only say that nothing was seen. When in doubt, one stays."""
        return self.model_copy(update={"observations": [o for o in self.observations if not o.says_nothing_was_seen()]})

    def in_screening_language(self) -> Findings:
        """A copy whose model-written text never states a diagnosis. Run it before anything reads the findings."""
        return self.model_copy(
            update={
                "summary": screening_text(self.summary, limit=SUMMARY_MAX, notice=True),
                "quality_issues": [screening_text(q) for q in self.quality_issues],
                "observations": [
                    o.model_copy(
                        update={
                            "location": screening_text(o.location),
                            "evidence": screening_text(o.evidence, limit=EVIDENCE_MAX),
                        }
                    )
                    for o in self.observations
                ],
            }
        )

    def describe(self, min_confidence: float = 0.0) -> str:
        """One line per observation, for prompts. Never includes the patient's identity."""
        lines = [
            f"- {o.category.value} ({o.severity.value}, confidence {o.confidence:.2f}) at {o.location}: {o.evidence}"
            for o in self.observations
            if o.confidence >= min_confidence
        ]
        return "\n".join(lines) or "- No notable observations."
