"""How treatments hang together: what comes first, what can't be undone and what follows. From `knowledge/graph.yaml`.

It's a file and not a graph database: a few dozen links fit in memory, and in a file each one is reviewed, versioned and
checked against the article that it quotes.
"""

from __future__ import annotations

from collections.abc import Mapping
from functools import cached_property
from graphlib import TopologicalSorter
from pathlib import Path
from typing import Self

import yaml
from pydantic import BaseModel, model_validator


class Said(BaseModel):
    """Who says so: a sentence in the library, or we do."""

    source: str | None = None
    quote: str | None = None
    ours: str | None = None

    @model_validator(mode="after")
    def _one_or_the_other(self) -> Self:
        quoted = self.source is not None and self.quote is not None
        if quoted == (self.ours is not None) or (self.source is None) != (self.quote is None):
            raise ValueError("A link needs a source with a quote, or a reason of our own. Not both.")
        return self

    def said(self) -> dict[str, str]:
        """The sentence, and the article that it's from."""
        return {"text": self.quote or "", "article": (self.source or "").split("#")[0]}


class Before(Said):
    first: list[str]
    then: list[str]


class About(Said):
    treatments: list[str]


class KnowledgeGraph(BaseModel):
    before: list[Before]
    for_good: list[About]
    afterwards: list[About]

    @cached_property
    def place(self) -> Mapping[str, int]:
        """Where a treatment belongs in a plan: 0 if nothing comes before it, or one more than the latest that does.
        `graphlib` complains about two that both want to be first."""
        earlier: dict[str, set[str]] = {}
        for link in self.before:
            for code in link.then:
                earlier.setdefault(code, set()).update(link.first)
        place: dict[str, int] = {}
        for code in TopologicalSorter(earlier).static_order():
            place[code] = max((place[e] + 1 for e in earlier.get(code, ())), default=0)
        return place

    def links(self) -> list[Before | About]:
        return [*self.before, *self.for_good, *self.afterwards]

    def codes(self) -> set[str]:
        """Every treatment that a link mentions."""
        return {c for x in self.links() for c in ([*x.first, *x.then] if isinstance(x, Before) else x.treatments)}


def load_graph(path: Path) -> KnowledgeGraph:
    return KnowledgeGraph.model_validate(yaml.safe_load(path.read_text()))
