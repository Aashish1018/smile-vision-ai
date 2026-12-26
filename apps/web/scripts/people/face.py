"""The face: USC ICT's face model, https://github.com/ICT-VGL/ICT-FaceKit.

MIT licence, Copyright (c) 2020 USC Institute for Creative Technologies. Its shapes are averages and variations worked
out from many scans, so a mix of them is nobody in particular. We download what we need and leave out its own teeth and
gums, because ours go in.
"""

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.request import urlopen

import numpy as np

WORK = Path(os.environ.get("WORK") or Path(__file__).parent / ".work")
MODEL = "https://raw.githubusercontent.com/ICT-VGL/ICT-FaceKit/da5f95a607f5e6b37755b38d3385d7f2853732e5/FaceXModel"

# First and last vertex of each part, and the 68 points that face trackers are usually checked against (Multi-PIE).
# Both are from the model's README.
PARTS = {
    "face": (0, 9408), "head": (9409, 11247), "socket": (11248, 13293), "lids": (13294, 14061), "tongue": (14062, 17038),
    "eye_l": (21451, 23020), "eye_r": (23021, 24590), "lash_l": (25351, 26034), "lash_r": (26035, 26718),
}  # fmt: skip
LANDMARKS = [
    1225, 1888, 1052, 367, 1719, 1722, 2199, 1447, 966, 3661, 4390, 3927, 3924, 2608, 3272, 4088, 3443,
    268, 493, 1914, 2044, 1401, 3615, 4240, 4114, 2734, 2509, 978, 4527, 4942, 4857, 1140, 2075, 1147, 4269, 3360,
    1507, 1542, 1537, 1528, 1518, 1511, 3742, 3751, 3756, 3721, 3725, 3732,
    5708, 5695, 2081, 0, 4275, 6200, 6213, 6346, 6461, 5518, 5957, 5841, 5702, 5711, 5533, 6216, 6207, 6470, 5517, 5966,
]  # fmt: skip


@dataclass
class Part:
    """Polygons of one part, as corners into the face's points, each corner with its place on the texture."""

    points: np.ndarray
    sizes: np.ndarray
    uv: np.ndarray


def _file(name: str) -> Path:
    path = WORK / "ict" / f"{name}.obj"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urlopen(f"{MODEL}/{name}.obj") as reply:
            path.write_bytes(reply.read())
    return path


def _points(name: str) -> np.ndarray:
    """Vertices of one shape, in centimetres. Kept as .npy, because reading the text is slow."""
    kept = WORK / "ict" / f"{name}.npy"
    if not kept.exists():
        rows = [line[2:] for line in _file(name).read_text().splitlines() if line.startswith("v ")]
        np.save(kept, np.array(" ".join(rows).split(), np.float32).reshape(-1, 3))
    return np.load(kept)


def shape(weights: dict[str, float]) -> np.ndarray:
    """The neutral face with some of every named shape added, for example {"mouthSmile": 0.8, "identity003": -0.5}."""
    neutral = _points("generic_neutral_mesh")
    points = neutral.copy()
    for name, weight in weights.items():
        both = name[-1].isdigit() or name.endswith(("_L", "_R")) or name == "jawOpen"
        for file in [name] if both else [f"{name}_L", f"{name}_R"]:
            points += weight * (_points(file) - neutral)
    return points


def parts() -> dict[str, Part]:
    uv: list[list[str]] = []
    polygons: dict[str, list[list[tuple[int, int]]]] = {name: [] for name in PARTS}
    for line in _file("generic_neutral_mesh").read_text().splitlines():
        if line.startswith("vt "):
            uv.append(line.split()[1:3])
        elif line.startswith("f "):
            corners = [tuple(int(n) - 1 for n in c.split("/")[:2]) for c in line.split()[1:]]
            for name, (first, last) in PARTS.items():
                if first <= corners[0][0] <= last:
                    polygons[name].append(corners)
    texture = np.array(uv, np.float32)
    out = {}
    for name, faces in polygons.items():
        flat = np.array([corner for face in faces for corner in face], np.int32)
        out[name] = Part(flat[:, 0], np.array([len(f) for f in faces], np.int32), texture[flat[:, 1]])
    return out
