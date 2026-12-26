"""Makes up people: faces, skins, mouths, lamps and cameras, each of them by chance but never outside what exists.

A person here is what an entry in `apps/web/scripts/people/people.json` is. The four in there are never made here and
never trained on: they're the exam. A number always gives the same person, so a picture can be made again.
"""

import math

import numpy as np

UPPER = [17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27]
LOWER = [t + 30 if t < 20 else t + 10 for t in UPPER]
FRONT = [t for t in UPPER + LOWER if t % 10 <= 3]
SHAPES = 20  # so many of the face model's 100 variations. Each is a download
SIZE = (640, 480)


def place(tooth: int) -> int:
    """1 for a front tooth to 7 for the last one."""
    return tooth % 10


def straightness(rng: np.random.Generator) -> dict[str, list[float]]:
    """How far every tooth is out of line. Most mouths are a little crooked, some are crowded and some have gaps."""
    kind = rng.choice(["neat", "crooked", "crowded", "gappy"], p=[0.35, 0.3, 0.2, 0.15])
    wild = {"neat": 0.3, "crooked": 1.0, "crowded": 1.4, "gappy": 0.8}[kind]
    room = {"crowded": -rng.uniform(0.5, 1.5), "gappy": rng.uniform(0.3, 1.1)}.get(kind, 0.0)
    moved = {}
    for row in (UPPER, LOWER):
        here = room * rng.uniform(0.6, 1.2)
        for tooth in row:
            n = place(tooth)
            loose = wild * (1.0 if n <= 3 else 0.35)  # back teeth hold each other
            # In a crowded mouth everything has moved up, and eye teeth, which come last, stand out and high.
            aside = here * min(n, 3) / 3 * (1 if n <= 3 else 1 - 0.15 * (n - 3)) + rng.normal(0, 0.12 * loose)
            forward, turn, high = rng.normal(0, 0.45 * loose), rng.normal(0, 8 * loose), rng.normal(0, 0.25 * loose)
            if kind == "crowded" and n == 3:
                forward, high = forward + rng.uniform(0, 1.6), high + rng.uniform(0, 2.4)
            if kind == "crowded" and n == 2:
                forward -= rng.uniform(0, 1.5)
            moved[str(tooth)] = [
                round(float(v), 3) for v in (aside, np.clip(forward, -2, 2), np.clip(turn, -28, 28), high)
            ]
    return moved


def mouth(rng: np.random.Generator) -> dict:
    teeth = {
        "lightness": rng.uniform(60, 85),
        "yellow": rng.uniform(5, 31),
        "coffee": rng.uniform(0, 1) ** 2,
        "plaque": 0.8 * rng.uniform(0, 1) ** 2,
        "chipped": [int(t) for t in FRONT if rng.random() < 0.03],
        "missing": [int(t) for t in UPPER + LOWER if rng.random() < (0.012 if place(t) <= 3 else 0.03)],
        "moved": straightness(rng),
    }
    if rng.random() < 0.15:
        bad = rng.choice([t for t in FRONT if t not in teeth["missing"]], rng.integers(1, 4), replace=False)
        teeth["decay"] = {str(t): [rng.uniform(-0.4, 0.4), rng.uniform(0.15, 0.7), rng.uniform(0.6, 2.0)] for t in bad}
    if rng.random() < 0.25:
        teeth["sore"] = {str(t): rng.uniform(0.3, 1) for t in UPPER + LOWER if rng.random() < 0.4}
    return teeth


def lamp_colour(kelvin: float) -> list[float]:
    """From a candle (2000) to a cloudy sky (8000), brightest channel 1."""
    warm = np.clip((6500 - kelvin) / 4500, -0.4, 1)
    rgb = np.array([1.0, 1 - 0.42 * max(warm, 0) + 0.02 * min(warm, 0), 1 - 0.82 * max(warm, 0)])
    if warm < 0:
        rgb[0] = 1 + 0.6 * warm
    return [float(v) for v in rgb / rgb.max()]


def light(rng: np.random.Generator) -> tuple[list, float]:
    """A window, a ceiling lamp, a phone's flash or a dim room, and how bright the room itself is."""
    lamps, kelvin = [], rng.uniform(2400, 7500)
    around = rng.uniform(-75, 75)
    a = math.radians(around)
    big = rng.uniform(10, 65)
    at = [60 * math.sin(a), rng.uniform(-5, 50), 60 * math.cos(a)]
    lamps.append([at, [big, big * rng.uniform(0.6, 1.6)], rng.uniform(22_000, 60_000), lamp_colour(kelvin)])
    if rng.random() < 0.7:  # what comes back from the other side
        side = [-at[0], rng.uniform(-10, 20), at[2]]
        lamps.append([side, [50, 60], rng.uniform(2_000, 18_000), lamp_colour(kelvin + rng.uniform(-1200, 600))])
    if rng.random() < 0.6:
        lamps.append([[rng.uniform(-10, 10), -34, 34], [40, 30], rng.uniform(1_000, 7_000), lamp_colour(kelvin - 800)])
    if rng.random() < 0.2:  # a flash beside the lens: small, hard and shiny
        lamps.append([[1.2, 1.5, 42], [0.8, 0.8], rng.uniform(5_000, 16_000), lamp_colour(5800)])
    return lamps, rng.uniform(0.12, 0.8)


def person(number: int) -> dict:
    """Everybody has a number of their own, and everything about them follows from it."""
    rng = np.random.default_rng([20261226, number])
    shapes = rng.choice(SHAPES, 6, replace=False)
    open_ = (
        0.0 if rng.random() < 0.35 else float(rng.uniform(0, 0.05) if rng.random() < 0.6 else rng.uniform(0.05, 0.22))
    )
    pigment = rng.uniform(0.3, 2.1)
    lamps, room = light(rng)
    made = {
        "seed": int(number),
        "face": {f"identity{n:03d}": float(np.clip(rng.normal(0, 0.55), -1.1, 1.1)) for n in shapes},
        "expression": {
            "mouthSmile": rng.uniform(0.15, 0.95),
            "mouthUpperUp": rng.uniform(0.25, 1.05),
            "mouthLowerDown": rng.uniform(0.3, 1.4),
            "mouthStretch": rng.uniform(0, 0.5),
            "cheekSquint": rng.uniform(0, 0.5),
            "eyeSquint": rng.uniform(0, 0.3),
            "jawOpen": open_,
        },
        "skin": {
            "pigment": pigment,
            "blood": rng.uniform(0.22, 0.42),
            "lips": rng.uniform(0.18, 0.75),
            "lipPigment": 0.05 + 0.25 * pigment * rng.uniform(0.4, 1.2),
            "beard": 0.0 if rng.random() < 0.6 else rng.uniform(0.2, 1),
            "freckles": rng.uniform(0, 1) ** 3 * 0.6,
        },
        "teeth": mouth(rng),
        "melanin": rng.uniform(0.3, 1),
        "iris": [float(v) for v in rng.uniform(0.02, 0.2, 3)],
        "brows": rng.uniform(0.6, 1.4),
        "wall": [float(v) for v in rng.uniform(0.1, 0.85, 3)],
        "lamps": lamps,
        "room": room,
        "exposure": float(rng.normal(0, 0.45)),
        "turn": [float(np.clip(rng.normal(0, s), -most, most)) for s, most in ((13, 38), (7, 20), (6, 18))],
        "smile": {
            "size": SIZE,
            "across": rng.uniform(5.5, 11),
            "distance": rng.uniform(18, 48),
            "centre": [rng.normal(0, 0.5), -3.55 + rng.normal(0, 0.4) - 6 * open_, 10.0],
        },
    }
    return made
