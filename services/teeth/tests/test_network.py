"""The whole way with drawn teeth instead of photographed ones, in half a minute on a plain processor."""

import json
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest

from teeth.find import matched, split, summed
from teeth.views import CELL, HIGH, WIDE, answers, frame, read, show, somehow, spoil

EXAM = Path(__file__).resolve().parents[2] / "api/tests/mouths"


def drawn(n: int) -> tuple[np.ndarray, np.ndarray]:
    """Two rows of light blocks on red."""
    rng = np.random.default_rng(n)
    picture, teeth = np.full((240, 360, 3), (150, 50, 50), np.uint8), np.zeros((240, 360), np.uint8)
    wide = int(rng.integers(26, 34))
    for i in range(8):
        for row, (top, bottom) in enumerate(((60, 118), (124, 170))):
            at = 180 + (i - 4) * wide + 2
            number = (14 - i if i < 4 else 17 + i) + (30 if row and i < 4 else 10 if row else 0)
            box = (at, top + int(rng.integers(0, 5))), (at + wide - 4, bottom)
            cv2.rectangle(picture, *box, (225, 215, 190), -1)
            cv2.rectangle(teeth, *box, number, -1)
    return picture, teeth


def said(true: dict[str, np.ndarray]) -> np.ndarray:
    """What a network that's always right would say."""
    rows = np.stack([(true["row"] == k) * 12.0 for k in range(3)])
    heat = np.clip(true["heat"], 1e-4, 1 - 1e-4)
    return np.concatenate([rows, np.log(heat / (1 - heat))[None], true["middle"]])


def test_right_answers_become_the_right_teeth():
    for path in sorted(EXAM.glob("*-smile.webp")):
        _, sheet = show(*(picture := read(path)), frame(picture[1]))
        cells, found = split(said(answers(sheet)))
        score = summed([matched(cells, sheet[CELL // 2 :: CELL, CELL // 2 :: CELL])])
        assert score["f1"] > 0.95, (path.name, score)
        assert {t["upper"] for t in found} == {True, False}


def test_a_view_and_its_answers_are_turned_together():
    picture, teeth = drawn(0)
    rng = np.random.default_rng(1)
    for _ in range(20):
        seen, sheet = show(picture, teeth, somehow(rng, teeth))
        assert seen.shape == (HIGH, WIDE, 3)
        light = seen[..., 1] > 130
        known = (seen != (124, 116, 104)).any(2)
        assert (light == (sheet > 0))[known].mean() > 0.97
        assert spoil(rng, seen).shape == seen.shape


def test_an_empty_view_has_no_teeth():
    empty = answers(np.zeros((HIGH, WIDE), np.uint8))
    assert split(said(empty))[1] == []
    assert summed([matched(np.zeros((4, 4)), np.zeros((4, 4)))])["f1"] == 0


def test_two_teeth_in_one_outline_are_not_found():
    true = np.zeros((20, 20), int)
    true[:, :10], true[:, 10:] = 11, 21
    assert matched(np.ones((20, 20), int), true)["right"] == 0


def test_it_learns_and_says_the_same_in_the_browsers_format(tmp_path, monkeypatch):
    torch = pytest.importorskip("torch")
    from teeth import export, train

    for n in range(24):
        picture, teeth = drawn(n)
        cv2.imwrite(str(tmp_path / f"{n:06d}.jpg"), picture[..., ::-1])
        cv2.imwrite(str(tmp_path / f"{n:06d}.png"), teeth)
    run = tmp_path / "run"
    options = "--rounds 2 --at-once 6 --workers 0 --from-scratch --backbone mobilenetv3_small_050"
    monkeypatch.setattr(sys, "argv", ["train", str(tmp_path), "--out", str(run), *options.split()])
    torch.set_num_threads(4)
    train.main()
    rounds = [json.loads(line) for line in (run / "rounds.jsonl").read_text().splitlines()]
    assert rounds and np.isfinite(rounds[-1]["loss_all"])

    monkeypatch.setattr(sys, "argv", ["export", str(run / "best.pt"), str(tmp_path / "teeth.onnx")])
    export.main()
    kept = torch.load(run / "best.pt", weights_only=True)
    net = train.ToothFinder(backbone=kept["backbone"])
    net.load_state_dict(kept["weights"])
    assert export.export(net, tmp_path / "again.onnx") < 1.0
    assert (tmp_path / "teeth.onnx").stat().st_size < 4e6
