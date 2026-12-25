"""The online version answers with recordings, so they have to be what the server would say today."""

import io
import json

import numpy as np
import pytest
from PIL import Image

from examples.record import PHOTOS, WEB, record
from smileos.guardrails.safety import find_diagnostic_claims

FILES = ("recorded.json", "questions.json", "edits.json")


@pytest.fixture(scope="module")
def recorded():
    return {name: json.loads((WEB / name).read_text()) for name in FILES}


def _plans(files):
    return [plan for mouth in files["recorded.json"]["mouths"].values() for plan in mouth["plans"].values()]


def _cited_only(files):
    """Without the passages that only a search with the real models finds. Those that a step cites come by name."""
    for plan in _plans(files):
        cited = {n for s in [*plan["draft"]["steps"], *plan["draft"]["alternatives"]] for n in s["citations"]}
        plan["evidence"] = [e for e in plan["evidence"] if e["n"] in cited]
    return files


async def test_the_recordings_are_up_to_date(recorded, retriever):
    again = "Run `uv run python -m examples.record` again."
    now, brighter = await record(retriever)
    assert _cited_only(json.loads(json.dumps(now))) == _cited_only(recorded), again

    mouths = recorded["recorded.json"]["mouths"]
    assert set(brighter) == {name for name, m in mouths.items() if m["scan"]["preview_available"]}
    for name, image in brighter.items():
        before, shown, whitened = (
            np.asarray(Image.open(f).convert("RGB")).astype(int)
            for f in (PHOTOS / f"{name}.webp", PHOTOS / f"{name}-brighter.webp", io.BytesIO(image))
        )
        teeth = np.abs(whitened - before).max(-1) > 12
        assert np.abs(shown - whitened)[teeth].mean() < 4, again


def test_nothing_recorded_claims_a_condition(recorded):
    # The pattern that finds claims is in there as well, and so are the claims that a dentist's edits try to make.
    told = {k: v for k, v in recorded["recorded.json"].items() if k != "wording"}
    assert not find_diagnostic_claims(json.dumps([told, recorded["questions.json"]], ensure_ascii=False))
    after = [edit["plan"] for edit in recorded["edits.json"] if "plan" in edit]
    assert after and not find_diagnostic_claims(json.dumps(after, ensure_ascii=False))


def test_an_urgent_mouth_gets_a_visit_and_nothing_else(recorded):
    mouth = recorded["recorded.json"]["mouths"]["urgent"]
    assert mouth["scan"]["triage"]["level"] == "see_dentist"
    assert mouth["scan"]["scores"] is None and mouth["scan"]["preview_available"] is False
    for plan in mouth["plans"].values():
        assert [s["code"] for s in plan["draft"]["steps"]] == ["EXAM"] and not plan["draft"]["alternatives"]
        assert plan["estimate"] is None


def test_every_note_has_a_place_on_the_jaw(recorded):
    for mouth in recorded["recorded.json"]["mouths"].values():
        assert all(o["teeth"] for o in mouth["scan"]["findings"]["observations"])
