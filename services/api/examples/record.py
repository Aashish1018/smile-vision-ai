"""Records what the server answers about treatments, prices and the library, for a web app that has no server.

    uv run python -m examples.record        # writes the recordings to apps/web/src/example

`tests/test_examples.py` fails when a price or an article has changed since the last recording, so run this again then.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import yaml

from smileos.agents.care_plan import evidence_from, gentlest_first
from smileos.agents.catalog import load_catalog
from smileos.api.schemas import ArticleOut, ChecksOut, ClinicOut, TreatmentOut
from smileos.core.config import SERVICE_ROOT, Settings
from smileos.rag.documents import chunk_document, load_documents

WEB = SERVICE_ROOT.parents[1] / "apps/web/src/example"
QUESTIONS = Path(__file__).with_name("questions.yaml")


def record() -> dict[str, Any]:
    """What goes into each file, by name."""
    settings = Settings(env="test")
    catalog = load_catalog(settings.knowledge_dir / "catalog.yaml")
    articles = load_documents(settings.knowledge_dir / "articles")
    passages = {c.id: evidence_from(1, c) for a in articles for c in chunk_document(a)}
    questions = yaml.safe_load(QUESTIONS.read_text())
    return {
        "recorded.json": {
            "clinics": [ClinicOut.of(c).model_dump(mode="json") for c in catalog.clinics.values()],
            "treatments": {
                slug: [TreatmentOut.of(t, catalog, clinic).model_dump(mode="json") for t in gentlest_first(catalog)]
                for slug, clinic in catalog.clinics.items()
            },
            "articles": [ArticleOut.of(a).model_dump(mode="json") for a in articles],
            "checks": ChecksOut.model_validate_json(settings.eval_results.read_text()).model_dump(mode="json"),
        },
        "questions.json": [
            {"ask": q["ask"], "serious": q.get("serious", False), "passage": passages[q["cites"]]} for q in questions
        ],
    }


def main() -> None:
    for name, content in record().items():
        (WEB / name).write_text(json.dumps(content, indent=1, ensure_ascii=False) + "\n")
        print(f"{name}: {(WEB / name).stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
