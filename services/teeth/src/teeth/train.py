"""Teaches the network on the studio's pictures.

    python -m teeth.train pictures/ --out runs/first

Everything about a run ends up in its folder: `settings.json`, a line of numbers per round in `rounds.jsonl`, the best
weights in
`best.pt`, and `looks.jpg`, where you can see what it finds. `teeth.publish` takes it from there to MLflow and Hugging
Face.
"""

import argparse
import json
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset

from teeth.exam import painted
from teeth.find import matched, split, summed
from teeth.net import ToothFinder, loss
from teeth.views import CELL, answers, frame, pictures, read, show, somehow, spoil


class Views(Dataset):
    """`spoiled` ones are new every time. The others are what we measure on, and never change."""

    def __init__(self, paths: list[Path], spoiled: bool):
        self.paths, self.spoiled = paths, spoiled

    def __len__(self) -> int:
        return len(self.paths)

    def __getitem__(self, i: int) -> dict[str, torch.Tensor]:
        picture, teeth = read(self.paths[i])
        rng = np.random.default_rng(None if self.spoiled else i)
        seen, sheet = show(picture, teeth, somehow(rng, teeth) if self.spoiled else frame(teeth))
        # The ones we measure on are spoiled as well, always the same way: nobody's phone is a studio.
        seen = spoil(rng, seen)
        out = {"picture": torch.from_numpy(seen).permute(2, 0, 1).float()}
        return (
            out
            | {k: torch.from_numpy(v) for k, v in answers(sheet).items()}
            | {"sheet": torch.from_numpy(sheet.astype(np.int32))}
        )


@torch.no_grad()
def measure(net: torch.nn.Module, views: DataLoader, device: str) -> tuple[dict[str, float], list[np.ndarray]]:
    net.eval()
    scores, looks, rows = [], [], [0, 0]
    for batch in views:
        with torch.autocast(device, enabled=device == "cuda"):
            said = net(batch["picture"].to(device))
        for one, picture, sheet in zip(
            said.float().cpu().numpy(), batch["picture"], batch["sheet"].numpy(), strict=True
        ):
            cells, found = split(one)
            true = sheet[CELL // 2 :: CELL, CELL // 2 :: CELL]
            scores.append(matched(cells, true))
            for tooth in found:
                under = true[cells == tooth["number"]]
                if (under > 0).mean() > 0.5:
                    rows[0] += (np.bincount(under[under > 0]).argmax() < 30) == tooth["upper"]
                    rows[1] += 1
            if len(looks) < 24:
                looks.append(painted(picture.permute(1, 2, 0).numpy().astype(np.uint8), cells))
    return summed(scores) | {"right_row": rows[0] / max(rows[1], 1)}, looks


def main() -> None:
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("pictures", type=Path, nargs="+")
    ask.add_argument("--out", type=Path, default=Path("runs/run"))
    ask.add_argument("--rounds", type=int, default=60)
    ask.add_argument("--at-once", type=int, default=32)
    ask.add_argument("--rate", type=float, default=2e-3)
    ask.add_argument("--backbone", default="mobilenetv3_large_100")
    ask.add_argument("--from-scratch", action="store_true", help="don't start from ImageNet")
    ask.add_argument("--workers", type=int, default=4)
    ask.add_argument("--minutes", type=float, default=1e9, help="stop after this, with what there is")
    asked = ask.parse_args()
    asked.out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(0)
    device = "cuda" if torch.cuda.is_available() else "cpu"

    paths = pictures(asked.pictures)
    held = paths[:: max(2, min(10, len(paths) // 4))]  # every tenth person. Nobody is in both
    learn = [p for p in paths if p not in set(held)]
    options = {"num_workers": asked.workers, "pin_memory": device == "cuda", "persistent_workers": asked.workers > 0}
    batches = DataLoader(
        Views(learn, True), asked.at_once, shuffle=True, drop_last=len(learn) > asked.at_once, **options
    )
    checks = DataLoader(Views(held, False), asked.at_once, **options)

    net = ToothFinder(pretrained=not asked.from_scratch, backbone=asked.backbone).to(device)
    slow = torch.optim.swa_utils.AveragedModel(
        net, multi_avg_fn=torch.optim.swa_utils.get_ema_multi_avg_fn(0.998), use_buffers=True
    )
    optimiser = torch.optim.AdamW(net.parameters(), asked.rate, weight_decay=0.02)
    plan = torch.optim.lr_scheduler.OneCycleLR(
        optimiser, asked.rate, total_steps=asked.rounds * len(batches), pct_start=0.15
    )
    scaler = torch.amp.GradScaler(device, enabled=device == "cuda")
    settings = {k: str(v) for k, v in vars(asked).items()} | {
        "learned_from": len(learn), "measured_on": len(held), "device": device,
        "numbers": sum(p.numel() for p in net.parameters()),
    }  # fmt: skip
    (asked.out / "settings.json").write_text(json.dumps(settings, indent=2))
    print(settings, flush=True)

    best, started = -1.0, time.time()
    with (asked.out / "rounds.jsonl").open("w") as log:
        for n in range(1, asked.rounds + 1):
            net.train()
            sums: dict[str, float] = {}
            for batch in batches:
                batch = {k: v.to(device, non_blocking=True) for k, v in batch.items() if k != "sheet"}
                with torch.autocast(device, enabled=device == "cuda"):
                    said = net(batch["picture"])
                parts = loss(said.float(), batch)
                optimiser.zero_grad(set_to_none=True)
                scaler.scale(parts["all"]).backward()
                scaler.unscale_(optimiser)
                torch.nn.utils.clip_grad_norm_(net.parameters(), 5.0)
                scaler.step(optimiser)
                scaler.update()
                slow.update_parameters(net)
                plan.step()
                for k, v in parts.items():
                    sums[k] = sums.get(k, 0) + float(v) / len(batches)
            late = time.time() - started > asked.minutes * 60
            if n % 5 and n != asked.rounds and not late:
                continue
            scores, looks = measure(slow.module, checks, device)
            line = (
                {"round": n, "minutes": round((time.time() - started) / 60, 1)}
                | {f"loss_{k}": v for k, v in sums.items()}
                | scores
            )
            print(line, flush=True)
            log.write(json.dumps(line) + "\n")
            log.flush()
            if scores["f1"] > best:
                best = scores["f1"]
                torch.save(
                    {"weights": slow.module.state_dict(), "backbone": asked.backbone, "scores": scores},
                    asked.out / "best.pt",
                )
                rows = [np.hstack(looks[i : i + 4]) for i in range(0, len(looks) - len(looks) % 4, 4)]
                if rows:
                    cv2.imwrite(str(asked.out / "looks.jpg"), cv2.cvtColor(np.vstack(rows), cv2.COLOR_RGB2BGR))
            if late:
                break
    print(f"Best: {best:.3f}", flush=True)


if __name__ == "__main__":
    main()
