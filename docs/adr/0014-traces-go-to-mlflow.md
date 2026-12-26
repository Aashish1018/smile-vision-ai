# 14. Traces go to MLflow, and nothing private goes along

**Status:** accepted

## Context
Only calls to an AI were traced. When a plan took long or came out odd, nobody could see whether it was the search, the
reranker or a second draft. The traces went to Jaeger, which knows nothing about models or tokens, and our eval runs went
nowhere at all: each one was a file that the next one replaced.

## Decision
- **MLflow shows both**, traces and eval runs. It takes OpenTelemetry directly, so the app doesn't know that it's there, and
  another collector works without a change to the code. Jaeger is gone.
- **One request is one trace**: every step of a plan, each half of the search, the reranker, and each AI that was asked.
- **A span holds counts, codes and the ids of our own articles.** Nothing that somebody typed, showed or was told, no key, and
  no link. Of an exception only its kind is kept, because its words may repeat what a person typed.
- **FastAPI's own spans are off.** They write down the whole address, and the address of a shared scan holds its token.
  `trace_requests` keeps only the name of the route.

## What was considered
- **Arize Phoenix** or **Langfuse**: good at traces, but they don't compare training runs, so MLflow would still be needed.
- **Hiding private words on the way out**, with a filter. A filter has to know every shape that something private can have.
  Not writing it down in the first place is easier to test.

## Consequences
- A trace can't show what was asked, so a bad answer has to be tried again to be understood. That's the price.
- MLflow keeps its data in a small database of its own, on your computer only.
