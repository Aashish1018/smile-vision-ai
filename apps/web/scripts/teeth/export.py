"""Makes src/teeth/finder/see.onnx and tell.onnx: SlimSAM-77 for a wide, low picture of a mouth.

    python export.py <height> <width> <folder>      # 512 768 ../../src/teeth/finder; needs torch, transformers, onnx, onnxruntime

The network does exactly what it did before. It only never sees the empty margin that a square picture would have.
"""

import sys

import numpy as np
import onnxruntime
import torch
from torch import nn
from transformers import SamModel

SOURCE, REVISION = "Zigeng/SlimSAM-uniform-77", "79c09c1ce6b4ae51f00634ed171d9b8e888f6911"
HIGH, WIDE, FOLDER = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
h, w = HIGH // 16, WIDE // 16

sam = SamModel.from_pretrained(SOURCE, revision=REVISION, attn_implementation="eager").eval()
vision = sam.vision_encoder
vision.patch_embed.image_size = (HIGH, WIDE)
vision.pos_embed = nn.Parameter(vision.pos_embed[:, :h, :w].clone())
for layer in vision.layers:
    if layer.window_size == 0:  # looks at the whole picture, so only the distances that still occur are kept
        attn = layer.attn
        attn.rel_pos_h = nn.Parameter(attn.rel_pos_h[64 - h : 63 + h].clone())
        attn.rel_pos_w = nn.Parameter(attn.rel_pos_w[64 - w : 63 + w].clone())
places = sam.get_image_wide_positional_embeddings()[:, :, :h, :w].detach()


class See(nn.Module):
    """A picture, 0 to 255, to what the network makes of it."""

    def __init__(self):
        super().__init__()
        self.vision = vision
        self.register_buffer("mean", torch.tensor([123.675, 116.28, 103.53]).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([58.395, 57.12, 57.375]).view(1, 3, 1, 1))

    def forward(self, picture):
        return self.vision((picture - self.mean) / self.std)[0]


class Tell(nn.Module):
    """What lies at each of some points: three guesses at its shape, and how good each one is."""

    def __init__(self):
        super().__init__()
        self.prompt, self.decoder = sam.prompt_encoder, sam.mask_decoder
        self.register_buffer("places", places)

    def forward(self, seen, points):
        labels = torch.ones((1, points.shape[1], 1), dtype=torch.int64)
        sparse, _ = self.prompt(input_points=points, input_labels=labels, input_boxes=None, input_masks=None)
        dense = self.prompt.no_mask_embed.weight.reshape(1, -1, 1, 1).expand(1, -1, h, w)
        masks, scores = self.decoder(
            image_embeddings=seen,
            image_positional_embeddings=self.places,
            sparse_prompt_embeddings=sparse,
            dense_prompt_embeddings=dense,
            multimask_output=True,
        )[:2]
        return masks[0], scores[0]


see, tell = See().eval(), Tell().eval()
options = {"opset_version": 18, "dynamo": True, "external_data": False}
with torch.no_grad():
    picture, points = torch.rand(1, 3, HIGH, WIDE) * 255, torch.tensor([[[[100.0, 100.0]], [[300.0, 200.0]]]])
    seen = see(picture)
    masks, scores = tell(seen, points)
    torch.onnx.export(see, (picture,), f"{FOLDER}/see.onnx", input_names=["picture"], output_names=["seen"], **options)
    torch.onnx.export(
        tell,
        (seen, points),
        f"{FOLDER}/tell.onnx",
        input_names=["seen", "points"],
        output_names=["masks", "scores"],
        dynamic_shapes={"seen": None, "points": {1: torch.export.Dim("n", min=1, max=256)}},
        **options,
    )

# The same answers as before?
again = onnxruntime.InferenceSession(f"{FOLDER}/see.onnx").run(None, {"picture": picture.numpy()})[0]
told = onnxruntime.InferenceSession(f"{FOLDER}/tell.onnx").run(None, {"seen": again, "points": points.numpy()})
print("differs by at most", np.abs(again - seen.numpy()).max(), np.abs(told[0] - masks.numpy()).max(), np.abs(told[1] - scores.numpy()).max())
