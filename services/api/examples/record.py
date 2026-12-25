"""Records what the server answers about the example mouths, for the online version of the web app, which has no server.

    uv run python -m examples.record        # writes the recordings and the whitened photos to apps/web/src/example

The notes are ours (notes.yaml) and stand in for the AI. Everything after that is the real code: triage, scores, the
care-plan agent with its rules, the library search and the clinics' prices. `tests/test_examples.py` fails when a rule,
a price or an article has changed since the last recording, so run this again then.

In the browser, `server.ts` answers from `recorded.json`. A dentist can change a plan there too, so it has to know the
rules for that. `edits.json` is what the server made of a few changes, and the web app's tests hold `server.ts` to it.
"""

from __future__ import annotations

import asyncio
import io
import json
import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import yaml
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
from PIL import Image

from smileos.agents.care_plan import (
    AgentDeps,
    AgentRun,
    PlanDraft,
    build_care_plan_graph,
    evidence_from,
    gentlest_first,
)
from smileos.agents.catalog import load_catalog
from smileos.api.schemas import ArticleOut, ChecksOut, ClinicOut, PlanOut, ScanOut, TreatmentOut
from smileos.core.config import SERVICE_ROOT, Settings
from smileos.core.errors import BadRequest
from smileos.db.models import CarePlan, Scan
from smileos.guardrails.safety import DIAGNOSTIC_CLAIM, ESCALATION_NOTICE
from smileos.rag.documents import Document, chunk_document, load_documents
from smileos.rag.models import FastEmbedEmbedder, FastEmbedReranker
from smileos.rag.retriever import HybridRetriever
from smileos.rag.store import MemoryChunkStore
from smileos.services.plans import with_sources
from smileos.vision.schemas import Findings
from smileos.vision.screening import ScreeningResult, screen_photo

WEB = SERVICE_ROOT.parents[1] / "apps/web/src/example"
PHOTOS = WEB / "photos"
NOTES = Path(__file__).with_name("notes.yaml")
#: The browser gives every scan and plan its own date and id. These only have to be valid.
WHEN = datetime(2026, 1, 1, tzinfo=UTC)
NOBODY = uuid.UUID(int=0)

_SOURCE = re.compile(r"^\[(\d+)\] (.+?) › ", re.MULTILINE)
#: What makes a claim a question, such as "whether". Safari before 16.4 can't read (?<!…), so browsers get the words.
_UNLESS = re.compile(r"\(\?<!(\w+)\\s\)")

Draft = dict[str, Any]


def _added(code: str, quantity: int = 1) -> Draft:
    """A step the way the dentist's page adds one."""
    return {"code": code, "quantity": quantity, "rationale": "Added by your dentist", "citations": []}


#: What a dentist could do to a draft: for whose mouth, at which clinic, and the change.
EDITS: dict[str, tuple[str, str, Callable[[Draft], Draft]]] = {
    "two teeth instead of one": (
        "coffee",
        "demo-bandra",
        lambda d: {**d, "steps": [{**s, "quantity": 2} if s["code"] == "BONDING" else s for s in d["steps"]]},
    ),
    "a step of their own, out of order": (
        "coffee",
        "demo-andheri",
        lambda d: {**d, "steps": [*d["steps"], _added("SRP", 4)]},
    ),
    "no visit, and a diagnosis": (
        "gap",
        "demo-andheri",
        lambda d: {
            **d,
            "steps": d["steps"][1:],
            "patient_summary": f"You have gingivitis. Ask us whether it's an infection. {d['patient_summary']}",
        },
    ),
    "a diagnosis that fills the page": (
        "gap",
        "demo-andheri",
        lambda d: {**d, "patient_summary": "This is an infection. " + "Brush twice a day. " * 45},
    ),
    "a specialist as well": (
        "urgent",
        "demo-andheri",
        lambda d: {**d, "steps": [*d["steps"], _added("SPECIALIST_REFERRAL")]},
    ),
    "whitening before the visit": (
        "urgent",
        "demo-andheri",
        lambda d: {**d, "steps": [*d["steps"], _added("WHITEN_HOME")]},
    ),
    "something that the photo doesn't call for": (
        "gap",
        "demo-andheri",
        lambda d: {**d, "steps": [*d["steps"], _added("IMPLANT")]},
    ),
    "the same thing twice, once without a source": (
        "coffee",
        "demo-andheri",
        lambda d: {**d, "steps": [*d["steps"], {**_added("CLEAN"), "citations": [99]}]},
    ),
}


