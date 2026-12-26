"""Composition root: builds every long-lived dependency once per process.

The API (FastAPI lifespan), the MCP server and the CLIs all start from `Container.open()`,
so they share exactly the same wiring.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, Literal

import httpx2
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from smileos.agents.care_plan import AgentDeps, build_care_plan_graph
from smileos.agents.catalog import Catalog, load_catalog
from smileos.core.config import Settings
from smileos.core.logging import log
from smileos.core.security import TokenVerifier
from smileos.db.session import DbUsageRecorder, make_engine, make_sessionmaker
from smileos.llm.client import ChatModel, OpenAICompatChatModel
from smileos.llm.providers import AIs, Choice, own_provider
from smileos.llm.relay import Relay
from smileos.painting.painter import GeminiPainter, Painter
from smileos.rag.documents import Document, chunk_document, load_documents
from smileos.rag.models import Embedder, FastEmbedEmbedder, FastEmbedReranker, Reranker
from smileos.rag.retriever import HybridRetriever
from smileos.rag.store import ChunkStore, PgChunkStore
from smileos.storage.objects import LocalObjectStore, ObjectStore, PgObjectStore


@dataclass
class Container:
    settings: Settings
    engine: AsyncEngine
    sessionmaker: async_sessionmaker[AsyncSession]
    llm: ChatModel  # the server's own, or the one that somebody picked for this request
    ais: AIs
    embedder: Embedder
    store: ChunkStore
    retriever: HybridRetriever
    catalog: Catalog
    articles: list[Document]
    objects: ObjectStore
    verifier: TokenVerifier
    care_plan_graph: Any
    painter: Painter
    relay: Relay
    choice: Choice | None = None

    @classmethod
    @asynccontextmanager
    async def open(
        cls,
        settings: Settings,
        *,
        llm: ChatModel | None = None,
        http: httpx2.AsyncClient | None = None,
        painter: Painter | None = None,
        embedder: Embedder | None = None,
        reranker: Reranker | Literal["default"] | None = "default",
    ) -> AsyncIterator[Container]:
        """Overrides exist for tests: inject a scripted LLM, scripted AI companies or a deterministic embedder."""
        from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

        settings = settings.model_copy(update={"llm_providers": own_provider(settings)})
        engine = make_engine(settings.database_url)
        sm = make_sessionmaker(engine)
        recorder = DbUsageRecorder(sm)
        http = http or httpx2.AsyncClient()
        relay = Relay()
        ais = AIs(settings, recorder, http, relay)
        llm = llm or ais.rationed(OpenAICompatChatModel(settings, recorder, http_client=http))
        embedder = embedder or FastEmbedEmbedder(settings.embedding_model, settings.embedding_dim)
        if reranker == "default":
            reranker = FastEmbedReranker(settings.reranker_model)
        store = PgChunkStore(sm)
        retriever = HybridRetriever(store, embedder, reranker, candidates=settings.retrieval_candidates)
        catalog = load_catalog(settings.knowledge_dir / "catalog.yaml")
        # A pool and not one connection: a database that sleeps when nobody is around hangs up on us.
        connections: AsyncConnectionPool[Any] = AsyncConnectionPool(
            settings.psycopg_url,
            kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
            min_size=0,
            max_size=5,
            max_idle=60,
            check=AsyncConnectionPool.check_connection,
            open=False,
        )
        async with connections:
            checkpointer = AsyncPostgresSaver(connections)
            await checkpointer.setup()
            graph = build_care_plan_graph(AgentDeps(retriever=retriever, catalog=catalog), checkpointer)
            try:
                yield cls(
                    settings=settings,
                    engine=engine,
                    sessionmaker=sm,
                    llm=llm,
                    ais=ais,
                    embedder=embedder,
                    store=store,
                    retriever=retriever,
                    catalog=catalog,
                    articles=load_documents(settings.knowledge_dir / "articles"),
                    objects=PgObjectStore(sm)
                    if settings.photos_in == "database"
                    else LocalObjectStore(settings.data_dir / "objects"),
                    verifier=TokenVerifier(settings),
                    care_plan_graph=graph,
                    painter=painter or GeminiPainter(http),
                    relay=relay,
                )
            finally:
                await http.aclose()
                await engine.dispose()


async def ingest_knowledge(container: Container) -> int:
    chunks = [c for d in container.articles for c in chunk_document(d)]
    embeddings = container.embedder.embed_documents([c.contextual_text for c in chunks])
    await container.store.replace_all(chunks, embeddings)
    log.info("knowledge_ingested", documents=len(container.articles), chunks=len(chunks))
    return len(chunks)
