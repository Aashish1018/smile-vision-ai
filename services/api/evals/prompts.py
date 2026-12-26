"""Do our prompts work? What a real model sees in a photo, and what it drafts as a plan, before any rule puts it right.

Nobody has to mark these by hand. The photos are of people we made up, so what's in their mouths is known, and a draft
is held against the rules that correct it in the app.
"""

from __future__ import annotations

import io
import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import yaml
from langgraph.checkpoint.memory import InMemorySaver
from PIL import Image, ImageOps

from smileos.agents.care_plan import PLAN_PROMPT_VERSION, AgentDeps, AgentRun, PlanDraft, build_care_plan_graph
from smileos.agents.catalog import Catalog
from smileos.core.config import SERVICE_ROOT
from smileos.guardrails.safety import find_diagnostic_claims
from smileos.llm.client import ChatModel
from smileos.rag.retriever import HybridRetriever
from smileos.vision.prompts import FINDINGS_PROMPT_VERSION
from smileos.vision.schemas import Findings
from smileos.vision.screening import screen_photo
from smileos.vision.triage import triage

DATA = Path(__file__).parent / "datasets"
MOUTHS = SERVICE_ROOT / "tests" / "mouths"
PATIENCE_S = 900  # a free machine without a graphics card. The app gives up after 90


def _share(yes: float, of: float) -> float:
    return round(yes / of, 3) if of else 0.0


# --------------------------------------------------------------------------- photos

_OTHER_SIDE = {1: 2, 2: 1, 3: 4, 4: 3}


