"""Turns a picture and its answer sheet into what the network sees and should say.

The studio's light is too good. A phone shakes, a room is yellow, and a photo from a chat has been squeezed twice, so
every view is
turned, cropped, coloured, blurred and squeezed anew each time it's shown.
"""

from collections.abc import Sequence
from pathlib import Path

import cv2
import numpy as np

from teeth.find import SMALLEST

WIDE, HIGH = 480, 320  # the same shape as today's views (apps/web/src/teeth/view.ts)
CELL = 2  # the network answers for every 2 x 2 pixels
NOTHING = (124, 116, 104)  # what's around a photo


def read(path: Path) -> tuple[np.ndarray, np.ndarray]:
    """A picture (RGB) and which tooth each pixel shows. Works for the studio's pairs and for the exam's."""
    sheet = path.with_suffix(".png") if path.suffix == ".jpg" else path.with_name(f"{path.stem}-teeth.png")
    picture = cv2.cvtColor(cv2.imread(str(path)), cv2.COLOR_BGR2RGB)
    teeth = cv2.imread(str(sheet), cv2.IMREAD_UNCHANGED)
    if picture is None or teeth.shape[:2] != picture.shape[:2]:
        raise ValueError(f"{path.name} and its answer sheet don't fit together")
    return picture, teeth


def frame(teeth: np.ndarray, room: float = 1.3) -> np.ndarray:
    """The view around all teeth: a matrix from the photo to the network's picture."""
    down, across = np.nonzero(teeth)
    if not len(down):
        down, across = np.array([0, teeth.shape[0]]), np.array([0, teeth.shape[1]])
    left, right, top, bottom = across.min(), across.max() + 1, down.min(), down.max() + 1
    zoom = max((right - left) / WIDE, (bottom - top) / HIGH) * room
    middle = (left + right) / 2, (top + bottom) / 2
    return np.array([[1 / zoom, 0, WIDE / 2 - middle[0] / zoom], [0, 1 / zoom, HIGH / 2 - middle[1] / zoom]])


