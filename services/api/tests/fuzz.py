"""Thousands of odd requests, made up from our own schema. None may crash the API or get an answer that the schema doesn't know.

    DATABASE_URL=postgresql+asyncpg://...  uv run python -m tests.fuzz [seconds]

It needs a database of its own, and leaves a mess in it."""

import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

from tests.test_api import _jpeg

HERE = "http://127.0.0.1:8098"
SCHEMATHESIS = "schemathesis==4.36.5"


def a_scan(api: httpx.Client) -> str:
    r = api.post("/api/scans", files={"image": ("smile.jpg", _jpeg(), "image/jpeg")}, data={"clinic": "demo-andheri"})
    done = re.findall(r"^data: (\{.*\})", r.text.replace("\r", ""), re.M)[-1]
    return json.loads(done)["id"]


def settings_with_real_things(api: httpx.Client) -> str:
    """Made-up ids only ever lead to a 404. With these, requests get to the code behind it."""
    scan, to_delete = a_scan(api), a_scan(api)
    plan = api.post(f"/api/scans/{scan}/plan").raise_for_status().json()["id"]
    shared = api.put(f"/api/scans/{scan}/share", json={"enabled": True, "consent": True}).raise_for_status().json()
    return f"""
# 503 is our word for "the AI or the database is away", with a message for people. Any other 5xx is a crash.
[checks.not_a_server_error]
expected-statuses = ["2xx", "3xx", "4xx", "503"]

[parameters]
"path.scan_id" = "{scan}"
"path.plan_id" = "{plan}"
"path.token" = "{shared["share_token"]}"

[[operations]]
include-name = "DELETE /api/scans/{{scan_id}}"
parameters = {{ "path.scan_id" = "{to_delete}" }}

# Takes the link away that the public pages are tested with.
[[operations]]
include-name = "PUT /api/scans/{{scan_id}}/share"
parameters = {{ "path.scan_id" = "{a_scan(api)}" }}
"""


def main(seconds: str = "60") -> int:
    env = {**os.environ, "ENV": "test", "VISITORS": "own", "PHOTOS_IN": "database"}
    # Some made-up requests name a real AI company, or the Ollama on this computer. They get to talk to nobody.
    nowhere = dict.fromkeys(("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"), "http://127.0.0.1:9") | {"NO_PROXY": ""}
    subprocess.run(["alembic", "upgrade", "head"], env=env, check=True, capture_output=True)
    log = tempfile.TemporaryFile("w+")  # noqa: SIM115 - closed with the process
    server = subprocess.Popen(
        ["uvicorn", "tests.fuzz_app:app", "--port", "8098"], env=env | nowhere, stdout=log, stderr=log
    )
    try:
        with httpx.Client(base_url=HERE, timeout=30, transport=httpx.HTTPTransport(retries=5)) as api:
            for _ in range(60):
                try:
                    api.get("/readyz").raise_for_status()
                    break
                except httpx.HTTPError:
                    time.sleep(0.5)
            who = {"visitor": "fuzz".ljust(32, "0"), "role": "dentist", "clinic": "demo-andheri"}
            token = api.post("/api/auth/visitor", json=who).raise_for_status().json()["access_token"]
            api.headers["Authorization"] = f"Bearer {token}"
            with tempfile.TemporaryDirectory() as tmp:
                (Path(tmp) / "schemathesis.toml").write_text(settings_with_real_things(api))
                failed = subprocess.run(
                    [
                        "uvx",
                        "--quiet",
                        SCHEMATHESIS,
                        "run",
                        f"{HERE}/openapi.json",
                        "-H",
                        f"Authorization: Bearer {token}",
                        "--checks",
                        "not_a_server_error,response_schema_conformance,ignored_auth",
                        # The line to somebody's own AI stays open until they leave.
                        "--exclude-path-regex",
                        "relay",
                        "--workers",
                        "4",
                        "--max-time",
                        seconds,
                        "--max-examples",
                        "1000",
                        "--continue-on-failure",
                        "--no-color",
                    ],
                    cwd=tmp,
                ).returncode
    finally:
        server.terminate()
        server.wait()
    # A crash in the middle of a stream comes with status 200, so only the log knows.
    log.seek(0)
    crashes = [line for line in log if "_crashed" in line or "Traceback" in line]
    print(f"Crashes in the server's log: {len(crashes)}", *crashes[:5], sep="\n")
    return failed or bool(crashes)


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
