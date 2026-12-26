"""Starts the heavy work on Kaggle's free graphics cards, and brings back what came out.

    python -m teeth.kaggle pictures --commit <sha>      # a few hours, two cards
    python -m teeth.kaggle train --commit <sha>         # about an hour, from those pictures
    python -m teeth.kaggle fetch train --out runs/

.github/workflows/teeth.yml calls this. Kaggle gets public code and nothing else: no key of ours goes there.
Needs KAGGLE_USERNAME and KAGGLE_API_TOKEN.
"""

import argparse
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

REPO = "https://github.com/Aashish1018/smile-vision-ai"
START = f"""\
import os, subprocess, sys
def run(line, **more): print("$", line, flush=True); return subprocess.run(line, shell=True, check=True, **more)
run("git clone -q --filter=blob:none {REPO} /tmp/repo && cd /tmp/repo && git checkout -q COMMIT")
os.chdir("/tmp/repo/services/teeth")
os.environ["PYTHONPATH"] = "src"
"""

PICTURES = (
    START
    + """
run("apt-get install -y -qq libxkbcommon0 libsm6 libxi6 libxrender1 libxxf86vm1 libxfixes3 libgl1 libegl1 > /dev/null")
run("pip install -q uv && curl -fsS https://nodejs.org/dist/v22.19.0/node-v22.19.0-linux-x64.tar.xz | tar xJ -C /tmp")
os.environ["PATH"] = "/tmp/node-v22.19.0-linux-x64/bin:" + os.environ["PATH"]
cards = int(subprocess.run("nvidia-smi -L | wc -l", shell=True, capture_output=True, text=True).stdout or 0)
workers = max(cards, 1) * 2  # half of the time goes into building a face, on the processor
people, first = PEOPLE, FIRST
studio = "uv run --no-project --python 3.13 --with bpy==5.3.1 --with pillow --with scipy python -m teeth.studio"
os.environ["WORK"] = "/tmp/studio0"
run(f"{studio} {first} {first + 1} /tmp/pictures")  # fetches Blender and the face model, once
at_work = []
for n in range(workers):
    run(f"mkdir -p /tmp/studio{n} && cp -rn /tmp/studio0/ict /tmp/studio{n}/ || true")
    here = {**os.environ, "WORK": f"/tmp/studio{n}", "CUDA_VISIBLE_DEVICES": str(n % max(cards, 1))}
    a, b = (first + people * k // workers for k in (n, n + 1))
    at_work.append(subprocess.Popen(f"{studio} {a} {b} /tmp/pictures --minutes MINUTES", shell=True, env=here))
codes = [w.wait() for w in at_work]
run(f"tar cf /kaggle/working/pictures-{first:06d}.tar -C /tmp pictures && ls /tmp/pictures/*.png | wc -l")
sys.exit(max(codes))
"""
)

TRAIN = (
    START
    + """
run("pip install -q timm onnx onnxscript onnxruntime")
run("mkdir -p /tmp/pictures")
run("find /kaggle/input -name 'pictures-*.tar' -exec tar xf {} -C /tmp/pictures \\;")
run(f"{sys.executable} -m teeth.train /tmp/pictures --out /kaggle/working/run --minutes MINUTES EXTRA")
run(f"{sys.executable} -m teeth.export /kaggle/working/run/best.pt /kaggle/working/run/teeth.onnx")
out = "/kaggle/working/run"
run(f"{sys.executable} -m teeth.exam {out}/teeth.onnx ../api/tests/mouths --out {out}/exam.json")
"""
)


def described(what: str, who: str, commit: str, people: int, first: int, minutes: int, extra: str) -> tuple[dict, str]:
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or not re.fullmatch(r"[\w .=-]*", extra):
        raise SystemExit("That isn't a commit, or there's something odd in the options")
    code = {"pictures": PICTURES, "train": TRAIN}[what]
    for name, value in {"COMMIT": commit, "PEOPLE": people, "FIRST": first, "MINUTES": minutes, "EXTRA": extra}.items():
        code = re.sub(rf"\b{name}\b", str(value), code)
    about = {
        "id": f"{who}/smileos-{what}",
        "title": f"smileos-{what}",
        "code_file": "job.py",
        "language": "python",
        "kernel_type": "script",
        "is_private": "true",
        "enable_gpu": "true",
        "enable_internet": "true",
        "machine_shape": "NvidiaTeslaT4",
        "dataset_sources": [],
        "competition_sources": [],
        "kernel_sources": [f"{who}/smileos-pictures"] if what == "train" else [],
        "model_sources": [],
    }
    return about, code


def kaggle(*args: str) -> str:
    done = subprocess.run(["uvx", "-q", "kaggle", *args], capture_output=True, text=True, check=False)
    print(done.stdout, done.stderr, flush=True)
    if done.returncode or "error" in done.stdout.lower():
        raise SystemExit("Kaggle said no")
    return done.stdout


def main() -> None:
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("what", choices=["pictures", "train", "fetch"])
    ask.add_argument("which", nargs="?", choices=["pictures", "train"], default="train")
    ask.add_argument("--commit", default="")
    ask.add_argument("--people", type=int, default=3000)
    ask.add_argument("--first", type=int, default=0)
    ask.add_argument("--minutes", type=int, default=480)
    ask.add_argument("--extra", default="")
    ask.add_argument("--out", type=Path, default=Path("runs"))
    asked = ask.parse_args()
    who = os.environ["KAGGLE_USERNAME"]
    if asked.what == "fetch":
        asked.out.mkdir(parents=True, exist_ok=True)
        if "complete" not in kaggle("kernels", "status", f"{who}/smileos-{asked.which}").lower():
            raise SystemExit("It isn't done yet, or it failed. Its page on Kaggle says more")
        kaggle("kernels", "output", f"{who}/smileos-{asked.which}", "-p", str(asked.out))
        return
    about, code = described(asked.what, who, asked.commit, asked.people, asked.first, asked.minutes, asked.extra)
    with tempfile.TemporaryDirectory() as folder:
        (Path(folder) / "kernel-metadata.json").write_text(json.dumps(about))
        (Path(folder) / "job.py").write_text(code)
        kaggle("kernels", "push", "-p", folder)
    print(f"See https://www.kaggle.com/code/{about['id']}")


if __name__ == "__main__":
    main()
