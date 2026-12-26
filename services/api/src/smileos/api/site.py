"""The page, from the same address as the API. Only where SITE_DIR says so: elsewhere nginx or Vercel does it."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope


class _Site(StaticFiles):
    def __init__(self, folder: Path) -> None:
        super().__init__(directory=folder, html=True)
        # The same file that Vercel goes by, so the page is guarded the same way in both places.
        rules = json.loads((folder / "vercel.json").read_text())["headers"][0]["headers"]
        self._headers = {rule["key"]: rule["value"] for rule in rules}

    async def get_response(self, path: str, scope: Scope) -> Response:
        built = path.startswith("assets/")
        try:
            response = await super().get_response("index.html" if path == "vercel.json" else path, scope)
        except HTTPException as exc:
            if exc.status_code != 404 or built or path.startswith("api/"):
                raise
            response = await super().get_response("index.html", scope)
        response.headers.update(self._headers)
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if built else "no-cache"
        return response


def serve_site(app: FastAPI, folder: Path) -> None:
    """After every route of the API, because it takes whatever is left."""
    app.mount("/", GZipMiddleware(_Site(folder)))
