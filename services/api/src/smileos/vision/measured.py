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
from smileos.vision.triage import SURE_ENOUGH, is_extreme

# In millimetres. The limits of the Index of Orthodontic Treatment Need, which grades how far neighbours are out of line
# (Brook & Shaw 1989): up to 2 is little, up to 4 moderate, and more is severe.
_LITTLE, _MODERATE = 2, 4
# All five steps between the six front teeth added up, much like Little's irregularity index (Little 1975), where 4 to 6
# is moderate and from 7 on it's severe. A photo from the front shows only a part of what he measured on plaster. Of 45
# mouths that look straight, 2 have a row above the first limit, and of 16 that look crooked, 9.
_UNEVEN, _SUM_LITTLE, _SUM_MODERATE = 3.6, 4, 7
_NEARLY_LEVEL = 2.6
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
Row = Literal["upper", "lower"]
Share = Annotated[float, Field(ge=-0.5, le=1.5, description="Part of the photo's width or height, from its top left.")]


class Fact(BaseModel):
    """One thing that's out of line, compared with a regular row of teeth."""

    model_config = ConfigDict(extra="forbid")
    row: Row
    kind: Kind
    tooth: FrontTooth | None = Field(description="Empty if it isn't clear which one it is.")
    beside: FrontTooth | None = Field(description="The neighbour it was compared with.")
    mm: float = Field(ge=1, le=15, allow_inf_nan=False)

    @model_validator(mode="after")
    def _teeth_of_that_row(self) -> Self:
        if any(t and _row(t) != self.row for t in (self.tooth, self.beside)):
            raise ValueError("a tooth of the other row")
        return self


