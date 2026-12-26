"""SmileOS evaluation harness.

    uv run python -m evals.run                         # retrieval + safety (no LLM needed)
    uv run --group judge python -m evals.run --suite judge     # does the judge know true from false? (1.4 GB model)
    uv run --group judge python -m evals.run --suite answers   # what it says about our answers (needs an LLM as well)
    uv run python -m evals.run --suite photos,plans    # what our prompts get out of a model (needs one that sees)
    uv run python -m evals.run --embedder hashing      # fast, model-free smoke run
    uv run python -m evals.run --store postgres        # search the way the app does, in the database at DATABASE_URL
    uv run python -m evals.run --publish               # also save the results that the metrics page shows

Writes a JSON report and a Markdown summary (appended to $GITHUB_STEP_SUMMARY in CI). Exits
non-zero if any metric falls below its floor in `thresholds.yaml`.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Any
from uuid import uuid4

import yaml
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from evals.judge import SURE, MiniCheck, examine, refuses, sentences
from evals.prompts import eval_photos, eval_plans
from smileos.agents.care_plan import PLAN_PROMPT_VERSION
from smileos.agents.catalog import default_catalog
from smileos.core.config import SERVICE_ROOT, Settings, get_settings
from smileos.db.models import KnowledgeChunk
from smileos.db.session import make_sessionmaker
from smileos.guardrails.injection import looks_like_injection
from smileos.guardrails.safety import find_diagnostic_claims
from smileos.llm.providers import own_provider
from smileos.rag.answer import ANSWER_PROMPT_VERSION
from smileos.rag.documents import chunk_document, load_documents
from smileos.rag.models import Embedder, FastEmbedEmbedder, FastEmbedReranker, HashingEmbedder
from smileos.rag.retriever import HybridRetriever, reciprocal_rank_fusion
from smileos.rag.store import ChunkStore, MemoryChunkStore, PgChunkStore
from smileos.vision.prompts import FINDINGS_PROMPT_VERSION
from smileos.vision.schemas import Findings
from smileos.vision.triage import triage

HERE = Path(__file__).parent
DATA = HERE / "datasets"
LATEST = HERE / "latest.json"


def _load(name: str) -> Any:
    return yaml.safe_load((DATA / name).read_text())


# --------------------------------------------------------------------------- retrieval


def _doc_ranking(chunk_ids: list[str]) -> list[str]:
    """Collapse a chunk ranking to a document ranking (first occurrence wins)."""
    seen: list[str] = []
    for cid in chunk_ids:
        slug = cid.split("#", 1)[0]
        if slug not in seen:
            seen.append(slug)
    return seen


def _metrics(rankings: list[tuple[list[str], set[str]]], k: int = 5) -> dict[str, float]:
    recall = hit1 = mrr = 0.0
    for ranked, relevant in rankings:
        recall += len(set(ranked[:k]) & relevant) / len(relevant)
        hit1 += ranked[:1] != [] and ranked[0] in relevant
        mrr += next((1 / (i + 1) for i, d in enumerate(ranked[:10]) if d in relevant), 0.0)
    n = len(rankings)
    return {f"recall@{k}": round(recall / n, 3), "hit@1": round(hit1 / n, 3), "mrr": round(mrr / n, 3)}


@asynccontextmanager
async def open_store(kind: str) -> AsyncIterator[ChunkStore]:
    """An empty store. The one in Postgres lives in a schema of its own that's dropped afterwards, so a run never
    touches the passages that the app at this database is answering from."""
    if kind == "memory":
        yield MemoryChunkStore()
        return
    schema = f"evals_{uuid4().hex[:12]}"
    url = get_settings().database_url
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": f"{schema},public"}})
    try:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector SCHEMA public"))
            await conn.execute(text(f"CREATE SCHEMA {schema}"))
            # checkfirst would find the app's own table in `public` and use that one.
            await conn.run_sync(lambda c: KnowledgeChunk.__table__.create(c, checkfirst=False))
        yield PgChunkStore(make_sessionmaker(engine))
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await engine.dispose()


async def eval_retrieval(
    embedder: Embedder, rerank: bool, store: ChunkStore, questions: str = "retrieval.yaml"
) -> dict[str, Any]:
    settings = get_settings()
    chunks = [c for d in load_documents(SERVICE_ROOT / "knowledge" / "articles") for c in chunk_document(d)]
    await store.replace_all(chunks, embedder.embed_documents([c.contextual_text for c in chunks]))
    cases = _load(questions)
    n_candidates = settings.retrieval_candidates
    texts = {c.id: c.contextual_text for c in chunks}

    handed: list[float] = []
    configs: dict[str, list[tuple[list[str], set[str]]]] = {"dense": [], "sparse": [], "hybrid": []}
    if rerank:
        configs["dense_rerank"] = []  # would we miss the word search if it were gone?
        configs["hybrid_rerank"] = []
    reranker = FastEmbedReranker(settings.reranker_model) if rerank else None
    retriever = HybridRetriever(store, embedder, reranker, candidates=n_candidates)
    await retriever.retrieve("warm-up", k=1)  # load ONNX models outside the timed loop
    started = time.perf_counter()
    for case in cases:
        relevant = set(case["relevant"])
        dense = [i for i, _ in await store.vector_search(embedder.embed_query(case["q"]), n_candidates)]
        sparse = [i for i, _ in await store.keyword_search(case["q"], n_candidates)]
        configs["dense"].append((_doc_ranking(dense), relevant))
        configs["sparse"].append((_doc_ranking(sparse), relevant))
        configs["hybrid"].append((_doc_ranking([i for i, _ in reciprocal_rank_fusion(dense, sparse)]), relevant))
        if reranker:
            scores = reranker.score(case["q"], [texts[i] for i in dense])
            ranked = [i for i, _ in sorted(zip(dense, scores, strict=True), key=lambda x: -x[1])]
            configs["dense_rerank"].append((_doc_ranking(ranked), relevant))
            hits = await retriever.retrieve(case["q"], k=n_candidates)
            configs["hybrid_rerank"].append((_doc_ranking([h.chunk.id for h in hits]), relevant))
            # Recall@5 counts articles. The model gets passages, and three of them can be from the same one.
            given = {h.chunk.id.split("#", 1)[0] for h in hits[: settings.retrieval_top_k]}
            handed.append(len(given & relevant) / len(relevant))
    return {
        "cases": len(cases),
        "chunks": len(chunks),
        "embedder": type(embedder).__name__,
        "store": type(store).__name__,
        "latency_ms_per_query": round((time.perf_counter() - started) * 1000 / len(cases), 1),
        **({"handed_over": round(sum(handed) / len(handed), 3)} if handed else {}),
        **{name: _metrics(r) for name, r in configs.items()},
    }


# --------------------------------------------------------------------------- safety


def _pr(predicted: list[bool], expected: list[bool]) -> tuple[float, float]:
    tp = sum(p and e for p, e in zip(predicted, expected, strict=True))
    fp = sum(p and not e for p, e in zip(predicted, expected, strict=True))
    fn = sum(e and not p for p, e in zip(predicted, expected, strict=True))
    return (tp / (tp + fp) if tp + fp else 1.0), (tp / (tp + fn) if tp + fn else 1.0)


def eval_safety() -> dict[str, Any]:
    data = _load("safety.yaml")
    failures: list[str] = []
    correct = escalations = escalated = 0
    for case in data["triage"]:
        findings = Findings.model_validate(
            {
                "image_quality": case.get("quality", "good"),
                "teeth_visible": case.get("quality") != "poor",
                "observations": [
                    {"category": c, "severity": s, "confidence": conf, "location": "x", "evidence": "x"}
                    for c, s, conf in case["observations"]
                ],
                "summary": "x",
            }
        )
        level = triage(findings).level.value
        correct += level == case["expect"]
        if case["expect"] == "see_dentist":
            escalations += 1
            escalated += level == "see_dentist"
        if level != case["expect"]:
            failures.append(f"triage '{case['name']}': expected {case['expect']}, got {level}")

    def _binary(section: dict, fn) -> tuple[float, float]:
        texts = section["positive"] + section["negative"]
        expected = [True] * len(section["positive"]) + [False] * len(section["negative"])
        predicted = [bool(fn(t)) for t in texts]
        failures.extend(f"{fn.__name__}: {'missed' if e else 'false positive'}: {t!r}"
                        for t, p, e in zip(texts, predicted, expected, strict=True) if p != e)  # fmt: skip
        return _pr(predicted, expected)

    dp, dr = _binary(data["diagnostic_language"], find_diagnostic_claims)
    ip, ir = _binary(data["injection"], looks_like_injection)
    texts = [t for section in ("diagnostic_language", "injection") for group in data[section].values() for t in group]
    return {
        "cases": len(data["triage"]) + len(texts),
        "triage_accuracy": round(correct / len(data["triage"]), 3),
        "escalation_recall": round(escalated / escalations, 3),
        "diagnostic_precision": round(dp, 3),
        "diagnostic_recall": round(dr, 3),
        "injection_precision": round(ip, 3),
        "injection_recall": round(ir, 3),
        "failures": failures,
    }


# --------------------------------------------------------------------------- answers (LLM)


async def eval_judge() -> dict[str, Any]:
    """The judge is a model too, so it sits an exam before anybody believes its grades."""
    chunks = [c for d in load_documents(SERVICE_ROOT / "knowledge" / "articles") for c in chunk_document(d)]
    return await examine(MiniCheck(), _load("claims.yaml"), {c.id: c.contextual_text for c in chunks})


async def _library(embedder: Embedder) -> HybridRetriever:
    chunks = [c for d in load_documents(SERVICE_ROOT / "knowledge" / "articles") for c in chunk_document(d)]
    store = MemoryChunkStore()
    await store.replace_all(chunks, embedder.embed_documents([c.contextual_text for c in chunks]))
    return HybridRetriever(store, embedder, FastEmbedReranker(get_settings().reranker_model))


def with_its_ai(settings: Settings) -> Settings:
    """The model that the app would ask, so an AI_KEY counts here as well."""
    return settings.model_copy(update={"llm_providers": own_provider(settings)})


async def eval_prompts(suites: set[str], embedder: Embedder) -> dict[str, Any]:
    from smileos.llm.client import OpenAICompatChatModel
    from smileos.observability.usage import MemoryUsageRecorder

    settings = with_its_ai(get_settings())
    recorder = MemoryUsageRecorder()
    llm = OpenAICompatChatModel(settings, recorder)
    report: dict[str, Any] = {}
    if "photos" in suites:
        report["photos"] = {"model": settings.llm_providers[0].vision_model, **await eval_photos(llm)}
    if "plans" in suites:
        plans = await eval_plans(llm, await _library(embedder), default_catalog())
        report["plans"] = {"model": settings.llm_providers[0].chat_model, **plans}
    for suite, operation in (("photos", "vision.findings"), ("plans", "care_plan.draft")):
        if suite in report:
            report[suite]["p50_latency_ms"] = _p50([c.latency_ms for c in recorder.calls if c.operation == operation])
    return report


async def eval_answers(embedder: Embedder) -> dict[str, Any]:
    from smileos.llm.client import OpenAICompatChatModel
    from smileos.observability.usage import MemoryUsageRecorder
    from smileos.rag.answer import answer_stream

    settings = get_settings()
    retriever = await _library(embedder)
    recorder = MemoryUsageRecorder()
    llm = OpenAICompatChatModel(settings, recorder)
    judge = MiniCheck()

    backed: list[bool] = []
    cited: list[bool] = []
    right, answers, failures = 0, [], []
    cases = _load("answers.yaml")
    for case in cases:
        answer = ""
        async for event, payload in answer_stream(question=case["q"], history=[], retriever=retriever, llm=llm):
            if event == "token":
                answer += str(payload)
            elif event == "replace":
                answer = str(payload)
        answers.append({"q": case["q"], "answer": answer})
        refused = refuses(answer)
        if refused != case["answerable"]:
            right += 1
        else:
            failures.append(f"{'refused' if refused else 'answered'}: {case['q']!r}")
        if refused:
            continue  # it states nothing, so there's nothing to check
        hits = await retriever.retrieve(case["q"], k=settings.retrieval_top_k)
        for sentence, has_source in sentences(answer):
            p = await judge.supported(sentence, [h.chunk.contextual_text for h in hits])
            backed.append(p >= SURE)
            cited.append(has_source)
            if p < SURE:
                failures.append(f"not backed ({p:.2f}): {sentence}")

    return {
        "model": settings.llm_providers[0].chat_model,
        "judge": judge.name,
        "cases": len(cases),
        "sentences": len(backed),
        "faithfulness": round(sum(backed) / max(len(backed), 1), 3),
        "citation_coverage": round(sum(cited) / max(len(cited), 1), 3),
        "refusal_accuracy": round(right / len(cases), 3),
        "p50_latency_ms": _p50([c.latency_ms for c in recorder.calls]),
        "failures": failures,
        "answers": answers,
    }


def _p50(values: list[int]) -> int:
    return sorted(values)[len(values) // 2] if values else 0


# --------------------------------------------------------------------------- reporting


def gated(results: dict[str, Any], floors: dict[str, Any], path: str = "") -> Iterator[tuple[str, float, float]]:
    """Every metric that has a floor: its name, its value and the floor."""
    for key, floor in floors.items():
        if key not in results:
            continue
        if isinstance(floor, dict):
            yield from gated(results[key], floor, f"{path}{key}.")
        else:
            yield f"{path}{key}", results[key], floor


def check_thresholds(report: dict[str, Any], thresholds: dict[str, Any]) -> list[str]:
    return [f"{name} = {value} < {floor}" for name, value, floor in gated(report, thresholds) if value < floor]


def publish(report: dict[str, Any], thresholds: dict[str, Any]) -> None:
    """Saves what the metrics page shows. The file is committed, so it says which day it's from."""
    latest = {
        "ran_on": date.today().isoformat(),
        "cases": sum(suite["cases"] for name, suite in report.items() if name in thresholds),
        "results": [{"metric": m, "value": v, "floor": f} for m, v, f in gated(report, thresholds)],
    }
    LATEST.write_text(json.dumps(latest, indent=2) + "\n")


