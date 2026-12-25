"""Structured screening findings returned by the vision model.

The schema is the contract with the model: closed vocabularies, a confidence on every
observation, and a mandatory image-quality assessment so poor photos produce "retake"
instead of invented findings.
"""

from __future__ import annotations

import re
from enum import StrEnum
from typing import Annotated, Any

from pydantic import BaseModel, Field, GetJsonSchemaHandler, computed_field
from pydantic_core import CoreSchema, PydanticOmit

from smileos.guardrails.safety import screening_text
from smileos.vision.teeth import teeth_at

EVIDENCE_MAX = 240
SUMMARY_MAX = 600
LOCATION_MAX = 120
OBSERVATIONS_MAX = 12
MIN_CONFIDENCE = 0.5  # below that a model is guessing, and a guess isn't worth anybody's worry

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

    @property
    def rank(self) -> int:
        return list(Severity).index(self)


class ImageQuality(StrEnum):
    GOOD = "good"
    ACCEPTABLE = "acceptable"
    POOR = "poor"


class _NotAsked:
    """Marks a field that we fill in ourselves. The API's answers have it, but what a model is asked for doesn't."""

    @classmethod
    def __get_pydantic_json_schema__(cls, core: CoreSchema, handler: GetJsonSchemaHandler) -> dict[str, Any]:
        if handler.mode == "validation":
            raise PydanticOmit
        return handler(core)


class Observation(BaseModel):
    category: Category
    location: str = Field(description="Where in the mouth, e.g. 'upper front teeth', 'lower left gum line'.")
    severity: Severity
    confidence: float = Field(ge=0, le=1, description="How sure you are this is visible in the photo.")
    evidence: str = Field(max_length=EVIDENCE_MAX, description="What in the image supports this, in plain words.")
    measured: Annotated[bool, _NotAsked] = Field(default=False, description="Measured by rule, not seen by the model.")

    @computed_field(description="FDI numbers of the teeth `location` means. Empty if it can't be placed.")
    @property
    def teeth(self) -> list[int]:
        """Worked out by rule from the words, so it isn't part of what the model is asked for."""
        return teeth_at(self.location)

    def how_sure(self) -> str:
        return "measured" if self.measured else f"confidence {self.confidence:.2f}"

    def says_nothing_was_seen(self) -> bool:
        nothing = _NO_PLACE.fullmatch(self.location) and _NOTHING.match(self.evidence)
        return bool(nothing) and not _BUT.search(self.evidence)


def _joined(observations: list[Observation]) -> list[Observation]:
    """The same thing in several places is one note: plaque isn't four problems because the mouth has four corners."""
    notes: dict[Category, Observation] = {}
    for o in sorted(observations, key=lambda o: -o.severity.rank):
        first = notes.setdefault(o.category, o)
        if first is not o and o.location.lower() not in first.location.lower():
            both = f"{first.location}, {o.location}"
            if len(both) <= LOCATION_MAX:
                notes[o.category] = first.model_copy(update={"location": both})
    order = [o.category for o in observations]
    return sorted(notes.values(), key=lambda o: order.index(o.category))


class Findings(BaseModel):
    image_quality: ImageQuality
    quality_issues: list[str] = Field(default_factory=list, description="e.g. 'blurry', 'teeth not visible'.")
    teeth_visible: bool
    observations: list[Observation] = Field(default_factory=list, max_length=OBSERVATIONS_MAX)
    summary: str = Field(max_length=SUMMARY_MAX, description="Two or three neutral, plain-language sentences.")

    def seen(self) -> Findings:
        """What a model told us, without its guesses and without what only says that nothing was seen."""
        told = [
            o.model_copy(update={"measured": False})
            for o in self.observations
            if o.confidence >= MIN_CONFIDENCE and not o.says_nothing_was_seen()
        ]
        return self.model_copy(update={"observations": _joined(told)})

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

    def worst(self) -> dict[Category, Observation]:
        """The most serious observation of every kind, in the order in which the kinds were noticed."""
        worst: dict[Category, Observation] = {}
        for o in self.observations:
            if o.confidence >= MIN_CONFIDENCE and (
                o.category not in worst or o.severity.rank > worst[o.category].severity.rank
            ):
                worst[o.category] = o
        return worst

    def describe(self) -> str:
        """One line per observation, for prompts. Never includes the patient's identity."""
        lines = [
            f"- {o.category.value} ({o.severity.value}, {o.how_sure()}) at {o.location}: {o.evidence}"
            for o in self.observations
            if o.confidence >= MIN_CONFIDENCE
        ]
        return "\n".join(lines) or "- No notable observations."
