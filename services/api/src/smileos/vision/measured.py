"""How straight the front teeth stand, measured on the person's own phone and put into words here.

A language model can't tell: it called a crowded mouth "generally well-aligned". So the phone finds every tooth, lays
a regular jaw over them (apps/web/src/teeth) and sends what's out of line. Only numbers arrive, never a sentence,
because anybody can send them. How serious something is, and every word about it, is decided here. None of it can
escalate a scan or keep one from escalating.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from enum import StrEnum
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from smileos.vision.schemas import (
    EVIDENCE_MAX,
    OBSERVATIONS_MAX,
    SUMMARY_MAX,
    Category,
    Findings,
    Observation,
    Severity,
)
from smileos.vision.triage import is_extreme

# In millimetres. The limits of the Index of Orthodontic Treatment Need, which grades how far neighbours are out of line
# (Brook & Shaw 1989): up to 2 is little, up to 4 moderate, and more is severe.
_LITTLE, _MODERATE = 2, 4
# Measured is surer than guessed, but it's still only a photo.
_SURE = 0.9

_STRAIGHTNESS = {Category.CROWDING, Category.MISALIGNMENT, Category.SPACING}
_NEEDS_A_LOOK = {Category.SOFT_TISSUE_LESION, Category.VISIBLE_DECAY, Category.GUM_INFLAMMATION}
_QUARTER = {1: "upper right", 2: "upper left", 3: "lower left", 4: "lower right"}
_PLACE = {1: "front tooth", 2: "second tooth", 3: "canine"}

_ABOUT_STRAIGHTNESS = re.compile(
    r"\b(?:(?:mis)?align\w*|straight\w*|crowd\w*|crooked|overlap\w*|spac(?:es?|ed|ing)|gaps?|rotat\w*|tilt\w*)\b",
    re.IGNORECASE,
)
_ABOUT_MORE = re.compile(
    r"\b(?:spots?|sores?|patch\w*|lumps?|dark\w*|decay\w*|red\w*|swoll\w*|puffy|gums?|bleed\w*|stain\w*|yellow\w*|plaque"
    r"|tartar|film|chip\w*|worn|crack\w*|missing|bro(?:ken|wn)|white)\b",
    re.IGNORECASE,
)


class Kind(StrEnum):
    HIGHER = "higher"
    LOWER = "lower"
    BEHIND = "behind"
    GAP = "gap"


def _front_tooth(fdi: int) -> int:
    if fdi // 10 not in _QUARTER or fdi % 10 not in _PLACE:
        raise ValueError("not a front tooth")
    return fdi


FrontTooth = Annotated[int, AfterValidator(_front_tooth)]
Share = Annotated[float, Field(ge=-0.5, le=1.5, description="Part of the photo's width or height, from its top left.")]


class Fact(BaseModel):
    """One thing that's out of line, compared with a regular row of teeth."""

    model_config = ConfigDict(extra="forbid")
    kind: Kind
    tooth: FrontTooth
    beside: FrontTooth | None = Field(default=None, description="The neighbour it was compared with.")
    mm: float = Field(ge=1, le=15, allow_inf_nan=False)


