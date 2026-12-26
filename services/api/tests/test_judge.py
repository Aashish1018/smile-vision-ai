"""The exam that a judge has to pass before it grades our answers. The real ones are too big for here and sit it in CI."""

import yaml

from evals.judge import examine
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
