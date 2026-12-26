"""Puts a finished run where people can see it: its numbers in MLflow, the network and an honest card on Hugging Face.

    python -m teeth.publish runs/run

Needs MLFLOW_TRACKING_URI and HF_TOKEN with HF_USERNAME. Whichever is missing is left out.
"""

import json
import os
import sys
from pathlib import Path

CARD = """---
license: mit
library_name: onnx
pipeline_tag: image-segmentation
tags: [teeth, segmentation, synthetic-data, onnx, browser]
---
# SmileOS tooth finder

Finds every tooth in a photo of a smile, in the browser: where it is, where its middle is, and whether it's an upper
or a lower one. A small U-Net on MobileNetV3, {size:.1f} MB.

**It isn't a medical device.** It finds teeth and says nothing about their health.

## What it learned from
{learned} pictures of people who don't exist, made with Blender. No photo of a real mouth was used. The backbone starts
from ImageNet weights (timm, Apache-2.0), and those did see real photos, of everyday things.

## How good it is
| Pictures | Teeth found (F1, outlines that share over half) |
|---|---|
| Made-up people that it wasn't trained on ({measured}) | {f1:.3f} |
| The exam: made-up people that were never used for any decision | {exam:.3f} |

## What it doesn't know
- **Real photos.** Every number above is about made-up people. Real mouths may be harder.
- Braces, crowns of metal, dentures, children's teeth and photos with cheek holders: there are none in its pictures.

Code, pictures and tests: https://github.com/Aashish1018/smile-vision-ai (services/teeth)
"""


def main() -> None:
    run = Path(sys.argv[1])
    settings = json.loads((run / "settings.json").read_text())
    rounds = [json.loads(line) for line in (run / "rounds.jsonl").read_text().splitlines()]
    exam = json.loads((run / "exam.json").read_text())
    best = max(rounds, key=lambda r: r["f1"])

    if os.environ.get("MLFLOW_TRACKING_URI"):
        import mlflow

        mlflow.set_experiment("tooth finder")
        with mlflow.start_run(run_name=f"{settings['backbone']}, {settings['learned_from']} pictures"):
            mlflow.log_params(settings)
            for line in rounds:
                mlflow.log_metrics({k: v for k, v in line.items() if k != "round"}, step=line["round"])
            mlflow.log_metrics({f"exam/{k}": v for k, v in exam["all"].items()})
            for name in ("looks.jpg", "exam.json", "teeth.onnx"):
                mlflow.log_artifact(str(run / name))
        print("In MLflow")

    if os.environ.get("HF_TOKEN") and os.environ.get("HF_USERNAME"):
        from huggingface_hub import HfApi

        size = (run / "teeth.onnx").stat().st_size / 1e6
        card = CARD.format(
            size=size,
            learned=settings["learned_from"],
            measured=settings["measured_on"],
            f1=best["f1"],
            exam=exam["all"]["f1"],
        )
        (run / "README.md").write_text(card)
        hub, name = HfApi(), f"{os.environ['HF_USERNAME']}/smileos-tooth-finder"
        hub.create_repo(name, exist_ok=True)
        wanted = ["README.md", "teeth.onnx", "best.pt", "settings.json", "rounds.jsonl", "exam.json", "looks.jpg"]
        hub.upload_folder(repo_id=name, folder_path=str(run), allow_patterns=wanted)
        print(f"https://huggingface.co/{name}")


if __name__ == "__main__":
    main()
