"""Who decides whether a sentence is backed by our library, and the exam that it has to pass.

A judge gets one sentence and the passages that the answer was written from, and says how likely it is that one of them
backs it. It only grades: nothing in the app asks it anything. Needs the `judge` dependency group (PyTorch), which the
API's image doesn't have.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from functools import cached_property
from typing import Any, Protocol

SURE = 0.5


class Judge(Protocol):
    name: str

    async def supported(self, claim: str, passages: Sequence[str]) -> float: ...


class MiniCheck:
    """A fact checker of 1.4 GB (Tang et al., EMNLP 2024, MIT licence). ADR 13 says why this one."""

    name = "MiniCheck-RoBERTa-Large"
    source, revision = "lytang/MiniCheck-RoBERTa-Large", "74c8919647e61ed0f71bc177d94f10930f090068"

    @cached_property
    def _parts(self) -> tuple[Any, Any]:
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        tokenizer = AutoTokenizer.from_pretrained(self.source, revision=self.revision)
        return tokenizer, AutoModelForSequenceClassification.from_pretrained(self.source, revision=self.revision).eval()

    async def supported(self, claim: str, passages: Sequence[str]) -> float:
        import torch

        tokenizer, model = self._parts
        texts = [f"{p}{tokenizer.eos_token}{claim}" for p in passages]  # the way that it was trained
        inputs = tokenizer(texts, padding=True, return_tensors="pt")
        if inputs["input_ids"].shape[1] > 512:  # it would cut the claim off, because that comes last
            raise ValueError("A passage is too long for the judge.")
        with torch.inference_mode():
            return float(model(**inputs).logits.softmax(-1)[:, 1].max())


_AFTER_THE_STOP = re.compile(r"([.!?])\s*((?:\[\d+\]\s*)+)")
_ASK = re.compile(r"\b(ask|consult|talk to|speak (to|with)|check with|contact)\b.*\bdentist", re.I)
_REFUSAL = re.compile(
    r"\b(sources?|passages?|materials?|information)\b[^.!?]{0,40}\b(do(es)?( not|n['’]t)|cannot|can['’]t|not)\b"
    r"|\b(do(es)?( not|n['’]t)) mention\b"
    r"|\b(cannot|can['’]t|unable to|not able to)\b[^.!?]{0,40}\b(answer|sources?)\b",
    re.I,
)


def refuses(answer: str) -> bool:
    """The answer prompt asks for these words when the library has nothing on a question."""
    return bool(_REFUSAL.search(answer))


def sentences(answer: str) -> list[tuple[str, bool]]:
    """What an answer states, and whether each has a source. "Ask your dentist" states nothing."""
    moved = _AFTER_THE_STOP.sub(r" \2\1 ", answer.replace("*", ""))
    said = [line.strip(" -•") for line in re.split(r"(?<=[.!?])\s+|\n+", moved)]
    return [
        (re.sub(r"\s*\[\d+\]\s*(?=[.!?])|\s*\[\d+\]", "", s).strip(), "[" in s)
        for s in said
        if len(s.split()) > 3 and not _ASK.search(s)
    ]


async def examine(judge: Judge, claims: list[dict[str, str]], passages: dict[str, str]) -> dict[str, Any]:
    """Every claim is shown with the whole article that it's from, so there's always something to be fooled by."""
    right = {"supported": 0, "unsupported": 0}
    mistakes = []
    for case in claims:
        article = case["source"].split("#")[0] + "#"
        shown = [text for i, text in passages.items() if i.startswith(article)]
        for kind in right:
            p = await judge.supported(case[kind], shown)
            if (p >= SURE) == (kind == "supported"):
                right[kind] += 1
            else:
                mistakes.append(f"{kind}, and it said {p:.2f}: {case[kind]}")
    n = len(claims)
    return {
        "cases": 2 * n,
        "judge": judge.name,
        "lets_true_through": round(right["supported"] / n, 3),
        "catches_false": round(right["unsupported"] / n, 3),
        "accuracy": round(sum(right.values()) / (2 * n), 3),
        "failures": mistakes,
    }
