"""For one decision only: which judge do we keep? Goes away with the losers.

uv run --group judge python -m evals.bakeoff
"""

import asyncio
import json
import sys
import time

from evals.judge import Hhem, Judge, MiniCheck, examine
from evals.run import JUDGE_SYSTEM, Judgement, _load
from smileos.core.config import SERVICE_ROOT, get_settings
from smileos.rag.documents import chunk_document, load_documents


class Qwen:
    """Today's judge, asked the way that it's asked today."""

    name = "today's LLM judge"

    def __init__(self) -> None:
        from smileos.llm.client import OpenAICompatChatModel
        from smileos.observability.usage import MemoryUsageRecorder

        self.llm = OpenAICompatChatModel(get_settings(), MemoryUsageRecorder())

    async def supported(self, claim, passages) -> float:
        sources = "\n\n".join(f"[{n}] {p}" for n, p in enumerate(passages, 1))
        user = f"SOURCES:\n{sources}\n\nQUESTION: Is this right?\n\nANSWER:\n{claim}"
        said = await self.llm.structured(operation="eval.judge", system=JUDGE_SYSTEM, user=user, schema=Judgement)
        return float(said.faithful)


async def main() -> None:
    articles = load_documents(SERVICE_ROOT / "knowledge" / "articles")
    passages = {c.id: c.contextual_text for d in articles for c in chunk_document(d)}
    judges: dict[str, type[Judge]] = {"minicheck": MiniCheck, "hhem": Hhem, "qwen": Qwen}
    result = {}
    for name in sys.argv[1:] or judges:
        started = time.perf_counter()
        result[name] = await examine(judges[name](), _load("claims.yaml"), passages)
        result[name]["seconds"] = round(time.perf_counter() - started, 1)
        print(json.dumps(result[name], indent=2), flush=True)


asyncio.run(main())
