"""Roughly what an AI costs, so that nobody pays without knowing it first.

Google, OpenAI and Anthropic don't say so in their lists of models. This table does, from their price pages, and a model
that isn't in it counts as not known. OpenRouter's list has its prices, so those are always today's.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

CHECKED = date(2026, 12, 25)
INR_PER_USD = 92.89  # the European Central Bank's rate of the day before

#: A photo with everything around it, and the answer, in tokens. Gemini 3.8 Flash read 1,554 and wrote 214 to 299. What
#: it thinks on the way is an estimate, first for a short while and then for longer.
READ, WRITTEN, WRITTEN_THINKING = 1_600, 1_000, 3_000


@dataclass(frozen=True, slots=True)
class Price:
    """US dollars for a million tokens. Thinking counts as written."""

    read: float
    written: float

    def inr(self, read: int, written: int) -> float:
        return round((read * self.read + written * self.written) / 1e6 * INR_PER_USD, 4)


_PRICES = {
    # https://ai.google.dev/gemini-api/docs/pricing. 3.8 and 3.6 Flash cost half of this until the end of 2026.
    "gemini-4-carbon": (4, 20),
    "gemini-4-neon": (3, 15),
    "gemini-4-hydrogen": (1.5, 7.5),
    "gemini-helium": (1.5, 7.5),
    "gemini-3.8-flash": (1.5, 7.5),
    "gemini-3.6-flash": (1.5, 7.5),
    "gemini-3.5-flash-lite": (0.3, 2.5),
    "gemini-3.1-flash-lite": (0.25, 1.5),
    "gemini-3.1-pro-preview": (2, 12),
    "gemini-3-flash-preview": (0.5, 3),
    "gemini-2.5-flash-lite": (0.1, 0.4),
    # https://developers.openai.com/api/docs/pricing
    "gpt-6.3-astra": (8, 40),
    "gpt-6.2-astra": (8, 40),
    "gpt-6-astra": (10, 50),
    "gpt-6.2-sol": (2, 10),
    "gpt-6.1-sol": (2, 10),
    "gpt-6-sol": (2, 10),
    "gpt-6.1-terra": (1, 5),
    "gpt-6-luna": (0.1, 0.5),
    "gpt-5.6-sol": (5, 30),
    "gpt-5.6-terra": (2, 12),
    "gpt-5.6-luna": (0.2, 1.2),
    "gpt-5.5": (5, 30),
    "gpt-5.4": (2.5, 15),
    "gpt-5.4-mini": (0.75, 4.5),
    "gpt-5.4-nano": (0.2, 1.25),
    "gpt-5.2": (1.75, 14),
    "gpt-5.1": (1.25, 10),
    "gpt-4.1": (2, 8),
    "gpt-4.1-mini": (0.4, 1.6),
    "gpt-4o": (2.5, 10),
    "gpt-4o-mini": (0.15, 0.6),
    # https://platform.claude.com/docs/en/about-claude/pricing
    "claude-fable-5-2": (8, 40),
    "claude-fable-5-1": (10, 50),
    "claude-fable-5": (10, 50),
    "claude-opus-5-6": (4, 20),
    "claude-opus-5-5": (4, 20),
    "claude-opus-5": (5, 25),
    "claude-opus-4-8": (5, 25),
    "claude-opus-4-7": (5, 25),
    "claude-opus-4-6": (5, 25),
    "claude-opus-4-5": (5, 25),
    "claude-sonnet-5-6": (2, 10),
    "claude-sonnet-5-5": (2, 10),
    "claude-sonnet-5": (2, 10),
    "claude-sonnet-4-6": (3, 15),
    "claude-haiku-5-5": (0.1, 0.5),
    "claude-haiku-4-5": (1, 5),
}


def price_of(model: str) -> Price | None:
    """A version that's named after a day costs the same as the model it's a version of."""
    known = _PRICES.get(re.sub(r"-(?:\d{8}|\d{4}-\d\d-\d\d)$", "", model))
    return Price(*known) if known else None
