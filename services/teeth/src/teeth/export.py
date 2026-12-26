"""Packs a trained network for the browser: ONNX, with one byte a number instead of four.

python -m teeth.export runs/first/best.pt teeth.onnx
"""

import argparse
from pathlib import Path

import numpy as np
import onnx
import onnxruntime
import torch
from onnx import TensorProto, helper, numpy_helper

from teeth.net import ToothFinder
from teeth.views import HIGH, WIDE


def shrink(model: onnx.ModelProto) -> None:
    """Every large table in one byte a number, each channel on its own scale. The runtime undoes that when it starts."""
    graph, first = model.graph, []
    for table in list(graph.initializer):
        values = numpy_helper.to_array(table)
        if table.data_type != TensorProto.FLOAT or values.size < 1000 or values.ndim < 2:
            continue
        most = np.abs(values).max(tuple(range(1, values.ndim)))
        scale = np.maximum(most, 1e-9) / 127
        small = np.clip(np.round(values / scale.reshape(-1, *[1] * (values.ndim - 1))), -127, 127).astype(np.int8)
        parts = {"b": small, "s": scale.astype(np.float32), "z": np.zeros(len(scale), np.int8)}
        graph.initializer.remove(table)
        graph.initializer.extend(numpy_helper.from_array(part, f"{table.name}_{k}") for k, part in parts.items())
        first.append(helper.make_node("DequantizeLinear", [f"{table.name}_{k}" for k in parts], [table.name], axis=0))
    for node in reversed(first):
        graph.node.insert(0, node)
    for noted in (*graph.node, *graph.value_info, *graph.initializer):
        del noted.metadata_props[:]


def export(net: torch.nn.Module, path: Path) -> float:
    """Returns how far the packed network's answers are from the original's, at most."""
    net = net.eval().cpu()
    picture = torch.rand(1, 3, HIGH, WIDE, generator=torch.Generator().manual_seed(0)) * 255
    names = {"input_names": ["picture"], "output_names": ["said"]}
    torch.onnx.export(net, (picture,), str(path), opset_version=18, dynamo=True, external_data=False, **names)
    model = onnx.load(path)
    shrink(model)
    onnx.checker.check_model(model)
    onnx.save(model, path)
    with torch.no_grad():
        before = net(picture).numpy()
    after = onnxruntime.InferenceSession(str(path)).run(None, {"picture": picture.numpy()})[0]
    return float(np.abs(before - after).max())


def main() -> None:
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("weights", type=Path)
    ask.add_argument("out", type=Path)
    asked = ask.parse_args()
    kept = torch.load(asked.weights, map_location="cpu", weights_only=True)
    net = ToothFinder(backbone=kept["backbone"])
    net.load_state_dict(kept["weights"])
    off = export(net, asked.out)
    print(f"{asked.out}: {asked.out.stat().st_size / 1e6:.2f} MB, answers differ by {off:.3f} at most")


if __name__ == "__main__":
    main()