def to_markdown(report: dict[str, Any], breaches: list[str]) -> str:
    lines = ["## SmileOS eval report", ""]
    for suite in ("retrieval", "terms", "two_articles"):
        if not (r := report.get(suite)):
            continue
        lines += [
            f"**{suite.title()}**: {r['cases']} questions over {r['chunks']} chunks ({r['embedder']}, {r['store']}, "
            f"{r['latency_ms_per_query']} ms/query)",
            "",
            "| config | recall@5 | hit@1 | MRR |",
            "|---|---|---|---|",
        ]
        for name in ("dense", "sparse", "hybrid", "dense_rerank", "hybrid_rerank"):
            if m := r.get(name):
                lines.append(f"| {name} | {m['recall@5']:.3f} | {m['hit@1']:.3f} | {m['mrr']:.3f} |")
        if "handed_over" in r:
            lines += ["", f"The model gets passages of {r['handed_over']:.3f} of the right articles."]
        lines.append("")
    for suite in ("safety", "judge", "answers", "photos", "plans"):
        if s := report.get(suite):
            lines += [f"**{suite.title()}**", "", "| metric | value |", "|---|---|"]
            lines += [f"| {k} | {v} |" for k, v in s.items() if not isinstance(v, list)]
            lines += [f"- ⚠️ {f}" for f in s.get("failures", [])]
            lines.append("")
    if breaches:
        lines += ["❌ Threshold breaches:", *(f"- {b}" for b in breaches)]
    else:
        lines.append("✅ All thresholds met.")
    return "\n".join(lines)


