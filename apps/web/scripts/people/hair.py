"""Single hairs: brows, lashes and beards. Each is a short row of points that Blender draws as a strand."""

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


class Skin:
    """A face to grow hair on: finds the nearest spot on it, and spreads roots over an area."""

    def __init__(self, points: np.ndarray, corners: np.ndarray, sizes: np.ndarray, uv: np.ndarray):
        starts = np.concatenate([[0], np.cumsum(sizes)[:-1]])
        first = starts[:, None] + np.array([[0, 1, 2]])
        second = (starts[:, None] + np.array([[0, 2, 3]]))[sizes == 4]
        tris = np.concatenate([first, second])
        self.points, self.at, self.uv = points, corners[tris], uv[tris] % 1
        self.tree = BVHTree.FromPolygons([Vector(p) for p in points], self.at.tolist())

    def nearest(self, spots: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        hits = [self.tree.find_nearest(Vector(p)) for p in spots]
        return np.array([h[0] for h in hits]), np.array([h[1] for h in hits])

    def spread(self, rng: np.random.Generator, mask: np.ndarray, count: int) -> tuple[np.ndarray, np.ndarray]:
        """Random roots, denser where `mask` (on the texture) is higher. Returns them and which way is out."""
        a, b, c = (self.points[self.at[:, i]] for i in range(3))
        out = np.cross(b - a, c - a)
        size = np.linalg.norm(out, axis=1)
        k = rng.random((3, len(size)))
        pick = rng.choice(len(size), count * 4, p=(size + 1e-9) / (size + 1e-9).sum())
        w = rng.dirichlet([1, 1, 1], len(pick))
        uv = (self.uv[pick] * w[..., None]).sum(1)
        n = mask.shape[0]
        keep = rng.random(len(pick)) < mask[(uv[:, 1] * n).astype(int) % n, (uv[:, 0] * n).astype(int) % n]
        del k
        pick, w = pick[keep][:count], w[keep][:count]
        spots = a[pick] * w[:, :1] + b[pick] * w[:, 1:2] + c[pick] * w[:, 2:]
        return spots, out[pick] / size[pick, None]


def unit(v: np.ndarray) -> np.ndarray:
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def strands(roots: np.ndarray, way: np.ndarray, out: np.ndarray, length: np.ndarray, lift: float, bend: float, steps: int = 6) -> np.ndarray:
    """Hairs that leave the skin along `way`, standing up by `lift`, and lie down again by `bend`."""
    t = np.linspace(0, 1, steps)[None, :, None]
    way = unit(way - out * (way * out).sum(1, keepdims=True))
    rise = lift * t - bend * t**2
    return roots[:, None] + length[:, None, None] * (way[:, None] * t + out[:, None] * rise)


def brows(rng: np.random.Generator, skin: Skin, landmarks: np.ndarray, count: int = 620, thick: float = 1.0) -> np.ndarray:
    """Both brows, from the 2 x 5 landmarks along their upper edge."""
    all_ = []
    for ridge in (landmarks[17:22][::-1], landmarks[22:27]):  # each from the nose outwards
        t = np.clip(rng.beta(1.05, 1.15, count), 0, 1)
        across = np.clip(rng.normal(0.5, 0.24, count), 0, 1)
        k = t * 4
        i = np.minimum(k.astype(int), 3)
        top = ridge[i] + (ridge[i + 1] - ridge[i]) * (k - i)[:, None]
        along = unit(ridge[i + 1] - ridge[i])
        wide = thick * np.interp(t, [0, 0.12, 0.55, 1], [0.62, 0.86, 0.70, 0.12])
        down = np.array([0, -1, 0])
        spots = top + down * (0.30 + across * wide)[:, None]
        roots, out = skin.nearest(spots)
        # Up and out near the nose, along the brow after that, with both edges leaning towards the middle.
        up = np.interp(t, [0, 0.18, 0.5, 1], [1.5, 0.55, 0.15, -0.12]) + (across - 0.45) * 0.9
        way = along + np.array([0, 1, 0]) * up[:, None] + rng.normal(0, 0.10, (count, 3))
        length = np.interp(t, [0, 0.3, 0.8, 1], [0.75, 0.95, 0.75, 0.5]) * rng.uniform(0.7, 1.1, count)
        all_.append(strands(roots, way, out, length, 0.32, 0.38))
    return np.concatenate(all_)


def lashes(rng: np.random.Generator, points: np.ndarray, first: int, density: int = 90) -> np.ndarray:
    """One eye's lashes. The face model has six strips of 19 x 6 points: three on the upper lid, three on the lower."""
    all_ = []
    for strip in range(6):
        block = points[first + strip * 114 : first + (strip + 1) * 114]
        # Rows run across the lash. The lid's edge is the side that is closer to the eye's middle.
        order = np.argsort(block[:, 0], kind="stable").reshape(19, 6)
        grid = np.stack([block[o[np.argsort(block[o][:, 2])]] for o in order])
        upper = strip < 3
        n = density if upper else density // 2
        k = np.sort(rng.random(n)) * 17.99
        i = k.astype(int)
        hair = grid[i] + (grid[i + 1] - grid[i]) * (k - i)[:, None, None]
        stop = rng.uniform(0.7, 1.0, n) * (1.0 if upper else 0.75)
        t = np.linspace(0, 1, 6)[None] * stop[:, None] * 5
        j = np.minimum(t.astype(int), 4)
        rows = np.arange(n)[:, None]
        hair = hair[rows, j] + (hair[rows, j + 1] - hair[rows, j]) * (t - j)[..., None]
        all_.append(hair + rng.normal(0, 0.012, (n, 1, 3)) * np.linspace(0, 1, 6)[None, :, None])
    return np.concatenate(all_)


def beard(rng: np.random.Generator, skin: Skin, mask: np.ndarray, amount: float) -> np.ndarray:
    """Stubble: up to two millimetres of hair, pointing down."""
    roots, out = skin.spread(rng, mask, int(15000 * amount**0.5))
    way = np.array([0, -1.0, 0]) + rng.normal(0, 0.28, roots.shape)
    return strands(roots, way, out, rng.uniform(0.02, 0.06 + 0.15 * amount, len(roots)), 0.8, 0.25, steps=4)
