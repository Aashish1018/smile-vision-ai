"""From the network's answer to teeth, and how good they are. `apps/web/src/teeth` does the same sums in the browser."""

import numpy as np

SEEN = 0.5  # a cell is tooth from here on
PEAK = 0.25  # and a middle from here
APART = 3  # cells between two middles, at least
SMALLEST = 16  # cells. Less is a sliver behind a lip or a neighbour, and nobody has to find that


def split(answer: np.ndarray) -> tuple[np.ndarray, list[dict]]:
    """`answer` is [6, rows, columns]: nothing, upper, lower (before softmax), middle (before sigmoid), the way there.

    Returns a number for every cell (0 is no tooth) and what's known about each tooth."""
    rows = np.exp(answer[:3] - answer[:3].max(0))
    rows /= rows.sum(0)
    tooth = 1 - rows[0]
    heat = 1 / (1 + np.exp(-answer[3]))
    high, wide = heat.shape
    around = np.pad(heat, APART, constant_values=0)
    best = np.max([around[APART + dy : APART + dy + high, APART + dx : APART + dx + wide]
                   for dy in range(-APART, APART + 1) for dx in range(-APART, APART + 1)], axis=0)  # fmt: skip
    ys, xs = np.nonzero((heat >= PEAK) & (heat == best) & (tooth > SEEN))
    cells = np.zeros((high, wide), np.int32)
    if not len(ys):
        return cells, []
    cy, cx = np.nonzero(tooth > SEEN)
    to = np.stack([cx + answer[4][cy, cx], cy + answer[5][cy, cx]], 1)
    far = ((to[:, None] - np.stack([xs, ys], 1)[None]) ** 2).sum(2)
    cells[cy, cx] = far.argmin(1) + 1
    found = []
    for n in range(1, len(ys) + 1):
        here = cells == n
        if here.sum() < SMALLEST:
            cells[here] = 0
            continue
        upper = rows[1][here].mean() > rows[2][here].mean()
        found.append(
            {"number": n, "upper": bool(upper), "sure": float(tooth[here].mean() * heat[ys[n - 1], xs[n - 1]] ** 0.5)}
        )
    return cells, found


def matched(found: np.ndarray, true: np.ndarray, least: int = SMALLEST, overlap: float = 0.5) -> dict[str, float]:
    """Compares two sheets of numbered teeth. A tooth is found if the outlines share over half of what either covers."""
    a = [found == n for n in np.unique(found[found > 0])]
    b = [true == n for n in np.unique(true[true > 0])]
    b = [t for t in b if t.sum() >= least]
    both = np.array([[(x & y).sum() / (x | y).sum() for y in b] for x in a]).reshape(len(a), len(b))
    hits = both > overlap  # above a half, no outline can fit two
    return {"right": int(hits.sum()), "found": len(a), "there": len(b), "shared": float(both[hits].sum())}


def summed(all_: list[dict[str, float]]) -> dict[str, float]:
    right, found, there = (sum(m[k] for m in all_) for k in ("right", "found", "there"))
    return {
        "f1": 2 * right / max(found + there, 1),
        "precision": right / max(found, 1),
        "recall": right / max(there, 1),
        "overlap": sum(m["shared"] for m in all_) / max(right, 1),
        "teeth": there,
    }
