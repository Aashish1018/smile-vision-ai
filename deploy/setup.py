#!/usr/bin/env python3
"""One page for every key and connection:   python3 deploy/setup.py

It runs on this computer only. A key goes from the page straight to where it's used (GitHub's secrets, and your own `.env` if you
ask for that), after the service itself said that it works. It isn't printed, logged, sent back to the page or written anywhere
else. Needs nothing but Python and GitHub's `gh`.
"""

from __future__ import annotations

import base64
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8321
Values = dict[str, str]


class Wrong(Exception):
    """Something for the person to read. Never holds a key."""


# --- Asking each service whether the key works. None of these costs anything ---


def ask(url: str, headers: Values, who: str) -> dict:
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=15) as r:
            body = r.read(200_000)
    except urllib.error.HTTPError as exc:
        if exc.code in (400, 401, 403):
            raise Wrong(f"{who} doesn't accept it. Is it copied whole, and still valid?") from None
        raise Wrong(f"{who} answered with error {exc.code}. Try again in a minute.") from None
    except OSError:
        raise Wrong(f"{who} can't be reached. Are you online?") from None
    try:
        found = json.loads(body)
    except ValueError:
        return {}
    return found if isinstance(found, dict) else {}


def check_database(v: Values) -> str:
    code = (
        "import asyncio, sys\n"
        "from sqlalchemy import text\n"
        "from smileos.core.config import Settings\n"
        "from smileos.db.session import make_engine\n"
        "async def main():\n"
        "    engine = make_engine(Settings(_env_file=None, database_url=sys.stdin.read()).database_url)\n"
        "    async with engine.connect() as c:\n"
        "        there = await c.scalar(text(\"SELECT 1 FROM pg_available_extensions WHERE name = 'vector'\"))\n"
        "    print('ok' if there else 'no pgvector')\n"
        "asyncio.run(main())\n"
    )
    if not re.match(r"postgres(ql)?://[^\s:]+:[^\s@]+@[^\s/]+/\S+$", v["DATABASE_URL"]):
        raise Wrong("That isn't a whole connection string. It looks like postgresql://name:password@host/database")
    if not shutil.which("uv"):
        return "Saved, but not tried: that needs uv on this computer"
    done = run(["uv", "run", "-q", "--project", "services/api", "python", "-c", code], stdin=v["DATABASE_URL"], timeout=90)
    if done.stdout.strip() == "no pgvector":
        raise Wrong("The database answers, but it has no pgvector. Neon has it from Postgres 14 on.")
    if done.returncode:  # its message may hold the password, so it stays here
        raise Wrong("The database doesn't let us in. Copy the string again, with the password shown.")
    return "The database answers, and it has pgvector"


def check_aws(v: Values) -> str:
    if not re.fullmatch(r"arn:aws:iam::\d{12}:role/[\w+=,.@-]+", v["AWS_ROLE"]):
        raise Wrong("AWS_ROLE starts with arn:aws:iam:: and ends with a role's name. CloudShell printed it at the end.")
    if not re.fullmatch(r"[a-z]{2}(-[a-z]+)+-\d", v["AWS_REGION"]):
        raise Wrong("AWS_REGION looks like ap-southeast-1")
    return "Saved. Press “What would it do?” further down to see whether AWS lets us in"


AI = {
    "google": ("https://generativelanguage.googleapis.com/v1beta/models", lambda key: {"x-goog-api-key": key}),
    "openai": ("https://api.openai.com/v1/models", lambda key: {"Authorization": f"Bearer {key}"}),
    "anthropic": (
        "https://api.anthropic.com/v1/models",
        lambda key: {"x-api-key": key, "anthropic-version": "2023-06-01"},
    ),
    "openrouter": ("https://openrouter.ai/api/v1/key", lambda key: {"Authorization": f"Bearer {key}"}),
}


def check_ai(v: Values) -> str:
    if v["AI_PROVIDER"] not in AI:
        raise Wrong("Pick a company")
    if not v["AI_CALLS_A_DAY"].isdigit():
        raise Wrong("The number of calls a day has to be a number")
    url, headers = AI[v["AI_PROVIDER"]]
    ask(url, headers(v["AI_KEY"]), v["AI_PROVIDER"].title())
    return "The key works. We only asked for the list of models, which is free"


