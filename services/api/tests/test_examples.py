"""Without a server the web app answers with recordings, so they have to be what the server would say today."""

import json

from examples.record import WEB, record
from smileos.guardrails.safety import find_diagnostic_claims


def test_the_recordings_are_up_to_date():
    now = json.loads(json.dumps(record()))
    shown = {name: json.loads((WEB / name).read_text()) for name in now}
    assert shown == now, "Run `uv run python -m examples.record` again."


def test_nothing_recorded_claims_a_condition():
    assert not find_diagnostic_claims(json.dumps(record(), ensure_ascii=False, default=str))
