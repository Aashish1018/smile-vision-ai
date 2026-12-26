"""Who decides whether a sentence is backed by our library, and an exam for whoever wants that job.

A judge gets one sentence and the passages that the answer was written from, and says how likely it is that one of them
backs it. It only grades: nothing in the app asks it anything. Needs the `judge` dependency group (PyTorch), which the
API's image doesn't have.
"""

from __future__ import annotations

from collections.abc import Sequence
from functools import cached_property
from typing import Any, Protocol

SURE = 0.5


class Judge(Protocol):
    name: str

    async def supported(self, claim: str, passages: Sequence[str]) -> float: ...


class MiniCheck:
    """A fact checker of 1.4 GB (Tang et al., EMNLP 2024, MIT licence)."""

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
        inputs = tokenizer(texts, padding=True, truncation=True, max_length=512, return_tensors="pt")
        with torch.inference_mode():
            return float(model(**inputs).logits.softmax(-1)[:, 1].max())


class Hhem:
    """A hallucination detector of 0.4 GB (Vectara, Apache-2.0). We build it ourselves, so none of its own code runs."""

    name = "HHEM-2.1-Open"
    source, revision = "vectara/hallucination_evaluation_model", "de9a5e6ba9ba49531a022dba17e35ffeb2a6fad8"
    base, base_revision = "google/flan-t5-base", "7bcac572ce56db69c1ea7c8af255c5d7c9672fc2"
    prompt = "<pad> Determine if the hypothesis is true given the premise?\n\nPremise: {}\n\nHypothesis: {}"

    @cached_property
    def _parts(self) -> tuple[Any, Any]:
        from huggingface_hub import hf_hub_download
        from safetensors.torch import load_file
        from transformers import AutoConfig, AutoTokenizer, T5ForTokenClassification

        model = T5ForTokenClassification(AutoConfig.from_pretrained(self.base, revision=self.base_revision))
        weights = load_file(hf_hub_download(self.source, "model.safetensors", revision=self.revision))
        lost = model.load_state_dict({k.removeprefix("t5."): v for k, v in weights.items()}, strict=False)
        # The word table is stored once and used in two places, so the copies may be missing. Nothing else may.
        if lost.unexpected_keys or any("embed_tokens" not in k for k in lost.missing_keys):
            raise RuntimeError(f"These aren't the weights we know: {lost}")
        model.tie_weights()
        return AutoTokenizer.from_pretrained(self.base, revision=self.base_revision), model.eval()

    async def supported(self, claim: str, passages: Sequence[str]) -> float:
        import torch

        tokenizer, model = self._parts
        inputs = tokenizer([self.prompt.format(p, claim) for p in passages], padding=True, return_tensors="pt")
        with torch.inference_mode():
            return float(model(**inputs).logits[:, 0, :].softmax(-1)[:, 1].max())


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