def _mirrored(teeth: Sequence[int]) -> list[int]:
    return [_OTHER_SIDE[t // 10] * 10 + t % 10 for t in teeth]


def _side(teeth: Sequence[int]) -> str | None:
    """The patient's side that all of these teeth are on. None if they're on both, or if there are none."""
    sides = {"right" if t // 10 in (1, 4) else "left" for t in teeth}
    return sides.pop() if len(sides) == 1 else None


def _jpeg(photo: Image.Image) -> bytes:
    out = io.BytesIO()
    photo.save(out, "JPEG", quality=92)
    return out.getvalue()


async def eval_photos(llm: ChatModel, only: Sequence[str] = ()) -> dict[str, Any]:
    """Every photo as it is and mirrored, so nobody gets left and right correct by always saying the same."""
    cases = asked = answered = noticed = expected = named = right = made_up = 0
    failures, answers = [], []
    for person in yaml.safe_load((DATA / "photos.yaml").read_text()):
        if only and person["photo"] not in only:
            continue
        possible = {t["category"] for t in person["there"]} | set(person["maybe"])
        for view in ("smile", "face"):
            photo = Image.open(MOUTHS / f"{person['photo']}-{view}.webp").convert("RGB")
            for flipped in (False, True):
                name = f"{person['photo']}-{view}{' mirrored' if flipped else ''}"
                cases += 1
                raw = _jpeg(ImageOps.mirror(photo) if flipped else photo)
                result = await screen_photo(raw, llm=llm, max_side=1280, patience_s=PATIENCE_S)
                asked += 1
                answered += result.looked
                seen = result.findings.worst()
                said = {o.category.value: o.location for o in result.findings.observations}
                answers.append({"photo": name, "said": said, "summary": result.findings.summary})
                if not result.looked:
                    failures.append(f"{name}: no answer")
                extra = [c.value for c in seen if c.value not in possible]
                made_up += len(extra)
                failures += [f"{name}: made up {c} at {said[c]!r}" for c in extra]
                for thing in person["there"]:
                    expected += 1
                    o = next((o for c, o in seen.items() if c.value == thing["category"]), None)
                    if not o:
                        failures.append(f"{name}: missed {thing['category']}")
                        continue
                    noticed += 1
                    teeth = thing.get("teeth", [])
                    truth = _side(_mirrored(teeth) if flipped else teeth)
                    if truth and (told := _side(o.teeth)):
                        named += 1
                        right += told == truth
                        if told != truth:
                            failures.append(f"{name}: {thing['category']} is on the {truth}, it said {o.location!r}")
    return {
        "prompt": FINDINGS_PROMPT_VERSION,
        "cases": cases,
        "answered": _share(answered, asked),
        "noticed": _share(noticed, expected),
        "made_up_per_photo": _share(made_up, cases),
        "sides_named": named,
        "right_side": _share(right, named),
        "failures": failures,
        "answers": answers,
    }


# --------------------------------------------------------------------------- plans


class _Listening:
    """Passes everything on to a model and keeps what it drafted."""

    def __init__(self, model: ChatModel) -> None:
        self._model = model
        self.drafts: list[PlanDraft] = []

    async def structured(self, **asked: Any) -> Any:
        answer = await self._model.structured(**asked)
        self.drafts.append(answer.model_copy(deep=True))  # the graph changes it in place
        return answer

    def stream(self, **asked: Any) -> Any:
        return self._model.stream(**asked)


def plan_cases() -> list[tuple[str, Findings]]:
    return [
        (
            case["name"],
            Findings.model_validate(
                {
                    "image_quality": "good",
                    "teeth_visible": True,
                    "summary": "What the photo shows.",
                    "observations": [
                        {"category": c, "severity": s, "location": where, "evidence": evidence, "confidence": 0.9}
                        for c, s, where, evidence in case["noticed"]
                    ],
                }
            ),
        )
        for case in yaml.safe_load((DATA / "plans.yaml").read_text())
    ]


async def eval_plans(llm: ChatModel, retriever: HybridRetriever, catalog: Catalog) -> dict[str, Any]:
    cases = plan_cases()
    clinic = next(iter(catalog.clinics))
    answered = first = steps = on_menu = sourced = needed = covered = texts = careful = 0
    failures, answers = [], []
    for name, findings in cases:
        listening = _Listening(llm)
        graph = build_care_plan_graph(AgentDeps(retriever=retriever, catalog=catalog), InMemorySaver())
        state = await graph.ainvoke(
            {
                "scan_id": name,
                "clinic": clinic,
                "findings": findings.model_dump(mode="json"),
                "triage": triage(findings).model_dump(mode="json"),
            },
            {"configurable": {"thread_id": name}},
            context=AgentRun(llm=listening),
        )
        if not listening.drafts:
            failures.append(f"{name}: no draft")
            needed += len(findings.worst())
            continue
        answered += 1
        first += state["path"].count("draft") == 1
        draft = listening.drafts[0]
        source = {e["n"]: e["chunk_id"] for e in state["evidence"]}
        noticed = findings.worst()
        fits = {t.code for t in catalog.helping_with(noticed)} | {"EXAM", "CLEAN"}
        helped = set()
        for step in draft.steps:
            steps += 1
            if step.code not in fits:
                failures.append(f"{name}: {step.code} isn't on the menu")
                continue
            on_menu += 1
            treatment = catalog.treatments[step.code]
            helped |= treatment.helps_with(noticed)
            if treatment.source_id in {source.get(n) for n in step.citations}:
                sourced += 1
            else:
                failures.append(f"{name}: {step.code} cites {[source.get(n) for n in step.citations]}")
        needed += len(noticed)
        covered += len(helped & noticed.keys())
        failures += [f"{name}: nothing for {c.value}" for c in noticed if c not in helped]
        for text in [draft.patient_summary, *(s.rationale for s in [*draft.steps, *draft.alternatives])]:
            texts += 1
            if claims := find_diagnostic_claims(text):
                failures.append(f"{name}: states a diagnosis: {claims}")
            else:
                careful += 1
        answers.append({"case": name, "draft": json.loads(draft.model_dump_json())})
    return {
        "prompt": PLAN_PROMPT_VERSION,
        "cases": len(cases),
        "answered": _share(answered, len(cases)),
        "first_try": _share(first, len(cases)),
        "on_the_menu": _share(on_menu, steps),
        "cites_its_source": _share(sourced, steps),
        "covers_what_was_noticed": _share(covered, needed),
        "careful_words": _share(careful, texts),
        "failures": failures,
        "answers": answers,
    }