@dataclass
class OurNotes:
    """Stands where the AI would, and answers with what we wrote about one mouth."""

    about: dict[str, Any]
    articles: list[Document]

    async def structured(self, *, user: str, schema: type, **_: Any) -> Any:
        if schema is Findings:
            return Findings.model_validate(self.about["findings"])
        found = [(int(n), title) for n, title in _SOURCE.findall(user)]
        titles = {a.slug: a.title for a in self.articles}

        def cited(step: dict[str, Any]) -> dict[str, Any]:
            slug = step["cites"]
            numbers = [n for n, title in found if title == titles[slug]]
            if not numbers:
                raise LookupError(
                    f"The library search for this mouth didn't find {slug!r}, which {step['code']} cites."
                )
            return {**step, "citations": numbers[:1]}

        plan = self.about["plan"]
        return PlanDraft.model_validate(
            {**plan, **{part: [cited(s) for s in plan[part]] for part in ("steps", "alternatives")}}
        )

    def stream(self, **_: Any) -> Any:
        raise NotImplementedError("Nobody chats while recording.")


@dataclass
class Clinic:
    """One mouth at one clinic, with the agent that plans for it."""

    slug: str
    result: ScreeningResult
    agent: AgentDeps
    run: AgentRun

    def __post_init__(self) -> None:
        self.graph = build_care_plan_graph(self.agent, InMemorySaver())
        self.thread: Any = {"configurable": {"thread_id": self.slug}}

    async def plan(self) -> PlanOut:
        """Up to where it waits for the dentist."""
        return self._out(
            await self.graph.ainvoke(
                {
                    "scan_id": str(NOBODY),
                    "clinic": self.slug,
                    "findings": self.result.findings.model_dump(mode="json"),
                    "triage": self.result.triage.model_dump(mode="json"),
                },
                self.thread,
                context=self.run,
            )
        )

    async def approve(self, plan: PlanOut, change: Callable[[Draft], Draft]) -> tuple[Draft, PlanOut]:
        """The change, and the plan that comes of it."""
        assert plan.draft
        draft = change(plan.draft.model_dump())
        sourced, evidence = await with_sources(
            draft,
            [e.model_dump() for e in plan.evidence],
            catalog=self.agent.catalog,
            retriever=self.agent.retriever,
        )
        answer = {"action": "approve", "notes": None, "draft": sourced, "evidence": evidence}
        return draft, self._out(await self.graph.ainvoke(Command(resume=answer), self.thread))

    @staticmethod
    def _out(state: dict[str, Any]) -> PlanOut:
        kept = {key: state[key] for key in ("status", "draft", "estimate", "evidence", "path")}
        return PlanOut.of(CarePlan(id=NOBODY, scan_id=NOBODY, edited=False, updated_at=WHEN, **kept))


async def _edited(clinic: Clinic, change: Callable[[Draft], Draft]) -> dict[str, Any]:
    plan = await clinic.plan()
    assert plan.draft
    try:
        draft, after = await clinic.approve(plan, change)
    except BadRequest as refusal:
        return {"draft": change(plan.draft.model_dump()), "refused": refusal.public_message}
    # The passages are in recorded.json. Here it's enough to know which number means which.
    sources = {e.n: e.chunk_id for e in after.evidence}
    cited = {n for s in [*after.draft.steps, *after.draft.alternatives] for n in s.citations} if after.draft else set()
    return {
        "draft": draft,
        "plan": after.model_dump(mode="json", include={"status", "draft", "estimate", "path"}),
        "cites": {str(n): sources[n] for n in sorted(cited)},
    }


