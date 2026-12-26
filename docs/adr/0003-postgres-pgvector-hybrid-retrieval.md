# 3. Postgres + pgvector with hybrid retrieval, not a dedicated vector DB

**Status:** accepted

## Context
The knowledge base is small (around 80 chunks today) but must support both paraphrased patient questions and exact
clinical terms. Scans, plans and agent checkpoints already need a relational store.

## Decision
One Postgres 17 instance: pgvector HNSW (cosine) for dense search, a generated `tsvector` column with GIN for
keyword search, reciprocal rank fusion to merge them, then a MiniLM cross-encoder over the top 20.
Chunks are split by section and embedded with a contextual header (`Article › Section`).

## Evidence
Measured in Postgres since December 2026. Before that, the numbers came from an in-memory BM25 search that the app never
used. MRR on 32 questions and on 16 exact terms: dense 0.926 and 0.756, sparse 0.808 and 0.969, hybrid 0.899 and 1.000,
hybrid + rerank 0.959 and 1.000.

Dense + rerank, without the sparse half, scores the same as the whole. So today the reranker does the work, and the sparse
half is only a guard for a library in which 20 candidates are no longer a quarter of everything. Measure again when it grows,
and drop the sparse half if it still adds nothing.

## Consequences
- One datastore to back up and migrate (Alembic), with transactional consistency.
- At much larger scale, revisit HNSW parameters or move to a dedicated engine; the `ChunkStore` protocol
  isolates that change.
