"""Places in words → tooth numbers."""

import pytest

from smileos.vision.schemas import Findings
from smileos.vision.teeth import teeth_at

UPPER_FRONT = [11, 12, 13, 21, 22, 23]
LOWER_FRONT = [31, 32, 33, 41, 42, 43]


@pytest.mark.parametrize(
    ("location", "teeth"),
    [
        ("upper front teeth", UPPER_FRONT),
        ("Upper Anterior Teeth", UPPER_FRONT),
        ("lower front gum line", LOWER_FRONT),
        ("upper and lower front teeth", UPPER_FRONT + LOWER_FRONT),
        ("front teeth", UPPER_FRONT + LOWER_FRONT),
        ("upper left central incisor", [21]),
        ("left upper canine", [23]),
        ("canine, upper left", [23]),
        ("upper right lateral incisor and canine", [12, 13]),
        ("upper left and right canines", [13, 23]),
        ("left and right upper first molars", [16, 26]),
        ("upper left and lower right molars", [26, 27, 46, 47]),
        ("lower front teeth, upper right first premolar", [14, *LOWER_FRONT]),
        ("upper central and lateral incisors", [11, 12, 21, 22]),
        ("upper front incisors", [11, 12, 21, 22]),
        ("lower first and second molars", [36, 37, 46, 47]),
        ("lower right pre-molars", [44, 45]),
        ("between the two front teeth, upper", [11, 21]),
        ("upper midline", [11, 21]),
        ("lower left gum line", [31, 32, 33, 34, 35, 36, 37]),
        ("tongue side of the lower incisors", [31, 32, 41, 42]),
        ("upper right wisdom tooth", [18]),
        # What's on the left of a photo is on the patient's right.
        ("upper canine on the left side of the photo", [13]),
        ("lower molars, viewer's right", [36, 37]),
    ],
)
def test_reads_places(location, teeth):
    assert teeth_at(location) == teeth


@pytest.mark.parametrize(
    "location", ["left side of the tongue", "inner lower lip", "roof of the mouth", "a single tooth", "unclear", ""]
)
def test_never_guesses(location):
    assert teeth_at(location) == []


@pytest.mark.parametrize("location", ["all teeth", "gums", "overall"])
def test_everywhere_is_every_tooth_but_the_wisdom_teeth(location):
    assert len(teeth_at(location)) == 28


def test_the_model_is_not_asked_for_tooth_numbers():
    asked = Findings.model_json_schema()["$defs"]["Observation"]["properties"]
    assert "location" in asked and "teeth" not in asked
