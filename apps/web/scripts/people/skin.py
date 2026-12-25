"""Paints a face's skin on its texture.

Every spot gets an amount of pigment and an amount of blood, and the colour follows from what those two swallow. That way
one recipe gives believable cheeks, lips and shadows under the eyes for any skin tone.

Pictures are arrays of [row, column] with row 0 at the bottom, like Blender's.
"""

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

SIZE = 2048


def colour(pigment: np.ndarray, blood: np.ndarray) -> np.ndarray:
    """Linear RGB of the light that skin gives back."""
    taken = pigment[..., None] * np.array([0.66, 1.05, 1.62]) + blood[..., None] * np.array([0.17, 0.95, 0.46])
    return (np.array([0.97, 0.89, 0.82]) * np.exp(-taken)).astype(np.float32)


def spot(u: float, v: float, wide: float, tall: float, twice: bool = False) -> np.ndarray:
    """A soft spot, `twice` for one on each side of the face."""
    line = np.arange(SIZE, dtype=np.float32) / SIZE
    across = sum(np.exp(-(((line - x) / wide) ** 2)) for x in ([u, 1 - u] if twice else [u]))
    return np.exp(-(((line - v) / tall) ** 2))[:, None] * across[None]


def smooth(points: np.ndarray, steps: int = 16) -> np.ndarray:
    """A closed smooth curve through some points."""
    p0, p1, p2, p3 = (np.roll(points, n, axis=0)[:, None] for n in (1, 0, -1, -2))
    t = np.linspace(0, 1, steps, endpoint=False)[None, :, None]
    curve = 2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t**2 + (3 * p1 - p0 - 3 * p2 + p3) * t**3
    return (curve / 2).reshape(-1, 2)


def area(points: np.ndarray, blur: float) -> np.ndarray:
    """1 inside a closed shape, 0 outside, with an edge `blur` pixels soft."""
    sheet = Image.new("L", (SIZE, SIZE))
    ImageDraw.Draw(sheet).polygon([tuple(p) for p in points * SIZE], fill=255)
    return soften(np.asarray(sheet, np.float32) / 255, blur)


def soften(image: np.ndarray, blur: float) -> np.ndarray:
    """Blurs by some pixels. A wide blur works on a small copy, where it costs next to nothing."""
    step = max(1, int(blur / 4))
    if step == 1:
        return gaussian_filter(image, blur)
    small = Image.fromarray(image).resize((SIZE // step, SIZE // step), Image.Resampling.BOX)
    small = Image.fromarray(gaussian_filter(np.asarray(small), blur / step))
    return np.asarray(small.resize((SIZE, SIZE), Image.Resampling.BICUBIC))


def cloud(rng: np.random.Generator, grain: float) -> np.ndarray:
    """Smooth random variation of about -1 to 1, with blobs `grain` pixels wide."""
    step = max(2, int(grain / 2))
    small = gaussian_filter(rng.standard_normal((SIZE // step + 2, SIZE // step + 2), np.float32), grain / step)
    image = Image.fromarray((small / small.std()).astype(np.float32)).resize((SIZE, SIZE), Image.Resampling.BICUBIC)
    return np.clip(np.asarray(image) / 2, -1, 1)


def beard_area() -> np.ndarray:
    left = [(0.155, 0.70), (0.165, 0.55), (0.19, 0.42), (0.25, 0.29), (0.36, 0.215), (0.51, 0.20)]
    top = [(0.51, 0.532), (0.45, 0.533), (0.405, 0.515), (0.375, 0.462), (0.345, 0.43), (0.29, 0.455), (0.235, 0.55), (0.205, 0.70)]
    half = np.array(left + top)
    other = np.stack([1 - half[:, 0], half[:, 1]], 1)
    soul = 1 - 0.8 * spot(0.5, 0.345, 0.035, 0.012)
    return np.maximum(area(half, 22), area(other, 22)) * soul


def paint(skin: dict, landmarks: np.ndarray, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """The colour of a face (linear RGB) and what each spot is: lips, shiny, beard. `landmarks` are on the texture."""
    rng = np.random.default_rng(seed)
    lips = area(smooth(landmarks[48:60]), 5.5)
    near_lips = soften(lips, 60) * (1 - lips)
    beard = beard_area() * (1 - lips)
    base = skin["pigment"]

    pigment = base * (1 + 0.07 * cloud(rng, 90) + 0.05 * cloud(rng, 18) + 0.03 * cloud(rng, 5))
    pigment += base * 0.30 * spot(0.365, 0.700, 0.055, 0.022, True)  # under the eyes
    pigment += base * 0.12 * spot(0.365, 0.745, 0.06, 0.03, True)  # eyelids
    pigment += base * 0.45 * near_lips + base * 0.10 * spot(0.5, 0.30, 0.06, 0.05)
    # Lips have their own pigment, most of it around the outside.
    rim = lips * (1 - soften(lips, 26)) * 2
    pigment += lips * skin["lipPigment"] * (1 + 0.5 * cloud(rng, 14)) + rim * skin["lipPigment"]
    pigment += beard * skin["beard"] * 0.16 * (1 + 0.4 * cloud(rng, 6))

    blood = skin["blood"] * (1 + 0.16 * cloud(rng, 60) + 0.14 * cloud(rng, 9))
    blood += 0.17 * spot(0.27, 0.58, 0.085, 0.075, True) + 0.20 * spot(0.5, 0.602, 0.032, 0.03)
    blood += 0.16 * spot(0.435, 0.565, 0.02, 0.026, True) + 0.06 * spot(0.5, 0.31, 0.05, 0.03)
    blood += lips * skin["lips"] * (1 + 0.10 * cloud(rng, 10))
    # Lips are deepest where they meet.
    blood += lips * 0.22 * spot(0.5, 0.43, 1.0, 0.022)

    # Freckles and a few moles.
    marks = np.zeros((SIZE, SIZE), np.float32)
    where = spot(0.31, 0.60, 0.10, 0.06, True) + 0.7 * spot(0.5, 0.62, 0.05, 0.05) + 0.06
    for _ in range(int(2600 * skin["freckles"])):
        u, v = rng.random(2)
        if rng.random() < where[int(v * SIZE), int(u * SIZE)]:
            marks[int(v * SIZE), int(u * SIZE)] += rng.uniform(4, 14)
    pigment += gaussian_filter(marks, 2.0) * (1 - lips) if marks.any() else 0
    for u, v in [(0.30, 0.47), (0.71, 0.545), (0.60, 0.335)][: rng.integers(1, 4)]:
        pigment += 1.1 * spot(u, v, 0.0021, 0.0021)

    shiny = 0.6 * spot(0.5, 0.605, 0.03, 0.05) + 0.4 * spot(0.5, 0.80, 0.16, 0.08) + 0.25 * spot(0.29, 0.62, 0.05, 0.05, True)
    kinds = np.stack([lips, np.clip(shiny, 0, 1), beard], -1).astype(np.float32)
    return colour(pigment.astype(np.float32), blood.astype(np.float32)), kinds
