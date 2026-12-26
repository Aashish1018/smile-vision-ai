"""Bearer-token verification.

* Supabase projects sign access tokens with asymmetric keys (RS256/ES256) published as a JWKS.
* HS256 covers legacy Supabase projects and the tokens we sign for visitors (`VISITORS`), who have no
  account but a random id in their browser. See docs/adr/0011-visitors-without-accounts.md.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from typing import Any, Literal

import jwt
from pydantic import BaseModel

from smileos.core.config import Settings
from smileos.core.errors import Unauthorized

Role = Literal["patient", "dentist"]
_ASYMMETRIC = {"RS256", "ES256"}


class Principal(BaseModel):
    sub: str
    role: Role = "patient"
    clinic: str | None = None
    # A visitor on the clinic's side sees the scans of this one patient, themselves. None means all of the clinic's.
    only: str | None = None
    # True for software acting on a clinic's behalf, such as the MCP server. It can read and draft,
    # but never confirm: see `require_clinician`.
    is_agent: bool = False


class TokenVerifier:
    def __init__(self, settings: Settings) -> None:
        self._secret = settings.jwt_secret.get_secret_value()
        self._audience = settings.jwt_audience
        self._jwks = jwt.PyJWKClient(settings.jwks_url, cache_keys=True) if settings.jwks_url else None

    async def verify(self, token: str) -> dict[str, Any]:
        try:
            alg = jwt.get_unverified_header(token).get("alg")
            if alg == "HS256":
                key: Any = self._secret
            elif alg in _ASYMMETRIC and self._jwks is not None:
                key = (await asyncio.to_thread(self._jwks.get_signing_key_from_jwt, token)).key
            else:
                raise Unauthorized(detail=f"unsupported alg {alg}")
            return jwt.decode(
                token, key, algorithms=[alg], audience=self._audience, options={"require": ["exp", "sub"]}
            )
        except jwt.PyJWTError as exc:
            raise Unauthorized(detail=str(exc)) from exc

    def visitor_token(self, visitor: str, role: Role, clinic: str | None, *, own: bool, ttl_s: int = 8 * 3600) -> str:
        """For a browser that sent its random id. With `own`, its clinic side is about its own scans only."""
        now = int(time.time())
        claims = {
            "sub": visitor_sub(visitor, role),
            "aud": self._audience,
            "iat": now,
            "exp": now + ttl_s,
            "app_metadata": {
                "smileos_role": role,
                "smileos_clinic": clinic,
                "smileos_only": visitor_sub(visitor, "patient") if own and role == "dentist" else None,
            },
        }
        return jwt.encode(claims, self._secret, algorithm="HS256")


def visitor_sub(visitor: str, role: Role) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"smileos-dev:{role}-{visitor.lower()}@example.com"))