def show(picture: np.ndarray, teeth: np.ndarray, matrix: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    size = (WIDE, HIGH)
    shrinks = np.linalg.norm(matrix[0, :2]) < 0.7
    if shrinks:  # or thin gaps between teeth flicker
        k = 1 / np.linalg.norm(matrix[0, :2]) / 2.5
        picture = cv2.GaussianBlur(picture, (0, 0), k)
    seen = cv2.warpAffine(picture, matrix, size, flags=cv2.INTER_LINEAR, borderValue=NOTHING)
    return seen, cv2.warpAffine(teeth, matrix, size, flags=cv2.INTER_NEAREST, borderValue=0)


def somehow(rng: np.random.Generator, teeth: np.ndarray) -> np.ndarray:
    """A view like the ones the app looks at: near the mouth, sometimes the whole photo, often mirrored."""
    room = float(rng.uniform(1.05, 1.9)) if rng.random() < 0.8 else float(rng.uniform(1.9, 4))
    base = np.vstack([frame(teeth, room), [0, 0, 1]])
    a = np.deg2rad(rng.normal(0, 9))
    mirror = -1 if rng.random() < 0.5 else 1
    turn = np.array([[np.cos(a) * mirror, -np.sin(a), 0], [np.sin(a) * mirror, np.cos(a), 0], [0, 0, 1]])
    squeeze = np.diag([rng.uniform(0.9, 1.1), 1, 1])
    there = np.array([[1, 0, -WIDE / 2], [0, 1, -HIGH / 2], [0, 0, 1]])
    back = np.array(
        [[1, 0, WIDE / 2 + rng.normal(0, 0.08) * WIDE], [0, 1, HIGH / 2 + rng.normal(0, 0.09) * HIGH], [0, 0, 1]]
    )
    return (back @ turn @ squeeze @ there @ base)[:2]


def spoil(rng: np.random.Generator, seen: np.ndarray) -> np.ndarray:
    """What lamps, phones and chats do to a photo."""
    x = seen.astype(np.float32) / 255
    x = x ** float(np.exp(rng.normal(0, 0.3)))  # brighter or darker
    x *= np.exp(rng.normal(0, [0.13, 0.05, 0.16])).astype(np.float32)  # a warm or a cold lamp, badly balanced
    x = (x - x.mean()) * float(np.exp(rng.normal(0, 0.2))) + x.mean() * float(np.exp(rng.normal(0, 0.18)))
    grey = x.mean(2, keepdims=True)
    x = grey + (x - grey) * float(np.exp(rng.normal(0, 0.25)))
    if rng.random() < 0.3:  # light from one side
        slope = np.linspace(-1, 1, WIDE)[None, :] * rng.normal(0, 0.3) + np.linspace(-1, 1, HIGH)[:, None] * rng.normal(
            0, 0.3
        )
        x *= np.exp(slope)[..., None].astype(np.float32)
    if rng.random() < 0.35:
        x = cv2.GaussianBlur(x, (0, 0), float(rng.uniform(0.4, 2.0)))
    elif rng.random() < 0.2:  # the hand moved
        n = int(rng.integers(3, 9))
        line = np.zeros((n, n), np.float32)
        a = rng.uniform(0, np.pi)
        middle = (n - 1) / 2
        reach = np.array([np.cos(a), np.sin(a)]) * middle
        cv2.line(
            line,
            tuple(np.round(middle - reach).astype(int).tolist()),
            tuple(np.round(middle + reach).astype(int).tolist()),
            1,
        )
        x = cv2.filter2D(x, -1, line / line.sum())
    x += rng.normal(0, rng.uniform(0, 0.045), x.shape).astype(np.float32)
    x = (np.clip(x, 0, 1) * 255).astype(np.uint8)
    if rng.random() < 0.3:  # it was small once
        k = float(rng.uniform(0.35, 0.8))
        x = cv2.resize(
            cv2.resize(x, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), (WIDE, HIGH), interpolation=cv2.INTER_LINEAR
        )
    if rng.random() < 0.7:
        _, data = cv2.imencode(".jpg", x, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(30, 95))])
        x = cv2.imdecode(data, cv2.IMREAD_COLOR)
    return x


def answers(teeth: np.ndarray) -> dict[str, np.ndarray]:
    """What the network should say about a view, on its own grid."""
    grid = teeth[CELL // 2 :: CELL, CELL // 2 :: CELL]
    high, wide = grid.shape
    row = np.zeros((high, wide), np.int64)  # 0 nothing, 1 an upper tooth, 2 a lower one
    row[(grid >= 11) & (grid < 30)] = 1
    row[grid >= 30] = 2
    middle, heat = np.zeros((2, high, wide), np.float32), np.zeros((high, wide), np.float32)
    ys, xs = np.mgrid[:high, :wide].astype(np.float32)
    for tooth in np.unique(grid[grid > 0]):
        here = grid == tooth
        if here.sum() < SMALLEST:
            continue
        x, y = xs[here].mean(), ys[here].mean()
        middle[0][here], middle[1][here] = x - xs[here], y - ys[here]
        size = max(1.5, 0.16 * np.sqrt(here.sum()))
        # Exactly 1 in one cell, so that every tooth has a middle to learn.
        heat = np.maximum(heat, np.exp(-((xs - round(x)) ** 2 + (ys - round(y)) ** 2) / (2 * size**2)))
    # Where two teeth meet, a wrong pixel glues them together. Those count more.
    edge = np.zeros((high, wide), bool)
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        moved = np.roll(grid, (dy, dx), (0, 1))
        edge |= (moved != grid) & ((moved > 0) | (grid > 0))
    return {"row": row, "heat": heat, "middle": middle, "care": 1 + 3 * edge.astype(np.float32)}


def pictures(folders: Sequence[Path]) -> list[Path]:
    found = [p for folder in folders for p in sorted(folder.rglob("*.jpg")) if p.with_suffix(".png").exists()]
    if not found:
        raise SystemExit("There are no pictures here. Make some first, see README.md")
    return found
