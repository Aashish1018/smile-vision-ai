"""FastAPI application factory. Run with `uvicorn smileos.main:app`."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from smileos.api.deps import AI_HEADERS
from smileos.api.routes import chat, clinic, misc, models, painting, relay, scans
from smileos.api.site import serve_site
from smileos.container import Container, ingest_knowledge
from smileos.core.config import Settings, get_settings
from smileos.core.errors import install_error_handlers
from smileos.core.logging import configure_logging, log
from smileos.observability.tracing import configure_tracing, trace_requests
from smileos.services.scans import forget_old


def create_app(settings: Settings | None = None, container_factory=None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.env != "development")
    configure_tracing(settings)
    container_factory = container_factory or (lambda: Container.open(settings))

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with container_factory() as container:
            if await container.store.count() == 0:
                await ingest_knowledge(container)
            app.state.container = container
            forgotten = await forget_old(container)
            ais = [p.name for p in container.settings.llm_providers]
            log.info("startup_complete", env=settings.env, providers=ais, forgotten_scans=forgotten)
            yield

    app = FastAPI(
        title="SmileOS API",
        version="0.1.0",
        summary="AI screening, grounded patient education and dentist-reviewed care plans.",
        lifespan=lifespan,
        # Its own traces and logs hold the whole address and an exception's words. `trace_requests` does without.
        telemetry={"tracing": False, "metrics": False, "logs": False, "auto_configure": False},
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", *AI_HEADERS],
        max_age=600,
    )

    trace_requests(app)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex
        structlog.contextvars.bind_contextvars(request_id=request_id)
        try:
            response = await call_next(request)
        finally:
            structlog.contextvars.clear_contextvars()
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Frame-Options"] = "DENY"
        return response

    install_error_handlers(app)
    for r in (misc.router, models.router, relay.router, scans.router, painting.router, clinic.router, chat.router):
        app.include_router(r)
    if settings.site_dir:
        serve_site(app, settings.site_dir)
    return app


app = create_app() if __name__ != "__main__" and get_settings().env != "test" else None