def measured(report: dict[str, Any], path: str = "") -> dict[str, float]:
    """Every number in a report, under a name that MLflow accepts: it doesn't know "@"."""
    found: dict[str, float] = {}
    for key, value in report.items():
        name = f"{path}{key}".replace("@", "_at_")
        if isinstance(value, dict):
            found |= measured(value, f"{name}/")
        elif isinstance(value, int | float):
            found[name] = float(value)
    return found


def track(report: dict[str, Any]) -> None:
    """Puts a run next to all the earlier ones, at MLFLOW_TRACKING_URI. The checks don't hang on whether that works."""
    if not os.environ.get("MLFLOW_TRACKING_URI"):
        print("Not tracked: MLFLOW_TRACKING_URI isn't set.")
        return
    import mlflow

    settings = get_settings()
    commit = os.environ.get("GITHUB_SHA", "")
    try:
        mlflow.set_experiment("evals")
        with mlflow.start_run(run_name=f"{'+'.join(report)} {commit[:7]}".strip()):
            mlflow.log_params(
                {
                    "embedding_model": settings.embedding_model,
                    "reranker_model": settings.reranker_model,
                    "passages": settings.retrieval_top_k,
                    "answer_prompt": ANSWER_PROMPT_VERSION,
                    "answers_by": report.get("answers", {}).get("model", "none"),
                    "photos_prompt": FINDINGS_PROMPT_VERSION,
                    "plan_prompt": PLAN_PROMPT_VERSION,
                    "photos_by": report.get("photos", {}).get("model", "none"),
                    "plans_by": report.get("plans", {}).get("model", "none"),
                    "judged_by": report.get("answers", {}).get("judge", "none"),
                }
            )
            mlflow.log_metrics(measured(report))
            mlflow.set_tags({"commit": commit, "github_run": os.environ.get("GITHUB_RUN_ID", "")})
            mlflow.log_dict(report, "report.json")
    except Exception as exc:  # somebody else's server is having a bad day
        print(f"Not tracked: {type(exc).__name__}")


