"""Who paints: a model somewhere else, paid with the key of the person who asks for it.

The key comes with the request, goes to its owner's provider and nowhere else. It isn't kept, and never logged.
"""

from __future__ import annotations

import base64
import time
from typing import Any, Protocol

import httpx2
from pydantic import SecretStr

from smileos.core.errors import AppError
from smileos.core.logging import log
from smileos.llm.faults import Fault, YourAIFailed, fault_in, fault_of, said

WHO = "Google"
#: What to do about it when it's about painting, where there's no other model to pick.
_SAYS = {
    Fault.CREDIT: "There's no credit left for this key. Add some, or switch billing on, in Google AI Studio.",
    Fault.LIMIT: "That's all Google paints with this key for now. A free key can't paint, others can later.",
    Fault.SLOW: "Google took too long. It may charge for this one all the same.",
    Fault.BUSY: "Google is too busy right now, so try again in a minute.",
    Fault.MODEL: "Google doesn't have this painter any more. That's for us to fix, so trying again won't help.",
    Fault.UNABLE: "Google didn't understand us. That's for us to fix, so trying again won't help.",
}


class NothingPainted(AppError):
    status_code = 502
    code = "nothing_painted"
    public_message = "Google didn't paint this photo. Another photo often works"


class Painter(Protocol):
    async def paint(self, *, photo: bytes, mask: bytes, words: str, key: SecretStr) -> bytes:
        """The photo with something else where the mask is white. Both are PNGs of the same size."""
        ...


#: What Google says when it wouldn't show the picture, or didn't make one.
_BLOCKED = {"safety", "spii", "blocklist", "prohibited_content", "content_blocked", "no_image", "recitation"}


class GeminiPainter:
    """Google's picture model, the one that takes a mask. https://aistudio.google.com/docs/image-generation"""

    MODEL = "gemini-nano-banana-3"
    URL = "https://generativelanguage.googleapis.com/v1beta/interactions"

    def __init__(self, http: httpx2.AsyncClient, *, patience_s: float = 120) -> None:
        self._http, self._patience_s = http, patience_s

    async def paint(self, *, photo: bytes, mask: bytes, words: str, key: SecretStr) -> bytes:
        started = time.perf_counter()
        request = {
            "model": self.MODEL,
            "input": [_picture(photo, "base_image"), _picture(mask, "mask"), {"type": "text", "text": words}],
            "response_modalities": ["text", "image"],
            "generation_config": {"thinking_level": "medium"},
            "response_format": {"type": "image", "mime_type": "image/png", "image_size": "1K"},
            "store": False,  # or Google keeps it for 55 days. It still logs it for a while, to look for misuse
        }
        headers = {"x-goog-api-key": key.get_secret_value(), "Api-Revision": "2026-05-20"}
        try:
            answer = await self._http.post(self.URL, headers=headers, json=request, timeout=self._patience_s)
        except httpx2.HTTPError as exc:
            raise _failed(fault_in(exc), exc, key) from None
        try:
            body = answer.json()
        except ValueError:
            body = None
        if not answer.is_success:
            raise _refusal(answer.status_code, body, key)
        told = body if isinstance(body, dict) else {}
        tokens = (told.get("usage") or {}).get("total_tokens")
        ms = int((time.perf_counter() - started) * 1000)
        for step in told.get("steps") or []:
            if step.get("type") != "model_output":
                continue  # what it tried while it was thinking
            for part in step.get("content") or []:
                if part.get("type") == "image" and part.get("data"):
                    log.info("painted", model=self.MODEL, tokens=tokens, ms=ms)
                    return base64.b64decode(part["data"])
        log.warning("nothing_painted", model=self.MODEL, tokens=tokens, ms=ms)
        raise NothingPainted(detail="painting: an answer without a picture")


def _picture(png: bytes, what: str) -> dict[str, Any]:
    return {
        "type": "image",
        "mime_type": "image/png",
        "data": base64.b64encode(png).decode(),
        "annotations": [{"type": "image_metadata", "reference_type": what}],
    }


def _failed(fault: Fault, why: object, key: SecretStr) -> YourAIFailed:
    """Google's own words go to the log, without the key and the photo. A person gets ours."""
    log.warning("painting_failed", fault=fault, said=said(why, key.get_secret_value()))
    return YourAIFailed(fault, WHO, _SAYS.get(fault))


def _refusal(status: int, body: object, key: SecretStr) -> AppError:
    error = body.get("error") if isinstance(body, dict) else None
    code = str(error.get("code", "")) if isinstance(error, dict) else ""
    failed = _failed(Fault.CREDIT if code == "failed_precondition" else fault_of(status, body), body, key)
    # It didn't like the photo, so the key is fine. It's in the log either way.
    return NothingPainted() if code in _BLOCKED or code.startswith("image_") else failed
