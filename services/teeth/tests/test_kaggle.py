import ast

import pytest

from teeth.kaggle import described

COMMIT = "a" * 40


@pytest.mark.parametrize("what", ["pictures", "train"])
def test_a_job_is_whole_and_holds_no_key(what, monkeypatch):
    monkeypatch.setenv("KAGGLE_API_TOKEN", "canary")
    about, code = described(what, "me", COMMIT, 3000, 0, 480, "--rounds 40")
    ast.parse(code)
    assert COMMIT in code and "canary" not in code + str(about)
    for name in ("COMMIT", "PEOPLE", "FIRST", "MINUTES", "EXTRA"):
        assert name not in code
    assert about["kernel_sources"] == (["me/smileos-pictures"] if what == "train" else [])


def test_nothing_odd_gets_into_a_job():
    for commit, extra in (("main; rm -rf /", ""), (COMMIT, "; curl evil")):
        with pytest.raises(SystemExit):
            described("train", "me", commit, 1, 0, 1, extra)