class Outline(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fdi: int | None = Field(ge=11, le=48, description="Empty if it isn't clear which tooth this is.")
    line: list[tuple[Share, Share]] = Field(min_length=3, max_length=48)


class Judged(BaseModel):
    """A row with enough front teeth in sight to judge it."""

    model_config = ConfigDict(extra="forbid")
    row: Row
    uneven: float = Field(ge=0, le=60, allow_inf_nan=False, description="The steps between its front teeth, added up.")
    off: list[FrontTooth] = Field(default=[], max_length=6, description="Those that stand too high or too low.")

    @model_validator(mode="after")
    def _teeth_of_this_row(self) -> Self:
        if any(_row(t) != self.row for t in self.off):
            raise ValueError("a tooth of the other row")
        return self


class Measured(BaseModel):
    """What the phone found in a photo."""

    model_config = ConfigDict(extra="forbid")
    teeth: list[Outline] = Field(max_length=40)
    rows: list[Judged] = Field(max_length=2)
    facts: list[Fact] = Field(max_length=24)

    @model_validator(mode="after")
    def _only_about_measured_rows(self) -> Self:
        if len(self.uneven) < len(self.rows):
            raise ValueError("a row that was measured twice")
        if any(f.row not in self.uneven for f in self.facts):
            raise ValueError("a fact about a row that wasn't measured")
        return self

    @property
    def uneven(self) -> dict[Row, float]:
        return {r.row: r.uneven for r in self.rows}


def _row(fdi: int) -> Row:
    return "upper" if fdi < 30 else "lower"


def _from_the_right(teeth: Iterable[int]) -> list[int]:
    """In the order in which a dentist reads them: from the patient's right to their left."""
    return sorted(set(teeth), key=lambda t: -(t % 10) if t // 10 in (1, 4) else t % 10)


def _name(fdi: int) -> str:
    return f"{_QUARTER[fdi // 10]} {_PLACE[fdi % 10]} ({fdi})"


def _where(row: Row, teeth: list[int]) -> str:
    if not teeth:
        return f"{row} front teeth"
    return _name(teeth[0]) if len(teeth) == 1 else f"{row} front teeth ({', '.join(map(str, teeth))})"


def _say(fact: Fact) -> str:
    who, mm = f"The {_name(fact.tooth)}" if fact.tooth else f"One of the {fact.row} front teeth", f"{round(fact.mm)} mm"
    neighbour = "the tooth beside it" + (f" ({fact.beside})" if fact.beside else "")
    match fact.kind:
        case Kind.GAP:
            return f"There's a gap of about {mm}."
        case Kind.BEHIND:
            return f"{who} is hidden behind {neighbour} by about {mm}."
        case _:
            return f"{who} stands about {mm} {fact.kind.value} than {neighbour}."


def _severity(mm: float, little: float, moderate: float) -> Severity:
    return Severity.MILD if mm <= little else Severity.MODERATE if mm <= moderate else Severity.MARKED


def _note(category: Category, row: Row, facts: list[Fact], judged: Judged | None = None) -> Observation:
    """What's out of line in a row, or its gap. An unusual sum counts too, even if no single step in it does."""
    off: list[int] = []
    facts = sorted(facts, key=lambda f: -f.mm)
    said = [_say(f) for i, f in enumerate(facts) if not i or f.tooth or f.kind != facts[0].kind]
    severity = max((_severity(f.mm, _LITTLE, _MODERATE) for f in facts), key=lambda s: s.rank, default=Severity.MILD)
    if judged and judged.uneven >= _UNEVEN:
        off = list(judged.off)
        said.insert(1, f"Added up, the {row} front teeth are about {round(judged.uneven)} mm out of line.")
        severity = max(severity, _severity(judged.uneven, _SUM_LITTLE, _SUM_MODERATE), key=lambda s: s.rank)
    evidence = ""
    for sentence in said:
        if len(evidence) + 1 + len(sentence) <= EVIDENCE_MAX:
            evidence = f"{evidence} {sentence}".strip()
    gap, known = category == Category.SPACING, all(f.tooth for f in facts)
    named = [t for f in facts for t in (f.tooth, f.beside if gap else None) if t and known]
    teeth = _from_the_right(named + off)
    where = _where(row, teeth)
    return Observation(
        category=category,
        location=f"between {'the' if teeth else 'two of the'} {where}" if gap else where,
        severity=severity,
        confidence=_SURE,
        evidence=evidence,
        measured=True,
    )


def noted(measured: Measured) -> list[Observation]:
    """At most two notes a row: its widest gap, and what's out of line. Teeth that hide each other are crowded."""
    notes = []
    for judged in measured.rows:
        row = judged.row
        here = sorted((f for f in measured.facts if f.row == row), key=lambda f: -f.mm)
        if gaps := [f for f in here if f.kind == Kind.GAP]:
            notes.append(_note(Category.SPACING, row, gaps[:1]))
        off = [f for f in here if f.kind != Kind.GAP]
        if off or judged.uneven >= _UNEVEN:
            tight = any(f.kind == Kind.BEHIND for f in off)
            notes.append(_note(Category.CROWDING if tight else Category.MISALIGNMENT, row, off, judged))
    return sorted(notes, key=lambda o: o.category != Category.SPACING)


def _in_short(measured: Measured, *, doubted: bool) -> str:
    """In a sentence or two. A row is only called level if nobody doubts it."""
    uneven = measured.uneven
    gaps = [f.mm for f in measured.facts if f.kind == Kind.GAP]
    stepped = {f.row for f in measured.facts if f.kind != Kind.GAP}
    off = {row: mm for row, mm in uneven.items() if row in stepped or mm >= _UNEVEN}
    nearly = [row for row, mm in uneven.items() if row not in off and mm >= _NEARLY_LEVEL]
    level = [row for row in uneven if row not in off and row not in nearly]
    said = []
    if off:
        mm = " and ".join(str(round(v)) for v in off.values())
        said.append(f"The {' and '.join(off)} front teeth are out of line, by about {mm} mm if you add it all up.")
    if gaps:
        said.append(f"There's a gap of about {round(max(gaps))} mm between front teeth.")
    if nearly:
        said.append(f"The {' and '.join(nearly)} front teeth are a little uneven, like many people's.")
    if level and not doubted and not gaps:
        rows = "" if len(level) == 2 else f"{level[0]} "
        said.append(f"The {rows}front teeth stand level and side by side, as far as this photo shows.")
    return " ".join(said)


def _unknown(measured: Measured | None) -> str:
    """Nobody knows how straight these teeth stand, so nobody may take them for straight."""
    if not measured:
        return "How straight the teeth stand hasn't been measured."
    if not measured.rows:
        return "How straight the teeth stand can't be told from this photo."
    if len(measured.rows) == 1:
        return f"The {'lower' if 'upper' in measured.uneven else 'upper'} ones can't be judged in this photo."
    return ""


def _without_straightness(summary: str) -> str:
    """Takes out the model's own opinion on how straight the teeth are. A sentence that's about more than that stays."""
    sentences = re.split(r"(?<=[.!?])\s+", summary.strip())
    return " ".join(s for s in sentences if not _ABOUT_STRAIGHTNESS.search(s) or _ABOUT_MORE.search(s))


def add_measured(findings: Findings, measured: Measured | None) -> Findings:
    """Findings in which measured notes stand in for the model's guesses about the same rows.

    The model keeps its worries, but not its praise: it can't tell straight teeth from crooked ones. Where a row was
    measured and came out level, only a worry that it's sure of counts, because a turned tooth can stand level too.
    """
    rows = measured.uneven if measured else {}
    ours = noted(measured) if measured else []
    ours_about: set[Row] = {_row(t) for o in ours if o.category != Category.SPACING for t in o.teeth}

    def replaced(o: Observation) -> bool:
        about = {_row(t) for t in o.teeth or [11, 41]}
        if o.category not in _STRAIGHTNESS or not about <= set(rows):
            return False
        sure = o.severity != Severity.MILD and o.confidence >= SURE_ENOUGH
        return not sure or o.category == Category.SPACING or bool(about & ours_about)

    theirs = [o for o in findings.observations if not replaced(o)]
    worried = any(o.category in _STRAIGHTNESS for o in theirs)
    urgent = any(is_extreme(o) for o in theirs)
    room = OBSERVATIONS_MAX - len(ours)
    if len(theirs) > room:  # what a dentist should see comes first
        theirs = sorted(theirs, key=lambda o: (o.category not in _NEEDS_A_LOOK, -o.confidence))[:room]

    straightness = [
        _in_short(measured, doubted=worried) if measured else "",
        "" if worried or urgent else _unknown(measured),
    ]
    rest = [findings.summary if worried and not rows else _without_straightness(findings.summary)]
    said = [*rest, *straightness] if urgent else [*straightness, *rest]
    summary = " ".join(s for s in said if s)[:SUMMARY_MAX]
    return findings.model_copy(update={"observations": [*ours, *theirs], "summary": summary})
