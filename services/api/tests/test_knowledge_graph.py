"""The order of a plan comes from links between treatments, and every link has to be able to say why."""

import pytest
from pydantic import ValidationError

from smileos.agents.knowledge_graph import About, Before, KnowledgeGraph, load_graph
from tests.conftest import KNOWLEDGE

#: The order that was written into the code before the graph. It's here so that a new link can't move a treatment unnoticed.
#: Moving one on purpose is fine: change it here too, and say why in the pull request.
ORDER = [
    {"EXAM", "SPECIALIST_REFERRAL"},
    {"CLEAN", "SRP"},
    {"FILLING", "RCT"},
    {"ALIGNERS", "BRACES"},
    {"WHITEN_OFFICE", "WHITEN_HOME"},
    {"BONDING", "VENEER", "CROWN", "IMPLANT", "BRIDGE"},
]
#: Links that no article backs yet. This may only go down.
OUR_OWN = 3


@pytest.fixture(scope="module")
def graph() -> KnowledgeGraph:
    return load_graph(KNOWLEDGE / "graph.yaml")


def test_a_plan_keeps_the_order_that_it_had(graph):
    assert graph.place == {code: place for place, codes in enumerate(ORDER) for code in codes}


def test_every_treatment_has_a_place_and_no_link_is_about_something_else(graph, catalog):
    assert graph.codes() == catalog.treatments.keys() == graph.place.keys()


def test_every_quote_stands_in_the_passage_that_it_names(graph, chunks):
    passages = {c.id: c.text for c in chunks}
    for link in graph.links():
        if link.source:
            text = passages.get(link.source, "")
            assert link.quote in text, f"{link.source} doesn't say: {link.quote}"
            before = text[: text.index(link.quote)]  # people read it on its own, so it has to be a whole sentence
            assert (not before or before.endswith(("\n", ". ", "- "))) and link.quote.rstrip("*").endswith("."), (
                link.quote
            )


def test_what_only_we_say_does_not_grow(graph):
    assert len([link for link in graph.links() if link.ours]) <= OUR_OWN


def test_a_link_says_who_says_so():
    for said in ({}, {"source": "a#b"}, {"quote": "x"}, {"source": "a#b", "quote": "x", "ours": "y"}):
        with pytest.raises(ValidationError):
            About(treatments=["CLEAN"], **said)


def test_two_treatments_cannot_both_come_first():
    circle = [Before(first=["A"], then=["B"], ours="x"), Before(first=["B"], then=["A"], ours="y")]
    with pytest.raises(ValueError, match="cycle"):
        _ = KnowledgeGraph(before=circle, for_good=[], afterwards=[]).place
