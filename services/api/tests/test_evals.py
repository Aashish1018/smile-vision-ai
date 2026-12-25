"""The metrics page shows the last published eval run, so that file has to match the code it ships with.

If the first test fails, run `uv run python -m evals.run --publish` and commit `evals/latest.json`.
"""

import json

import yaml

from evals.run import HERE, LATEST, check_thresholds, eval_safety, gated

FLOORS = yaml.safe_load((HERE / "thresholds.yaml").read_text())


def test_the_published_run_is_up_to_date():
    published = {r["metric"]: r for r in json.loads(LATEST.read_text())["results"]}
    for metric, value, floor in gated({"safety": eval_safety()}, FLOORS):  # needs no model, so it can run again here
        assert published[metric] == {"metric": metric, "value": value, "floor": floor}
    for r in published.values():
        path = FLOORS
        for key in r["metric"].split("."):
            path = path[key]
        assert r["floor"] == path and r["value"] >= r["floor"]


def test_a_metric_below_its_floor_is_reported():
    report = {"safety": {"escalation_recall": 0.9, "triage_accuracy": 1.0}, "retrieval": {"hybrid": {"recall@5": 0.8}}}
    assert check_thresholds(report, FLOORS) == [
        "retrieval.hybrid.recall@5 = 0.8 < 0.85",
        "safety.escalation_recall = 0.9 < 1.0",
    ]
