"""Domain errors and their HTTP mapping. Internal details go to logs, never to clients."""

from __future__ import annotations

import asyncpg
import psycopg
import sqlalchemy.exc
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from smileos.core.logging import log


class AppError(Exception):
    status_code = 500
    code = "internal_error"
    public_message = "Something went wrong. Please try again."

    def __init__(self, public_message: str | None = None, *, detail: str | None = None) -> None:
        super().__init__(detail or public_message or self.public_message)
        if public_message:
            self.public_message = public_message


class BadRequest(AppError):
    status_code = 400
    code = "bad_request"
    public_message = "The request was invalid."


class Unauthorized(AppError):
    status_code = 401
    code = "unauthorized"
    public_message = "Authentication required."


class Forbidden(AppError):
    status_code = 403
    code = "forbidden"
    public_message = "You don't have access to this resource."


class NotFound(AppError):
    status_code = 404
    code = "not_found"
    public_message = "Not found."


class Conflict(AppError):
    status_code = 409
    code = "conflict"
    public_message = "The resource is not in a state that allows this action."


class ModelUnavailable(AppError):
    status_code = 503
    code = "model_unavailable"
    public_message = "The AI model is temporarily unavailable. Please try again shortly."


class EnoughForToday(ModelUnavailable):
    status_code = 429
    code = "enough_for_today"
    public_message = "The free AI has had enough for today. It's back tomorrow, or bring a key of your own."


class DatabaseAway(AppError):
    status_code = 503
    code = "database_away"
    public_message = "We can't reach our records right now. Please try again in a minute."


class Restarting(AppError):
    status_code = 503
    code = "restarting"
    public_message = "SmileOS is being updated. Please try again in a minute."


NO_DATABASE = (
    sqlalchemy.exc.OperationalError,
    sqlalchemy.exc.InterfaceError,
    psycopg.OperationalError,
    asyncpg.PostgresConnectionError,
    asyncpg.CannotConnectNowError,
    ConnectionError,  # nobody is listening. The model clients turn theirs into `ModelUnavailable`
)


def honestly(exc: Exception) -> AppError:
    """What we tell people about it. A plain `AppError` means that nobody expected this."""
    if isinstance(exc, AppError):
        return exc
    return DatabaseAway(detail=type(exc).__name__) if isinstance(exc, NO_DATABASE) else AppError()


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError) -> JSONResponse:
        level = "error" if exc.status_code >= 500 else "info"
        getattr(log, level)("app_error", code=exc.code, path=request.url.path, detail=str(exc))
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": exc.code, "message": exc.public_message}},
        )

    async def _no_database(request: Request, exc: Exception) -> JSONResponse:
        return await _app_error(request, honestly(exc))

    for kind in NO_DATABASE:
        app.add_exception_handler(kind, _no_database)
