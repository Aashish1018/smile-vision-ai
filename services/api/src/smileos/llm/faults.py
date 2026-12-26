"""What went wrong with an AI, in our own words.

What a company says in an error is never passed on or stored: OpenAI's "Incorrect API key provided" repeats the key.
People get one of these faults. Our own log gets the company's words too, but only through `said`, which takes the key
out.
"""

from __future__ import annotations

import json
import re
from enum import StrEnum
from typing import Any

import httpx2
import openai

from smileos.core.errors import ModelUnavailable


class Fault(StrEnum):
    KEY = "key"  # they don't accept it
    CREDIT = "credit"  # nothing left to pay with
    MODEL = "model"  # they don't have it (any more)
    LIMIT = "limit"  # too many questions for now
    BUSY = "busy"  # too much to do on their side, or something broke there
    AWAY = "away"  # nobody answers at their address
    SLOW = "slow"
    UNABLE = "unable"  # the model can't do what we ask
    ANSWER = "answer"  # it answered, but not in the form we asked for


# Each one says what to do next.
_SAYS = {
    Fault.KEY: "{who} doesn't accept this key. Copy it once more, or make a new one.",
    Fault.CREDIT: "There's no credit left for this key. Add some at {who}, or pick another AI.",
    Fault.MODEL: "{who} doesn't have this model. Pick another one from the list.",
    Fault.LIMIT: "That's all {who} allows for now. Wait a minute and try again, or pick another model.",
    Fault.BUSY: "{who} is too busy right now. Try again in a minute, or pick another model.",
    Fault.AWAY: "We can't reach {who}. Check this computer's internet connection, then try again.",
    Fault.SLOW: "{who} took too long. Try again, or pick a faster model.",
    Fault.UNABLE: "This model can't do what we ask of it. Pick another one from the list.",
    Fault.ANSWER: "This model answered, but not in a way we can use. Try again, or pick another one.",
}
_STATUS = {Fault.KEY: 400, Fault.CREDIT: 402, Fault.MODEL: 400, Fault.LIMIT: 429, Fault.SLOW: 504, Fault.UNABLE: 400}

LOCAL_NAME = "The AI on this computer"
YOURS_NAME = "The AI on your computer"
_SAYS_HERE = {
    Fault.MODEL: "This computer doesn't have this model any more. Pick another one from the list.",
    Fault.AWAY: "The AI on this computer isn't running. Start Ollama, or pick another AI.",
}
_SAYS_YOURS = {
    Fault.MODEL: "Your computer doesn't have this model any more. Pick another one from the list.",
    Fault.AWAY: "This page can't reach the AI on your computer. Start Ollama, keep this page open and try again.",
}
_SAYS_ABOUT = {LOCAL_NAME: _SAYS_HERE, YOURS_NAME: _SAYS_YOURS}


class YourAIFailed(ModelUnavailable):
    """The AI that somebody picked can't be used as it is. They picked it, so they get to know why."""

    def __init__(self, fault: Fault, who: str, says: str | None = None) -> None:
        self.fault = fault
        self.code = f"ai_{fault}"
        self.status_code = _STATUS.get(fault, 503)
        says = says or _SAYS_ABOUT.get(who, {}).get(fault) or _SAYS[fault].format(who=who)
        super().__init__(says, detail=f"{who}: {fault}")


_NO_CREDIT = re.compile(r"insufficient_quota|credit.balance|spend.limit|usage_limit_exceeded|billing_error")
_WRONG_KEY = re.compile(r"api.key")
_NO_MODEL = re.compile(r"model_not_found|not a valid model")


def fault_of(status: int | None, said: Any = None) -> Fault:
    """From an HTTP status and what came with it. Google calls a wrong key a 400, OpenAI an empty account a 429."""
    words = json.dumps(said, default=str).lower()
    if status == 402 or _NO_CREDIT.search(words):
        return Fault.CREDIT
    if "content_policy" in words:
        return Fault.UNABLE
    if status in (401, 403) or (status == 400 and _WRONG_KEY.search(words)):
        return Fault.KEY
    if status == 404 or _NO_MODEL.search(words):
        return Fault.MODEL
    if status in (408, 504):
        return Fault.SLOW
    if status == 429:
        return Fault.LIMIT
    return Fault.UNABLE if status and 400 <= status < 500 else Fault.BUSY


#: All that a request to an AI can end in. The last one is an answer that stops in the middle of its JSON.
ERRORS = (openai.APIError, httpx2.HTTPError, ValueError)


def fault_in(exc: Exception) -> Fault:
    if isinstance(exc, openai.APITimeoutError | httpx2.TimeoutException):
        return Fault.SLOW
    if isinstance(exc, openai.APIConnectionError | httpx2.HTTPError):
        return Fault.AWAY
    if not isinstance(exc, openai.APIError):
        return Fault.BUSY
    body = exc.body
    status = getattr(exc, "status_code", None)
    if status is None and isinstance(body, dict) and isinstance(body.get("code"), int):
        status = body["code"]  # it went wrong in the middle of an answer, so the status came with the words
    return fault_of(status, [body, exc.code, exc.type])


def said(error: object, key: str) -> str:
    """The company's own words, for our log. The key goes, whole or in part, and so does anything as long as a photo."""
    parts = {key[i : i + 6] for i in range(len(key) - 5)} if len(key) > 10 else ()
    words = str(error)[:2_000].split()
    words = ["[key]" if any(p in w for p in parts) else w if len(w) <= 60 else "[...]" for w in words]
    return " ".join(words)[:300]
