import json

import numpy as np

from teeth.people import LOWER, UPPER, person


def test_the_same_number_is_always_the_same_person():
    assert json.dumps(person(7)) == json.dumps(person(7)) != json.dumps(person(8))


def test_everybody_could_exist():
    everybody = [person(n) for n in range(400)]
    json.dumps(everybody)
    for who in everybody:
        teeth = who["teeth"]
        assert set(teeth["moved"]) == {str(t) for t in UPPER + LOWER}
        assert not {int(t) for t in teeth.get("decay", {})} & set(teeth["missing"])
        assert len(teeth["missing"]) < 8


def test_no_kind_of_person_or_light_is_missing():
    everybody = [person(n) for n in range(400)]
    pigment = np.histogram([p["skin"]["pigment"] for p in everybody], bins=6, range=(0.3, 2.1))[0]
    assert pigment.min() > 40  # as many dark faces as pale ones
    assert sum(p["exposure"] < -0.5 for p in everybody) > 20
    assert sum(p["expression"]["jawOpen"] > 0.06 for p in everybody) > 60
    assert sum(bool(p["teeth"]["missing"]) for p in everybody) > 80
