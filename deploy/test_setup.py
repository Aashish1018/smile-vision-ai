"""python3 -m unittest deploy/test_setup.py"""

import http.client
import json
import subprocess
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import setup

KEY = "canary-key-123"
KAGGLE = {"KAGGLE_USERNAME": "me", "KAGGLE_API_TOKEN": KEY}


class Setup(unittest.TestCase):
    def setUp(self) -> None:
        self.ran: list[tuple[list[str], str | None]] = []

        def fake(command, *, stdin=None, timeout=0):
            self.ran.append((command, stdin))
            return subprocess.CompletedProcess(command, 0, "[]", "")

        for patch in (mock.patch.object(setup, "run", fake), mock.patch.object(setup, "ask", return_value={"name": "me"})):
            patch.start()
            self.addCleanup(patch.stop)
        setup.Page.word = "the-word"
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), setup.Page)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def call(self, path: str, body: object = None, **headers: str) -> tuple[int, str]:
        port = self.server.server_address[1]
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        headers = {"Host": f"127.0.0.1:{port}", "X-Word": "the-word", **{k.replace("_", "-"): v for k, v in headers.items()}}
        c.request("POST" if body is not None else "GET", path, json.dumps(body) if body is not None else None, headers)
        r = c.getresponse()
        return r.status, r.read().decode()

    def test_a_key_only_goes_in_through_stdin(self):
        status, said = self.call("/save", {"step": "kaggle", "values": KAGGLE})
        self.assertEqual(status, 200)
        self.assertIn((["gh", "secret", "set", "KAGGLE_API_TOKEN"], KEY), self.ran)
        self.assertIn((["gh", "variable", "set", "KAGGLE_USERNAME"], "me"), self.ran)
        self.assertNotIn(KEY, said + str([command for command, _ in self.ran]))

    def test_a_key_that_does_not_work_is_not_saved(self):
        with mock.patch.object(setup, "ask", side_effect=setup.Wrong("Kaggle doesn't accept it")):
            status, _ = self.call("/save", {"step": "kaggle", "values": KAGGLE})
        self.assertEqual((status, self.ran), (400, []))

    def test_nobody_else_gets_in(self):
        ask = {"step": "kaggle", "values": KAGGLE}
        self.assertEqual(self.call("/save", ask, X_Word="guess")[0], 403)
        self.assertEqual(self.call("/save", ask, Host="evil.example")[0], 403)
        self.assertEqual(self.call("/", Host="evil.example")[0], 403)
        self.assertEqual(self.call("/state", X_Word="")[0], 404)
        self.assertEqual(self.ran, [])

    def test_only_what_it_knows_can_be_set(self):
        for values in ({**KAGGLE, "GITHUB_TOKEN": "x"}, {"KAGGLE_USERNAME": "me"}, {**KAGGLE, "KAGGLE_API_TOKEN": "a\nb"}, {}):
            self.assertEqual(self.call("/save", {"step": "kaggle", "values": values})[0], 400)
        self.assertEqual(self.call("/save", {"step": "other", "values": {}})[0], 400)
        self.assertEqual(self.call("/switch", {"to": "on; rm"})[0], 400)
        self.assertEqual(self.ran, [])

    def test_the_workflows_and_the_page_mean_the_same_names(self):
        known = set.union(*(names for names, _ in setup.STEPS.values())) | {"HF_USERNAME"}
        used: set[str] = set()
        for workflow in (setup.ROOT / ".github" / "workflows").glob("*.yml"):
            used |= set(setup.re.findall(r"\b(?:secrets|vars)\.([A-Z_]+)", workflow.read_text()))
        self.assertLessEqual(used - {"GITHUB_TOKEN"}, known)
        page = (setup.ROOT / "deploy" / "setup.html").read_text()
        for name in known - {"HF_USERNAME"}:
            self.assertIn(f'name="{name}"', page)


if __name__ == "__main__":
    unittest.main()