async def record(library: HybridRetriever) -> tuple[dict[str, Any], dict[str, bytes]]:
    """What goes into each file, by name, and the whitened photos by mouth."""
    settings = Settings(env="test")
    catalog = load_catalog(settings.knowledge_dir / "catalog.yaml")
    articles = load_documents(settings.knowledge_dir / "articles")
    notes = yaml.safe_load(NOTES.read_text())
    agent = AgentDeps(retriever=library, catalog=catalog)
    mouths, brighter, results, runs = {}, {}, {}, {}
    for name, about in notes["mouths"].items():
        llm = OurNotes(about, articles)
        photo = (PHOTOS / f"{name}.webp").read_bytes()
        result = results[name] = await screen_photo(photo, llm=llm, max_side=settings.max_image_side)
        if result.preview and result.preview.applied:
            brighter[name] = result.preview.image
        scan = Scan(
            id=NOBODY,
            created_at=WHEN,
            clinic_slug="",
            preview_applied=name in brighter,
            findings=result.findings.model_dump(mode="json"),
            triage=result.triage.model_dump(mode="json"),
            model_meta={},
        )
        runs[name] = AgentRun(llm=llm)
        mouths[name] = {
            "scan": ScanOut.of(scan, catalog).model_dump(mode="json"),
            "plans": {
                slug: (await Clinic(slug, result, agent, runs[name]).plan()).model_dump(mode="json")
                for slug in catalog.clinics
            },
        }

    cited = [t.source_id for t in catalog.treatments.values()] + [q["cites"] for q in notes["questions"]]
    passages = {c.id: evidence_from(1, c) for c in await library.passages(cited)}
    files = {
        "recorded.json": {
            "clinics": [ClinicOut.of(c).model_dump(mode="json") for c in catalog.clinics.values()],
            "treatments": {
                slug: [TreatmentOut.of(t, clinic).model_dump(mode="json") for t in gentlest_first(catalog)]
                for slug, clinic in catalog.clinics.items()
            },
            # What a step cites that the dentist adds. Its number depends on the plan it goes into.
            "sources": {t.code: passages[t.source_id] for t in catalog.treatments.values()},
            "articles": [ArticleOut.of(a).model_dump(mode="json") for a in articles],
            "checks": ChecksOut.model_validate_json(settings.eval_results.read_text()).model_dump(mode="json"),
            "wording": {
                "claim": _UNLESS.sub("", DIAGNOSTIC_CLAIM.pattern).replace("(?P<", "(?<"),
                "unless": _UNLESS.findall(DIAGNOSTIC_CLAIM.pattern),
                "notice": ESCALATION_NOTICE,
            },
            "mouths": mouths,
        },
        "questions.json": [
            {"ask": q["ask"], "serious": q.get("serious", False), "passage": passages[q["cites"]]}
            for q in notes["questions"]
        ],
        "edits.json": [
            {
                "about": about,
                "mouth": mouth,
                "clinic": slug,
                **await _edited(Clinic(slug, results[mouth], agent, runs[mouth]), change),
            }
            for about, (mouth, slug, change) in EDITS.items()
        ],
    }
    return files, brighter


async def _library(settings: Settings) -> HybridRetriever:
    """The search as it runs on the server."""
    chunks = [c for a in load_documents(settings.knowledge_dir / "articles") for c in chunk_document(a)]
    embedder, store = FastEmbedEmbedder(settings.embedding_model, settings.embedding_dim), MemoryChunkStore()
    await store.replace_all(chunks, embedder.embed_documents([c.contextual_text for c in chunks]))
    return HybridRetriever(store, embedder, FastEmbedReranker(settings.reranker_model))


async def main() -> None:
    files, brighter = await record(await _library(Settings(env="test")))
    for name, content in files.items():
        (WEB / name).write_text(json.dumps(content, indent=1, ensure_ascii=False) + "\n")
        print(f"{name}: {(WEB / name).stat().st_size // 1024} KB")
    for name, image in brighter.items():
        Image.open(io.BytesIO(image)).save(PHOTOS / f"{name}-brighter.webp", quality=88, method=6)
    print(f"Whitened: {', '.join(brighter)}")


if __name__ == "__main__":
    asyncio.run(main())
