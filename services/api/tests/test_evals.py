"""The metrics page shows the last published eval run, so that file has to match the code it ships with.

If the first test fails, run `uv run python -m evals.run --store postgres --publish` and commit `evals/latest.json`.
"""

import json
import os
import re

import pytest
import yaml
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from evals.run import (
    DATA,
    HERE,
    LATEST,
    check_thresholds,
    eval_retrieval,
    eval_safety,
    gated,
    main,
    measured,
    open_store,
    track,
)
from smileos.core.config import SERVICE_ROOT, get_settings
from smileos.rag.models import HashingEmbedder

DB_URL = os.environ.get("TEST_DATABASE_URL")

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


@pytest.mark.db
@pytest.mark.skipif(not DB_URL, reason="TEST_DATABASE_URL not set")
async def test_a_run_in_postgres_leaves_the_apps_own_passages_alone(monkeypatch, chunks):
    monkeypatch.setenv("DATABASE_URL", DB_URL)
    get_settings.cache_clear()
    engine = create_async_engine(DB_URL)
    try:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            await conn.execute(text("DROP TABLE IF EXISTS public.knowledge_chunks"))
            await conn.execute(text("CREATE TABLE public.knowledge_chunks (id text)"))
            await conn.execute(text("INSERT INTO public.knowledge_chunks VALUES ('the app is using this')"))
        async with open_store("postgres") as store:
            result = await eval_retrieval(HashingEmbedder(), rerank=False, store=store)
        assert (result["store"], result["chunks"]) == ("PgChunkStore", len(chunks))
        assert result["sparse"]["recall@5"] > 0.5  # it found something, so it did search its own passages
        async with engine.begin() as conn:
            kept = (await conn.execute(text("SELECT id FROM public.knowledge_chunks"))).scalars().all()
            left = await conn.scalar(text("SELECT count(*) FROM pg_namespace WHERE nspname LIKE 'evals_%'"))
            await conn.execute(text("DROP TABLE public.knowledge_chunks"))
        assert (kept, left) == (["the app is using this"], 0)
    finally:
        await engine.dispose()
        get_settings.cache_clear()


def test_only_scores_from_the_apps_own_search_are_published(monkeypatch, capsys):
    monkeypatch.setattr("sys.argv", ["evals.run", "--publish"])
    with pytest.raises(SystemExit):
        main()
    assert "--store postgres" in capsys.readouterr().err


def test_every_exact_term_stands_in_its_articles_and_in_no_others():
    articles = {f.stem: f.read_text().lower() for f in (SERVICE_ROOT / "knowledge" / "articles").glob("*.md")}
    for case in yaml.safe_load((DATA / "terms.yaml").read_text()):
        term = re.compile(rf"\b{re.escape(case['q'].lower())}(s|es)?\b")
        assert set(case["relevant"]) == {slug for slug, words in articles.items() if term.search(words)}, case["q"]


def test_a_report_becomes_numbers_that_mlflow_takes():
    report = {"retrieval": {"cases": 32, "store": "Pg", "hybrid": {"recall@5": 0.9}}, "answers": {"failures": ["x"]}}
    assert measured(report) == {"retrieval/cases": 32.0, "retrieval/hybrid/recall_at_5": 0.9}


def test_a_server_that_is_away_does_not_fail_the_checks(monkeypatch, capsys):
    mlflow = pytest.importorskip("mlflow")
    monkeypatch.setenv("MLFLOW_TRACKING_URI", "http://localhost:9")

    def away(name):
        raise ConnectionError("token-canary")

    monkeypatch.setattr(mlflow, "set_experiment", away)
    track({"safety": {"triage_accuracy": 1.0}})
    said = capsys.readouterr().out
    assert "Not tracked: ConnectionError" in said and "canary" not in said
