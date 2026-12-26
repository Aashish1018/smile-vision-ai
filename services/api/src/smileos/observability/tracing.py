"""OpenTelemetry: what took how long, and which step it was. MLflow shows it, but any OTLP/HTTP collector would.

Model calls follow the GenAI conventions (`gen_ai.*`). Spans carry counts, codes and the ids of our own articles. What
somebody typed, showed or was told never goes in, nor does a key: `tests/test_tracing.py` tries to get them in.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from functools import wraps
from inspect import iscoroutinefunction
from typing import Any

from fastapi import FastAPI, Request, Response
from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from smileos.core.config import Settings

tracer = trace.get_tracer("smileos")


@contextmanager
def span(name: str, **attributes: Any) -> Iterator[trace.Span]:
    """One step. Of an exception it keeps the kind, because the words may repeat what a person typed."""
    with tracer.start_as_current_span(
        name, attributes=attributes, record_exception=False, set_status_on_exception=False
    ) as current:
        try:
            yield current
        except Exception as exc:
            failed(current, type(exc).__name__)
            raise


def span_beside(name: str, **attributes: Any) -> trace.Span:
    """For a generator, which something else may close. Nothing becomes a part of it, and somebody has to end it."""
    return tracer.start_span(name, attributes=attributes)


def failed(current: trace.Span, kind: str) -> None:
    current.set_attribute("error.type", kind)
    current.set_status(trace.StatusCode.ERROR)


def traced(name: str, fn: Callable[..., Any]) -> Callable[..., Any]:
    """A step of a graph, in a span of its own."""

    @wraps(fn)
    async def later(*args: Any, **kwargs: Any) -> Any:
        with span(name):
            return await fn(*args, **kwargs)

    @wraps(fn)
    def now(*args: Any, **kwargs: Any) -> Any:
        with span(name):
            return fn(*args, **kwargs)

    return later if iscoroutinefunction(fn) else now


def trace_requests(app: FastAPI) -> None:
    """Everything that a request sets off is one trace. Its name is the route, because a link can hold a sharing token.
    FastAPI's own spans write down the whole address, so `main.py` switches them off."""

    @app.middleware("http")
    async def _traced(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        if not request.url.path.startswith("/api/"):  # the page's own files, and whoever asks whether we're alive
            return await call_next(request)
        with span(request.method) as current:
            try:
                response = await call_next(request)
                current.set_attribute("http.response.status_code", response.status_code)
                return response
            finally:  # the route is only known by now
                route = getattr(request.scope.get("route"), "path", None)
                current.update_name(f"{request.method} {route}" if route else f"{request.method}, no such page")


def configure_tracing(settings: Settings) -> None:
    """Export spans over OTLP/HTTP when an endpoint is configured; otherwise spans are no-ops."""
    if not settings.otel_exporter_otlp_endpoint:
        return
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

    headers = None
    if settings.otel_exporter_otlp_headers:
        headers = dict(pair.split("=", 1) for pair in settings.otel_exporter_otlp_headers.split(",") if "=" in pair)
    provider = TracerProvider(resource=Resource.create({"service.name": "smileos-api"}))
    provider.add_span_processor(
        BatchSpanProcessor(
            OTLPSpanExporter(
                endpoint=f"{settings.otel_exporter_otlp_endpoint.rstrip('/')}/v1/traces",
                headers=headers,
            )
        )
    )
    trace.set_tracer_provider(provider)
