"""Photographs made-up people by the thousand. Runs where Blender's Python module runs, see README.md.

    python -m teeth.studio 0 50 out/      # person 0 to 49 -> out/000000.jpg and out/000000.png

The .png is the answer sheet: a pixel's value is the FDI number of the tooth that it shows, and 0 is no tooth. A run that
was stopped carries on where it was.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image

from teeth.people import person

WEB = Path(__file__).resolve().parents[4] / "apps/web"
AT_ONCE = 10  # so many mouths a time, 9 MB each


def grow(people: dict[str, dict], work: Path) -> None:
    """Teeth and gums, with the same maths as the site's 3D jaw."""
    listed = work / "people.json"
    listed.write_text(json.dumps(people))
    env = {**os.environ, "PEOPLE": str(listed), "WORK": str(work)}
    subprocess.run(["node", "scripts/people/teeth.ts"], cwd=WEB, env=env, check=True, stdout=subprocess.DEVNULL)


def main() -> None:
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("first", type=int)
    ask.add_argument("last", type=int)
    ask.add_argument("out", type=Path)
    ask.add_argument("--samples", type=int, default=40, help="light rays a pixel. The denoiser does the rest")
    ask.add_argument("--minutes", type=float, default=1e9, help="don't start another picture after this")
    asked = ask.parse_args()
    asked.out.mkdir(parents=True, exist_ok=True)

    work = Path(
        os.environ.setdefault("WORK", str(Path(tempfile.gettempdir()) / "studio"))
    )  # the face model is kept there
    work.mkdir(parents=True, exist_ok=True)
    sys.path.insert(0, str(WEB / "scripts/people"))
    import photo  # needs bpy

    started, done, failed = time.time(), 0, []
    left = [n for n in range(asked.first, asked.last) if not (asked.out / f"{n:06d}.png").exists()]
    for i in range(0, len(left), AT_ONCE):
        people = {f"{n:06d}": person(n) | {"samples": asked.samples} for n in left[i : i + AT_ONCE]}
        grow(people, work)
        for name, who in people.items():
            if time.time() - started > asked.minutes * 60:
                break
            try:
                photo.take(name, "smile", out=work, person=who)
            except Exception as exc:  # one odd face shouldn't cost a night
                failed.append(f"{name}: {type(exc).__name__}: {exc}")
                continue
            Image.open(work / f"{name}-smile.png").convert("RGB").save(
                asked.out / f"{name}.jpg", quality=95, subsampling=0
            )
            (work / f"{name}-smile-teeth.png").replace(asked.out / f"{name}.png")  # last, because it says "done"
            done += 1
        for file in work.glob("[0-9]*"):
            file.unlink()
    each = (time.time() - started) / max(done, 1)
    print(f"{done} pictures, {each:.1f} s each, {len(failed)} failed", *failed[:10], sep="\n", flush=True)
    if len(failed) > 0.02 * max(done, 50):
        sys.exit(1)


if __name__ == "__main__":
    main()
