"""SmileOS as an MCP server, so any MCP client (Claude Desktop, IDE agents, internal tools) can
use the clinic copilot.

Tools reuse the same services as the REST API. The server acts for one configured clinic
(`SMILEOS_MCP_CLINIC`), so it only sees that clinic's data. It can read, and it can't approve: only a
signed-in dentist reviews a plan, in the web app. HTTP mode has no sign-in, so it listens on this
machine only.

    uv run smileos-mcp                 # stdio (Claude Desktop, MCP Inspector)
    uv run smileos-mcp --http          # streamable HTTP on :8765
"""

from __future__ import annotations

import os
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, cast

from mcp.server.mcpserver import Context, MCPServer

from smileos.api.schemas import ScanOut
from smileos.container import Container
from smileos.core.config import get_settings
from smileos.core.security import Principal
from smileos.services import plans


@asynccontextmanager
async def lifespan(_: MCPServer) -> AsyncIterator[Container]:
    async with Container.open(get_settings()) as container:
        yield container


mcp = MCPServer(
    name="smileos",
    instructions=(
        "Dental clinic copilot. Search the patient-education knowledge base, look up treatment costs, "
        "and read the care plans waiting for a dentist. You cannot approve or reject a plan: a dentist does that in "
        "the web app. Findings are AI screening output, never diagnoses."
    ),
    lifespan=lifespan,
)


def _container(ctx: Context) -> Container:
    return cast(Container, ctx.request_context.lifespan_context)


def _agent() -> Principal:
    clinic = os.environ.get("SMILEOS_MCP_CLINIC", "demo-andheri")
    return Principal(sub=f"mcp:{clinic}", role="dentist", clinic=clinic, is_agent=True)


@mcp.tool()
async def search_knowledge(ctx: Context, query: str, k: int = 5) -> list[dict[str, Any]]:
    """Hybrid search (vector + keyword, reranked) over the dental knowledge base. Returns cited passages."""
    hits = await _container(ctx).retriever.retrieve(query, k=min(k, 10))
    return [
        {"chunk_id": h.chunk.id, "title": h.chunk.doc_title, "section": h.chunk.heading, "text": h.chunk.text}
        for h in hits
    ]


@mcp.tool()
async def list_treatments(ctx: Context) -> list[dict[str, Any]]:
    """The treatment catalog: codes, what each addresses, typical duration."""
    return [t.model_dump(mode="json") for t in _container(ctx).catalog.treatments.values()]


@mcp.tool()
async def estimate_cost(ctx: Context, items: list[dict[str, Any]]) -> dict[str, Any]:
    """Estimate cost at this clinic. `items` is a list of {"code": str, "quantity": int}."""
    c = _container(ctx)
    return c.catalog.estimate(
        _agent().clinic or "", [(i["code"], int(i.get("quantity", 1))) for i in items]
    ).model_dump()


@mcp.tool()
async def pending_reviews(ctx: Context) -> list[dict[str, Any]]:
    """Care plans waiting for the dentist's approval, with the screening findings that led to them."""
    out = []
    for p in await plans.pending_reviews(_container(ctx), _agent()):
        scan = p.scan
        scan.plan = p
        out.append(ScanOut.of(scan, _container(ctx).catalog).model_dump(mode="json"))
    return out


def main() -> None:
    if "--http" in sys.argv:
        mcp.run(transport="streamable-http", host="127.0.0.1", port=8765)
    else:
        mcp.run()
