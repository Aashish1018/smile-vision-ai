"""Asks a finished network about pictures that it has never seen, and that it wasn't tuned on either.

    python -m teeth.exam teeth.onnx ../api/tests/mouths --out exam.json

By default those are the made-up people that we kept back. Any folder works in which `name.webp` (or `.jpg`) has its
answer sheet
`name-teeth.png` beside it. The pictures come as the app would show them: around the teeth, and nothing brightened.
"""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from teeth.find import matched, split, summed
from teeth.views import CELL, frame, read, show


def painted(picture: np.ndarray, cells: np.ndarray) -> np.ndarray:
    """The picture with every found tooth in a colour of its own."""
    big = cv2.resize(cells.astype(np.uint8), picture.shape[1::-1], interpolation=cv2.INTER_NEAREST)
    hues = np.zeros((256, 1, 3), np.uint8)
    hues[1:, 0] = [[(n * 47) % 180, 220, 255] for n in range(1, 256)]
    colours = cv2.cvtColor(hues, cv2.COLOR_HSV2RGB)[:, 0]
    out = picture.copy()
    out[big > 0] = (0.5 * picture[big > 0] + 0.5 * colours[big[big > 0]]).astype(np.uint8)
    return out


def look(network, picture: np.ndarray) -> np.ndarray:
    return network.run(None, {"picture": picture.transpose(2, 0, 1)[None].astype(np.float32)})[0][0]


def main() -> None:
    import onnxruntime

    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("network", type=Path)
    ask.add_argument("pictures", type=Path)
    ask.add_argument("--out", type=Path)
    asked = ask.parse_args()
    network = onnxruntime.InferenceSession(str(asked.network))
    paths = [p for p in sorted(asked.pictures.iterdir()) if p.suffix in (".webp", ".jpg") and "-teeth" not in p.stem]
    each = {}
    for path in paths:
        picture, teeth = read(path)
        seen, sheet = show(picture, teeth, frame(teeth))
        cells, _ = split(look(network, seen))
        each[path.stem] = matched(cells, sheet[CELL // 2 :: CELL, CELL // 2 :: CELL])
        if asked.out:
            cv2.imwrite(
                str(asked.out.with_name(f"{path.stem}-found.jpg")),
                cv2.cvtColor(painted(seen, cells), cv2.COLOR_RGB2BGR),
            )
    report = {"all": summed(list(each.values())), "each": each}
    print(json.dumps(report, indent=2))
    if asked.out:
        asked.out.write_text(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