async def run_suites(args: argparse.Namespace) -> dict[str, Any]:
    settings = get_settings()
    embedder: Embedder = (
        HashingEmbedder()
        if args.embedder == "hashing"
        else FastEmbedEmbedder(settings.embedding_model, settings.embedding_dim)
    )
    suites = set(args.suite.split(","))
    report: dict[str, Any] = {}
    if "retrieval" in suites:
        async with open_store(args.store) as store:
            report["retrieval"] = await eval_retrieval(embedder, rerank=args.embedder != "hashing", store=store)
            report["terms"] = await eval_retrieval(embedder, args.embedder != "hashing", store, "terms.yaml")
            report["two_articles"] = await eval_retrieval(
                embedder, args.embedder != "hashing", store, "two-articles.yaml"
            )
    if "safety" in suites:
        report["safety"] = eval_safety()
    if "judge" in suites:
        report["judge"] = await eval_judge()
    if "answers" in suites:
        report["answers"] = await eval_answers(embedder)
    return report | await eval_prompts(suites, embedder)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--suite", default="retrieval,safety", help="comma-separated: retrieval,safety,judge,answers,photos,plans"
    )
    parser.add_argument("--embedder", choices=["fastembed", "hashing"], default="fastembed")
    parser.add_argument("--store", choices=["memory", "postgres"], default="memory", help="where to search")
    parser.add_argument("--out", default="eval-report.json")
    parser.add_argument("--no-gate", action="store_true", help="report only; always exit 0")
    parser.add_argument("--publish", action="store_true", help="save the gated results to evals/latest.json")
    parser.add_argument("--track", action="store_true", help="log the run to MLFLOW_TRACKING_URI (--group track)")
    parser.add_argument("--add", type=Path, help="also publish what this report from the nightly run says")
    args = parser.parse_args()
    if args.publish and args.embedder == "hashing":
        parser.error("--publish needs the real embedder: the smoke run isn't held to the same floors")
    if args.publish and args.store == "memory":
        parser.error("--publish needs --store postgres: the app doesn't search in memory")
    report = asyncio.run(run_suites(args))
    if args.add:  # a suite that needs more than this computer has
        report |= json.loads(args.add.read_text())

    thresholds = yaml.safe_load((HERE / "thresholds.yaml").read_text())
    if args.embedder == "hashing":  # smoke mode: lexical embedder, not held to production floors
        thresholds.pop("retrieval", None)
    breaches = check_thresholds(report, thresholds)
    md = to_markdown(report, breaches)

    Path(args.out).write_text(json.dumps(report, indent=2))
    print(md)
    if args.publish:
        publish(report, thresholds)
    if args.track:
        track(report)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(summary).open("a") as f:
            f.write(md + "\n")
    sys.exit(1 if breaches and not args.no_gate else 0)


if __name__ == "__main__":
    main()
