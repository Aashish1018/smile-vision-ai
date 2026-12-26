"""The network: a small U-Net on MobileNetV3. One look at a view tells tooth from everything else, upper from lower, and
for every bit of tooth where that tooth's middle is. Bits that point to the same middle are one tooth."""

import timm
import torch
from torch import nn
from torch.nn import functional as F

ANSWERS = 6  # nothing, upper, lower, middle, and how far it is there: aside and down
MEAN, STD = (123.675, 116.28, 103.53), (58.395, 57.12, 57.375)


def step(into: int, out: int) -> nn.Sequential:
    """Looks around within each channel, then mixes the channels. An eighth of the sums of doing both at once."""
    return nn.Sequential(
        nn.Conv2d(into, into, 5, padding=2, groups=into, bias=False), nn.BatchNorm2d(into),
        nn.Conv2d(into, out, 1, bias=False), nn.BatchNorm2d(out), nn.Hardswish(),
    )  # fmt: skip


class ToothFinder(nn.Module):
    def __init__(self, pretrained: bool = False, backbone: str = "mobilenetv3_large_100", widths=(128, 80, 56, 40)):
        super().__init__()
        self.sees = timm.create_model(backbone, pretrained=pretrained, features_only=True, out_indices=(0, 1, 2, 3, 4))
        *finer, last = self.sees.feature_info.channels()
        self.first = step(last, widths[0])
        into = [*widths, widths[-1]]
        self.joins = nn.ModuleList(
            nn.Sequential(
                step(into[i] + finer[-1 - i], into[min(i + 1, 3)]), step(into[min(i + 1, 3)], into[min(i + 1, 3)])
            )
            for i in range(4)
        )
        self.says = nn.Conv2d(widths[-1], ANSWERS, 1)
        nn.init.constant_(self.says.bias, 0)
        self.says.bias.data[3] = -4.0  # a middle is rare
        self.register_buffer("mean", torch.tensor(MEAN).view(1, 3, 1, 1), persistent=False)
        self.register_buffer("std", torch.tensor(STD).view(1, 3, 1, 1), persistent=False)

    def forward(self, picture: torch.Tensor) -> torch.Tensor:
        """A picture, 0 to 255, to 6 numbers for every 2 x 2 pixels."""
        *finer, x = self.sees((picture - self.mean) / self.std)
        x = self.first(x)
        for join, same in zip(self.joins, reversed(finer), strict=True):
            x = join(torch.cat([F.interpolate(x, scale_factor=2.0, mode="nearest"), same], 1))
        return self.says(x)


def loss(said: torch.Tensor, true: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    care, row = true["care"], true["row"]
    tooth = (row > 0).float()
    right = (F.cross_entropy(said[:, :3], row, reduction="none") * care).sum() / care.sum()
    sure = said[:, :3].softmax(1)
    dice = 0.0
    for k in (1, 2):  # a few teeth count as much as a lot of lip
        want = (row == k).float()
        dice = dice + 1 - (2 * (sure[:, k] * want).sum() + 1) / (sure[:, k].sum() + want.sum() + 1)
    p = said[:, 3].sigmoid().clamp(1e-4, 1 - 1e-4)
    heat = true["heat"]
    here = (heat == 1).float()
    middles = here.sum().clamp(min=1)
    middle = -(here * (1 - p) ** 2 * p.log() + (1 - here) * (1 - heat) ** 4 * p**2 * (1 - p).log()).sum() / middles
    way = (F.smooth_l1_loss(said[:, 4:], true["middle"], reduction="none").sum(1) * tooth * care).sum() / (
        tooth * care
    ).sum().clamp(min=1)
    parts = {"row": right, "dice": dice / 2, "middle": middle, "way": way}
    return {"all": right + dice / 2 + 0.5 * middle + 0.3 * way, **parts}
