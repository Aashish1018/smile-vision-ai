# 13. A small model that does one thing checks our answers

**Status:** accepted

## Context
Every night an AI answers eight questions from our library, and a judge decides whether each answer is backed by it. The judge
was the same small language model that wrote the answers. It gave 0.25 night after night, and called sentences unsupported that
stand word for word in our articles. Nobody had ever checked the judge.

## Decision
- **The judge sits an exam first.** `evals/datasets/claims.yaml` has 32 true sentences about our articles and 32 that are
  subtly wrong. Each is shown with its whole article, so there's always something similar to be fooled by.
- **MiniCheck-RoBERTa is the judge**, at a pinned version. It reads a passage and one sentence, and answers with a probability.
  It's 1.4 GB, runs on a processor, costs nothing and needs no key.

| Judge | Lets true ones through | Catches wrong ones | Right |
|---|---|---|---|
| **MiniCheck-RoBERTa** (MIT) | 0.969 | 0.875 | **0.922** |
| HHEM-2.1 (Apache-2.0) | 0.906 | 0.625 | 0.766 |
| Qwen 2.5 3B, the old one | 0.031 | 1.000 | 0.516 |

- **Answers are graded sentence by sentence**, so one bad sentence no longer sinks a whole answer. Whether an answer refuses is
  a rule on its words, because the prompt asks for those words.
- PyTorch is in a dependency group of its own. The API's image doesn't have it.

## What was considered
- **A bigger language model as judge.** Better than a small one, but it needs a key and costs money every night, and it still
  answers in prose where a probability is wanted.
- **A paid checking service.** It needs an account, and a public repository's checks shouldn't hang on a secret.

## Consequences
- It misses about one wrong sentence in eight, mostly numbers that are nearly right ("2 to 4 months" for "2 to 4 weeks"). So
  its grades aren't gated. They show a trend.
- We wrote the claims ourselves, and there are 64. They pick a judge well enough. They don't say how it does elsewhere.
- Scores from before this can't be compared with those after it.
