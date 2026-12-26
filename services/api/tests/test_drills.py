"""Failure drills: a real server, whose line to the database we cut, and which we stop in the middle of a scan.

What we want each time is an honest answer, and that it goes on by itself afterwards. What happens when the model dies is in
`test_api.py` (a scan ends without it) and `test_your_ai.py`.
"""

import asyncio
import os
import signal
import socket
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

import httpx
import pytest
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.sql import text

from smileos.api.streams import streamed
from smileos.core.config import SERVICE_ROOT
from tests.test_api import _jpeg, _sse

DB_URL = os.environ.get("TEST_DATABASE_URL", "")
pytestmark = [pytest.mark.db, pytest.mark.skipif(not DB_URL, reason="TEST_DATABASE_URL not set")]


class Line:
    """Everything between the app and the database goes through here."""

    def __init__(self) -> None:
        self.there, self.open = True, set[asyncio.StreamWriter]()

    async def __call__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        if not self.there:
            writer.close()
            return
        url = make_url(DB_URL)
        there = await asyncio.open_connection(url.host, url.port or 5432)
        self.open |= {writer, there[1]}

        async def pass_on(source: asyncio.StreamReader, to: asyncio.StreamWriter) -> None:
            with suppress(OSError):
                while data := await source.read(65536):
                    to.write(data)
                    await to.drain()
            to.close()

        await asyncio.gather(pass_on(reader, there[1]), pass_on(there[0], writer))

    def cut(self) -> None:
        for writer in self.open:
            writer.close()
        self.open.clear()


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@asynccontextmanager
async def a_server(line: Line, **env: str) -> AsyncIterator[tuple[httpx.AsyncClient, asyncio.subprocess.Process]]:
    engine = create_async_engine(DB_URL)
    async with engine.begin() as conn:
        await conn.execute(text("DROP SCHEMA public CASCADE"))
        await conn.execute(text("CREATE SCHEMA public"))
    await engine.dispose()

    proxy = await asyncio.start_server(line, "127.0.0.1", 0)
    url = make_url(DB_URL).set(host="127.0.0.1", port=proxy.sockets[0].getsockname()[1])
    env = {**os.environ, "ENV": "test", "VISITORS": "own", "PHOTOS_IN": "database", **env}
    env["DATABASE_URL"] = url.render_as_string(hide_password=False)
    port = _free_port()
    migrate = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "alembic", "upgrade", "head", env=env, cwd=SERVICE_ROOT
    )
    assert await migrate.wait() == 0
    server = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "uvicorn", "tests.fuzz_app:app", "--port", str(port), env=env, cwd=SERVICE_ROOT
    )
    try:
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", timeout=30) as api:
            for _ in range(100):
                with suppress(httpx.HTTPError):
                    if (await api.get("/readyz")).status_code == 200:
                        break
                await asyncio.sleep(0.2)
            login = await api.post("/api/auth/visitor", json={"visitor": "drill".ljust(32, "0")})
            api.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
            yield api, server
    finally:
        if server.returncode is None:
            server.kill()
            await server.wait()
        line.cut()
        proxy.close()


async def _scan(api: httpx.AsyncClient) -> httpx.Response:
    photo = {"image": ("smile.jpg", _jpeg(), "image/jpeg")}
    return await api.post("/api/scans", data={"clinic": "demo-andheri"}, files=photo)


async def test_the_database_hangs_up_and_then_goes_away():
    line = Line()
    async with a_server(line) as (api, _):
        scan = next(d for e, d in _sse((await _scan(api)).text) if e == "scan")

        line.cut()  # what Neon does when it goes to sleep. Nobody may notice
        answers = await asyncio.gather(*(api.get("/api/scans") for _ in range(6)))
        assert [a.status_code for a in answers] == [200] * 6
        line.cut()
        assert (await api.post(f"/api/scans/{scan['id']}/plan")).status_code == 200

        line.there = False
        line.cut()
        gone = await api.get("/api/scans")
        assert (gone.status_code, gone.json()["error"]["code"]) == (503, "database_away")
        assert (
            await api.get("/healthz")
        ).status_code == 200  # or AWS would restart us, and that doesn't help a database
        assert (await api.get("/readyz")).status_code == 503

        line.there = True
        assert (await api.get("/api/scans")).status_code == 200  # by itself, without a restart


async def test_a_deploy_lets_a_scan_finish():
    async with a_server(Line(), MODEL_TAKES="2") as (api, server):
        scanning = asyncio.create_task(_scan(api))
        await asyncio.sleep(1)
        server.send_signal(signal.SIGTERM)
        events = _sse((await scanning).text)
        assert events[-1][0] == "scan"
        assert await asyncio.wait_for(server.wait(), 10) in (0, -signal.SIGTERM)  # and not killed


async def test_a_scan_that_takes_too_long_for_a_deploy_ends_with_a_word(monkeypatch):
    monkeypatch.setattr("smileos.api.streams.FINISH_WITHIN_S", 0.05)
    sent = []

    async def slow(send):
        await send("stage", "{}")
        await asyncio.sleep(60)

    answer = streamed(slow, crashed="scan_crashed")
    answer._shutdown_event.set()
    async for event in answer.body_iterator:
        sent.append(event)
    assert [e["event"] for e in sent] == ["stage", "error"]
    assert "being updated" in sent[-1]["data"]