def check_dagshub(v: Values) -> str:
    if not re.fullmatch(r"https://dagshub\.com/[\w.-]+/[\w.-]+\.mlflow", v["MLFLOW_TRACKING_URI"]):
        raise Wrong("The address looks like https://dagshub.com/you/smile-vision-ai.mlflow")
    login = base64.b64encode(f"{v['MLFLOW_TRACKING_USERNAME']}:{v['MLFLOW_TRACKING_PASSWORD']}".encode()).decode()
    url = v["MLFLOW_TRACKING_URI"] + "/api/2.0/mlflow/experiments/search?max_results=1"
    ask(url, {"Authorization": f"Basic {login}"}, "DagsHub")
    return "DagsHub lets us in. The next run on main shows up there"


def check_kaggle(v: Values) -> str:
    if not re.fullmatch(r"[\w-]+", v["KAGGLE_USERNAME"]):
        raise Wrong("The user name is the last part of your profile's address")
    ask("https://www.kaggle.com/api/v1/hello", {"Authorization": f"Bearer {v['KAGGLE_API_TOKEN']}"}, "Kaggle")
    return "Kaggle lets us in"


def check_hugging_face(v: Values) -> str:
    me = ask("https://huggingface.co/api/whoami-v2", {"Authorization": f"Bearer {v['HF_TOKEN']}"}, "Hugging Face")
    if ((me.get("auth") or {}).get("accessToken") or {}).get("role") == "read":
        raise Wrong("This token may only read. Make one of the type “Write”.")
    if name := me.get("name"):
        v["HF_USERNAME"] = str(name)
    return f"Hello {name}. The token works" if name else "The token works"


# What may be saved, and where. Whatever isn't in here is refused.
SECRETS = {"DATABASE_URL", "AI_KEY", "MLFLOW_TRACKING_PASSWORD", "KAGGLE_API_TOKEN", "HF_TOKEN"}
STEPS: dict[str, tuple[set[str], Callable[[Values], str]]] = {
    "database": ({"DATABASE_URL"}, check_database),
    "aws": ({"AWS_ROLE", "AWS_REGION"}, check_aws),
    "ai": ({"AI_PROVIDER", "AI_KEY", "AI_CALLS_A_DAY"}, check_ai),
    "dagshub": ({"MLFLOW_TRACKING_URI", "MLFLOW_TRACKING_USERNAME", "MLFLOW_TRACKING_PASSWORD"}, check_dagshub),
    "kaggle": ({"KAGGLE_USERNAME", "KAGGLE_API_TOKEN"}, check_kaggle),
    "huggingface": ({"HF_TOKEN"}, check_hugging_face),
}


# --- Putting things where they belong ---


def run(command: list[str], *, stdin: str | None = None, timeout: int = 40) -> subprocess.CompletedProcess[str]:
    """Keys only ever go in through `stdin`. Every program on this computer can read what's in `command`."""
    try:
        return subprocess.run(command, input=stdin, capture_output=True, text=True, timeout=timeout, cwd=ROOT, check=False)
    except FileNotFoundError:
        raise Wrong(f"{command[0]} isn't installed on this computer") from None
    except subprocess.TimeoutExpired:
        raise Wrong(f"{command[0]} takes too long. Try again.") from None


def gh(*args: str, stdin: str | None = None) -> str:
    done = run(["gh", *args], stdin=stdin)
    if done.returncode:
        raise Wrong(f"GitHub said no: {(done.stderr.strip().splitlines() or ['no reason given'])[-1][:200]}")
    return done.stdout


def keep_here(values: Values) -> None:
    """Also in services/api/.env, for running the app on this computer. Git ignores that file, or we don't write it."""
    path = ROOT / "services" / "api" / ".env"
    if run(["git", "check-ignore", "-q", str(path)]).returncode:
        raise Wrong("Git doesn't ignore services/api/.env, so the key isn't written there")
    lines = path.read_text().splitlines() if path.exists() else []
    lines = [line for line in lines if line.split("=", 1)[0].strip() not in values]
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("\n".join([*lines, *(f"{name}={value}" for name, value in values.items())]) + "\n")
    path.chmod(0o600)


