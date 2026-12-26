"""The whole API with stand-in models, for `tests/fuzz.py` and `tests/test_drills.py`. Limits per hour are off, or a fuzzer would only ever get to see those."""

import asyncio
import os
from importlib import import_module
from typing import Any

from smileos.agents.care_plan import PlanDraft
from smileos.api.deps import RateLimiter
from smileos.container import Container
from smileos.core.config import get_settings
from smileos.main import create_app
from smileos.rag.models import HashingEmbedder
from tests.conftest import FakeChatModel, make_findings
from tests.test_painting import FakePainter

_PLAN = {
    "steps": [{"code": "WHITEN_OFFICE", "quantity": 1, "rationale": "Yellowing.", "citations": [1]}],
    "patient_summary": "Draft pending your dentist's review.",
}


def _stand_in() -> FakeChatModel:
    findings = make_findings(("discoloration", "moderate", 0.8), ("chipped_or_worn", "mild", 0.6))
    if seconds := os.environ.get("MODEL_TAKES"):
        original = FakeChatModel.structured

        async def slow(self: FakeChatModel, *args: Any, **kwargs: Any) -> Any:
            await asyncio.sleep(float(seconds))
            return await original(self, *args, **kwargs)

        FakeChatModel.structured = slow  # type: ignore[method-assign]
    return FakeChatModel(responses={"Findings": findings, "PlanDraft": PlanDraft.model_validate(_PLAN)})


settings = get_settings()
app = create_app(
    settings,
    container_factory=lambda: Container.open(
        settings, embedder=HashingEmbedder(), reranker=None, llm=_stand_in(), painter=FakePainter()
    ),
)
for name in ("chat", "models", "painting", "relay", "scans"):
    for limit in vars(import_module(f"smileos.api.routes.{name}")).values():
        if isinstance(limit, RateLimiter):
            limit.limit = 10**9