class Outline(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fdi: int | None = Field(ge=11, le=48, description="Empty if it isn't clear which tooth this is.")
    line: list[tuple[Share, Share]] = Field(min_length=3, max_length=48)


class Measured(BaseModel):
    """What the phone found in a photo. `rows` are those with enough front teeth in sight to judge them."""

    model_config = ConfigDict(extra="forbid")
    teeth: list[Outline] = Field(max_length=40)
    rows: list[Literal["upper", "lower"]] = Field(max_length=2)
    facts: list[Fact] = Field(max_length=24)

    @model_validator(mode="after")
    def _only_about_measured_rows(self) -> Self:
        if any(_row(f.tooth) not in self.rows for f in self.facts):
            raise ValueError("a fact about a row that wasn't measured")
        return self


def _row(fdi: int) -> Literal["upper", "lower"]:
    return "upper" if fdi < 30 else "lower"


def _from_the_right(teeth: Iterable[int]) -> list[int]:
    """In the order in which a dentist reads them: from the patient's right to their left."""
    return sorted(set(teeth), key=lambda t: -(t % 10) if t // 10 in (1, 4) else t % 10)


def _name(fdi: int) -> str:
    return f"{_QUARTER[fdi // 10]} {_PLACE[fdi % 10]} ({fdi})"


def _where(teeth: list[int]) -> str:
    return _name(teeth[0]) if len(teeth) == 1 else f"{_row(teeth[0])} front teeth ({', '.join(map(str, teeth))})"


def _say(fact: Fact) -> str:
    who, mm = _name(fact.tooth), f"about {round(fact.mm)} mm"
    neighbour = f"the tooth beside it ({fact.beside})" if fact.beside else "the teeth beside it"
    match fact.kind:
        case Kind.GAP:
            return f"There's a gap of {mm}."
        case Kind.BEHIND:
            return f"{mm.capitalize()} of the {who} is hidden behind {neighbour}."
        case _:
            return f"The {who} stands {mm} {fact.kind.value} than {neighbour}."


def _note(category: Category, facts: list[Fact], teeth: Iterable[int]) -> Observation:
    facts = sorted(facts, key=lambda f: -f.mm)
    teeth, most, evidence = _from_the_right(teeth), facts[0].mm, _say(facts[0])
    for fact in facts[1:]:
        if len(evidence) + 1 + len(_say(fact)) <= EVIDENCE_MAX:
            evidence += f" {_say(fact)}"
    return Observation(
        category=category,
        location=f"between the {_where(teeth)}" if category == Category.SPACING else _where(teeth),
        severity=Severity.MILD if most <= _LITTLE else Severity.MODERATE if most <= _MODERATE else Severity.MARKED,
        confidence=_SURE,
        evidence=evidence,
        measured=True,
    )


def noted(measured: Measured) -> list[Observation]:
    """At most two notes a row: its widest gap, and what's out of line. Teeth that hide each other are crowded."""
    notes = []
    for row in ("upper", "lower"):
        here = [f for f in measured.facts if _row(f.tooth) == row]
        gaps = [f for f in here if f.kind == Kind.GAP and f.beside]
        off = [f for f in here if f.kind != Kind.GAP]
        for gap in sorted(gaps, key=lambda f: -f.mm)[:1]:
            notes.append(_note(Category.SPACING, [gap], [t for t in (gap.tooth, gap.beside) if t]))
        if off:
            tight = any(f.kind == Kind.BEHIND for f in off)
            notes.append(_note(Category.CROWDING if tight else Category.MISALIGNMENT, off, [f.tooth for f in off]))
    return sorted(notes, key=lambda o: o.category != Category.SPACING)


def _in_short(measured: Measured) -> str:
    off = [f.mm for f in measured.facts if f.kind != Kind.GAP]
    gaps = [f.mm for f in measured.facts if f.kind == Kind.GAP]
    said = []
    if off:
        said.append(f"Some of the front teeth are out of line by about {round(max(off))} mm.")
    if gaps:
        said.append(f"There's a gap of about {round(max(gaps))} mm between front teeth.")
    if not said and measured.rows:
        rows = f"{measured.rows[0]} front teeth" if len(measured.rows) == 1 else "front teeth"
        said.append(f"The {rows} stand level and side by side, as far as this photo shows.")
    return " ".join(said)


def _unknown(measured: Measured | None) -> str:
    """Nobody knows how straight these teeth stand, so nobody may take them for straight."""
    if not measured:
        return "How straight the teeth stand hasn't been measured."
    if not measured.rows:
        return "How straight the teeth stand can't be told from this photo."
    if len(measured.rows) == 1:
        return f"The {'lower' if measured.rows == ['upper'] else 'upper'} ones can't be judged in this photo."
    return ""


def _without_straightness(summary: str) -> str:
    """Takes out the model's own opinion on how straight the teeth are. A sentence that's about more than that stays."""
    sentences = re.split(r"(?<=[.!?])\s+", summary.strip())
    return " ".join(s for s in sentences if not _ABOUT_STRAIGHTNESS.search(s) or _ABOUT_MORE.search(s))


def add_measured(findings: Findings, measured: Measured | None) -> Findings:
    """Findings in which measured notes stand in for the model's guesses about the same rows.

    What nobody measured keeps the model's worries, but not its praise: it can't tell straight teeth from crooked ones.
    """
    rows = measured.rows if measured else []

    def replaced(o: Observation) -> bool:
        return o.category in _STRAIGHTNESS and {_row(t) for t in o.teeth or [11, 41]} <= set(rows)

    ours = noted(measured) if measured else []
    theirs = [o for o in findings.observations if not replaced(o)]
    worried = any(o.category in _STRAIGHTNESS for o in theirs)
    urgent = any(is_extreme(o) for o in theirs)
    room = OBSERVATIONS_MAX - len(ours)
    if len(theirs) > room:  # what a dentist should see comes first
        theirs = sorted(theirs, key=lambda o: (o.category not in _NEEDS_A_LOOK, -o.confidence))[:room]

    straightness = [_in_short(measured) if measured else "", "" if worried or urgent else _unknown(measured)]
    rest = [findings.summary if worried and not rows else _without_straightness(findings.summary)]
    said = [*rest, *straightness] if urgent else [*straightness, *rest]
    summary = " ".join(s for s in said if s)[:SUMMARY_MAX]
    return findings.model_copy(update={"observations": [*ours, *theirs], "summary": summary})