def save(step: str, values: Values, here: bool = False) -> str:
    if step not in STEPS:
        raise Wrong("There's no such step")
    names, check = STEPS[step]
    values = {name: str(value).strip() for name, value in values.items()}
    if set(values) != names or not all(values.values()):
        raise Wrong("Something is missing")
    if any("\n" in value or "\r" in value for value in values.values()):
        raise Wrong("There's a line break in it")
    said = check(values)
    for name, value in values.items():
        gh("secret" if name in SECRETS else "variable", "set", name, stdin=value)
    if here and step == "ai":
        keep_here({name: values[name] for name in ("AI_PROVIDER", "AI_KEY")})
    return said


def state() -> dict:
    """What's set already. GitHub never gives a secret back, only its name and when it was set."""
    try:
        repo = json.loads(gh("repo", "view", "--json", "nameWithOwner,viewerPermission"))
        if repo["viewerPermission"] not in ("ADMIN", "MAINTAIN", "WRITE"):
            raise Wrong(f"This GitHub account may not change {repo['nameWithOwner']}")
        there = {s["name"]: s["updatedAt"][:10] for s in json.loads(gh("secret", "list", "--json", "name,updatedAt"))}
        plain = {v["name"]: v["value"] for v in json.loads(gh("variable", "list", "--json", "name,value"))}
        runs = json.loads(gh("run", "list", "--workflow", "aws.yml", "--limit", "1", "--json", "status,conclusion,url,createdAt"))
    except Wrong as exc:
        return {"problem": str(exc)}
    done = [step for step, (names, _) in STEPS.items() if names <= there.keys() | plain.keys()]
    return {"repo": repo["nameWithOwner"], "secrets": there, "variables": plain, "done": done, "run": (runs or [None])[0]}


def switch(to: str) -> str:
    if to not in ("on", "off", "plan"):
        raise Wrong("On, off or plan")
    gh("workflow", "run", "aws.yml", "--ref", "main", "-f", f"switch={to}")
    return "GitHub has it. This takes ten to fifteen minutes" if to == "on" else "GitHub has it. This takes a few minutes"


# --- The page. Only this computer can open it, and only with the word that was made up when it started ---


class Page(BaseHTTPRequestHandler):
    word = ""

    def _send(self, status: int, body: bytes, kind: str = "application/json") -> None:
        self.send_response(status)
        policy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:"
        for name, value in {
            "Content-Type": f"{kind}; charset=utf-8",
            "Content-Length": str(len(body)),
            "Content-Security-Policy": policy + "; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
        }.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, **what: object) -> None:
        self._send(status, json.dumps(what).encode())

    def _ours(self) -> bool:
        """No other website, which could point its own name at this computer, and nobody who doesn't know the word."""
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def _knows_the_word(self) -> bool:
        return secrets.compare_digest(self.headers.get("X-Word", "").encode(), self.word.encode())

    def do_GET(self) -> None:
        if not self._ours():
            return self._json(403, problem="Not from here")
        if self.path == "/":
            return self._send(200, (Path(__file__).parent / "setup.html").read_bytes(), "text/html")
        if self.path == "/state" and self._knows_the_word():
            return self._json(200, **state())
        return self._json(404, problem="Open the address that the terminal shows")

    def do_POST(self) -> None:
        if not (self._ours() and self._knows_the_word()):
            return self._json(403, problem="Open the address that the terminal shows")
        try:
            asked = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 100_000)))
            if self.path == "/save":
                return self._json(200, said=save(asked["step"], asked["values"], bool(asked.get("here"))))
            if self.path == "/switch":
                return self._json(200, said=switch(asked["to"]))
        except Wrong as exc:
            return self._json(400, problem=str(exc))
        except (KeyError, TypeError, ValueError, AttributeError):
            return self._json(400, problem="Something is missing")
        return self._json(404, problem="There's no such thing here")

    def log_message(self, format: str, *args: object) -> None:
        """Quiet."""


def main() -> None:
    Page.word = secrets.token_urlsafe(24)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Page)
    address = f"http://127.0.0.1:{PORT}/#{Page.word}"  # what's after the # never leaves the browser
    print(f"Open this on this computer:\n\n  {address}\n\nCtrl+C when you're done.", flush=True)
    if "--quiet" not in sys.argv:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()


if __name__ == "__main__":
    main()
