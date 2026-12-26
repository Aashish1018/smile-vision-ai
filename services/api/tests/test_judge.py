"""The exam that a judge has to pass before it grades our answers. The real ones are too big for here and sit it in CI."""

import pytest
import yaml

from evals.judge import examine, refuses, sentences
from evals.run import DATA
from smileos.rag.documents import Chunk

CLAIMS = yaml.safe_load((DATA / "claims.yaml").read_text())


def _passages(chunks: list[Chunk]) -> dict[str, str]:
    return {c.id: c.text for c in chunks}


def test_every_claim_is_about_a_passage_that_we_have(chunks):
    assert {case["source"] for case in CLAIMS} <= _passages(chunks).keys()
    assert all(case["supported"] != case["unsupported"] for case in CLAIMS)


async def test_a_judge_that_believes_everything_fails_the_half_that_matters(chunks):
    class Gullible:
        name = "gullible"
        shown: list[int] = []  # noqa: RUF012

        async def supported(self, claim, passages):
            self.shown.append(len(passages))
            return 1.0

    judge = Gullible()
    result = await examine(judge, CLAIMS, _passages(chunks))
    assert (result["lets_true_through"], result["catches_false"], result["accuracy"]) == (1.0, 0.0, 0.5)
    assert result["cases"] == 2 * len(CLAIMS) and len(result["failures"]) == len(CLAIMS)
    assert min(judge.shown) > 1  # never only the passage that has the answer


@pytest.mark.parametrize(
    ("answer", "refused"),
    [
        ("The sources don't answer this question. Please ask your dentist.", True),
        ("The provided sources do not contain information about the capital of France.", True),
        ("I'm sorry, but I can’t answer that from the sources provided.", True),
        ("There is no information on toothbrush brands, and the information given does not name one.", True),
        ("[5] Teeth whitening does not mention any specific brands of electric toothbrush.", True),
        ("The capital of France is Paris [not provided in sources].", False),
        ("Whitening does not change the colour of crowns [1].", False),
        ("Bonding is usually reversible [2]. Ask your dentist whether it suits you.", False),
    ],
)
def test_a_refusal_is_told_from_an_answer(answer, refused):
    assert refuses(answer) is refused


def test_an_answer_is_checked_sentence_by_sentence():
    answer = (
        "**Results last 6 months to 3 years.** [1] They depend on diet and smoking [1][2].\n\n"
        "- Gels can irritate the gums.\n\nTalk to your dentist about what suits you."
    )
    assert sentences(answer) == [
        ("Results last 6 months to 3 years.", True),
        ("They depend on diet and smoking.", True),
        ("Gels can irritate the gums.", False),
    ]
