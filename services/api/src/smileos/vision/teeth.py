"""Which teeth a place in words means, so a note can be drawn on a map of the mouth.

The model describes places freely: "upper left central incisor", "lower gum line near the molars". These
rules read the words in order and return FDI tooth numbers: the first digit is the quarter of the mouth
(1 upper right, 2 upper left, 3 lower left, 4 lower right), the second counts back from the middle. Left
and right are the patient's own, as on any dental chart.

A place that ends in numbers, such as "upper right canine (13)", means just those teeth.

A place that isn't on the teeth or gums, or that the rules can't read, gives an empty list. The UI then
says the note isn't on the map instead of guessing.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from itertools import pairwise

# Not on the teeth, unless it names the side of a tooth ("tongue side", "lip line").
_ELSEWHERE = re.compile(
    r"\b(?:tongue|lips?|cheeks?|palate|roof|floor|throat|tonsils?|corners?|chin|skin|face)\b"
    r"(?![ -](?:line|side|facing))"
)
_FROM_THE_FRONT = re.compile(r"\b(?:viewer|observer|image|photo|picture|screen)")

_POSITIONS: dict[str, set[int]] = {
    "central": {1},
    "lateral": {2},
    "incisor": {1, 2},
    "canine": {3},
    "premolars": {4, 5},
    "premolar_1": {4},
    "premolar_2": {5},
    "premolar": {4, 5},
    "molars": {6, 7},
    "molar_1": {6},
    "molar_2": {7},
    "wisdom": {8},
    "molar": {6, 7},
}
_REGIONS: dict[str, set[int]] = {"front": {1, 2, 3}, "back": {4, 5, 6, 7}}
_WHOLE_ROW = {1, 2, 3, 4, 5, 6, 7}
_QUARTER = {("upper", "right"): 1, ("upper", "left"): 2, ("lower", "left"): 3, ("lower", "right"): 4}

_WORDS = re.compile(
    r"""\b(?:
      (?P<upper>upper|top|maxillary)
    | (?P<lower>lower|bottom|mandibular)
    | (?P<left>left)
    | (?P<right>right)
    | (?P<central>centrals?(?:\ incisors?)?|two\ front\ teeth|front\ two\ teeth|midline)
    | (?P<lateral>laterals?(?:\ incisors?)?)
    | (?P<incisor>incisors?)
    | (?P<canine>canines?|cuspids?|eye[ -]?(?:tooth|teeth))
    | (?P<premolars>first\ and\ second\ (?:pre-?molars|bicuspids))
    | (?P<premolar_1>first\ (?:pre-?molars?|bicuspids?))
    | (?P<premolar_2>second\ (?:pre-?molars?|bicuspids?))
    | (?P<premolar>pre-?molars?|bicuspids?)
    | (?P<molars>first\ and\ second\ molars)
    | (?P<molar_1>first\ molars?)
    | (?P<molar_2>second\ molars?)
    | (?P<wisdom>third\ molars?|wisdom\ (?:tooth|teeth))
    | (?P<molar>molars?)
    | (?P<front>front|anterior)
    | (?P<back>back|posterior|rear)
    | (?P<everywhere>teeth|gums?|gum-?line|gingivae?|gingival|enamel|overall|throughout|generali[sz]ed)
    )\b""",
    re.VERBOSE,
)


@dataclass
class _Place:
    row: str | None = None
    side: str | None = None
    positions: set[int] = field(default_factory=set)
    region: set[int] = field(default_factory=set)

    @property
    def named(self) -> bool:
        return bool(self.positions or self.region)

    def teeth(self) -> set[int]:
        # "upper front incisors" narrows down; "front teeth and molars" adds up.
        narrowed = self.positions & self.region or self.positions | self.region or _WHOLE_ROW
        return {
            quarter * 10 + position
            for (row, side), quarter in _QUARTER.items()
            if self.row in (None, row) and self.side in (None, side)
            for position in narrowed
        }


_NUMBERS = re.compile(r"\((?P<numbers>[1-4][1-8](?:, ?[1-4][1-8])*)\)\W*$")


def teeth_at(location: str) -> list[int]:
    if numbers := _NUMBERS.search(location):
        return sorted({int(n) for n in numbers["numbers"].split(",")})
    text = location.lower()
    if _ELSEWHERE.search(text):
        return []

    places = [_Place()]
    found = False
    for match in _WORDS.finditer(text):
        word, now = str(match.lastgroup), places[-1]
        found = True
        if word in ("upper", "lower"):
            if now.row:  # "upper left and lower right": a second place begins
                places.append(_Place(row=word))
            else:
                now.row = word
        elif word in ("left", "right"):
            if now.side:  # "upper left and right": the same row, the other side
                places.append(_Place(row=now.row, side=word))
            else:
                now.side = word
        elif word != "everywhere":
            # A name counts for every place still waiting for one: "upper left and lower right molars".
            for place in [p for p in places if not p.named] or [now]:
                place.positions |= _POSITIONS.get(word, set())
                place.region |= _REGIONS.get(word, set())

    if not found or (not any(p.named for p in places) and re.search(r"\btooth\b", text)):
        return []  # nothing to go by, or one tooth without saying which

    for here, following in pairwise(places):
        here.row = here.row or following.row  # "left and right upper molars"
    teeth = {t for p in places for t in p.teeth()}
    if _FROM_THE_FRONT.search(text):  # "left side of the photo" is the patient's right
        teeth = {{1: 2, 2: 1, 3: 4, 4: 3}[t // 10] * 10 + t % 10 for t in teeth}
    return sorted(teeth)
