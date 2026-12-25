# SmileOS

The memory of one mouth. It belongs to the person, follows them between dentists, and shows which choices can't be
undone before anyone makes them.

**The code is not there yet.** It is still the earlier product: one photo, findings, a score, an AI-drafted plan and a
dentist's approval. `docs/ROADMAP.md` is the way from here to there, and `docs/prototype/index.html` is what "there"
looks like. Check which phase you are in before you design anything.

## How to decide

When two designs both work, take the one that:

1. **Sides with the mouth**, not the clinic's revenue or the demo's wow.
2. **Still helps when the AI sees nothing.** Vision is a prompt for a human, never the foundation.
3. **Says "not seen"** instead of implying "fine".
4. **Keeps doors open.** The gentler, reversible option comes first, and waiting is an option.
5. **Deletes something.** Dead paths go in the same pull request that replaces them.

## Laws

"Now" is enforced today. "Phase N" is where the plan makes it true: don't build anything that would make it harder.
Phase 0 is done, and `tests/test_safety_laws.py` tries to break each law it covers. Add to that file when you add a law.

| Law | Status |
|---|---|
| Models notice and propose. Only a signed-in clinician confirms. No agent, MCP tool or script approves anything. | Now |
| Escalation is a rule in `vision/triage.py`. No prompt can lower it. | Now |
| Escalated means no paths, prices, previews or scores on screen. | Now |
| Treatment codes, order, citations and cost come from code and `knowledge/catalog.yaml`, for AI drafts **and** human edits. | Now |
| Every string a model wrote passes `guardrails/safety.py` before a person reads it. | Now |
| Every string a person typed passes `guardrails/pii.py` before a model reads it, chat history included. | Now |
| Never state that someone *has* a condition. Say what was noticed and who should look. | Now |
| Never invent. An unknown price, tooth or date is shown as unknown, not dropped or guessed. | Prices now, teeth phase 1 |
| Photos are private, re-encoded to strip EXIF, and served only through authorised routes. | Now |
| Claims are appended, never edited. Erasing a person erases everything. | Phase 1 |
| A one-way treatment needs a claim behind it, and a dentist's confirmation before it is chosen. | Phases 2 and 4 |

If a task needs one of these broken, stop and ask.

## Words we use

| Word | Means |
|---|---|
| **Record** | Everything known about one mouth, over time |
| **Look** | One set of photos or one visit (today's `Scan`) |
| **Claim** | What, where, who said it, how sure, and the evidence |
| **Standing** | `noticed` (model), `told` (patient), `confirmed`, `ruled_out` or `needs_another_look` (dentist) |
| **Door** | `open`, `reversible`, `commitment` or `one_way` |
| **Path** | One possible way forward, including waiting |

In the interface use plain words: "upper left front tooth", with the FDI number (21) beside it. Left and right are the
patient's. Never show "claim", "standing" or a raw confidence decimal to a patient.

## Where things live

```
apps/web/                 React 18, Vite, TypeScript, shadcn/ui (pnpm)
  src/pages/              one file per route          src/lib/api-types.ts   generated, never hand-edit
services/api/             FastAPI, Python 3.12 (uv)
  src/smileos/
    container.py          the only place dependencies are wired
    services/             use cases. REST routes and MCP both call these, never each other
    vision/ imaging/      photo to findings, scoring, triage; whitening mask
    agents/               care-plan graph and treatment catalogue
    rag/                  hybrid retrieval and cited answers
    guardrails/ llm/      wording, privacy and injection filters; model client with fallback
  knowledge/              sourced articles and catalog.yaml (treatments, demo clinic prices)
  evals/                  datasets, thresholds, runner
docs/                     ROADMAP.md (plan), prototype/, adr/ (decisions), history/
```

## Commands

```bash
# API, from services/api
uv sync
uv run pytest                                  # no database needed; 5 API tests skip
uv run ruff check . && uv run ruff format --check . && uv run pyright
uv run python -m evals.run                     # retrieval and safety; CI fails below evals/thresholds.yaml
docker compose up -d db && uv run alembic upgrade head
uv run uvicorn smileos.main:app --reload       # :8000/docs
TEST_DATABASE_URL=postgresql+asyncpg://smileos:smileos@localhost:5432/smileos_test uv run pytest

# Web, from apps/web
pnpm install && pnpm dev                       # :5173
pnpm lint && pnpm typecheck && pnpm test && pnpm build

# After changing an API schema (CI fails on drift)
cd services/api && uv run python -m smileos.openapi > ../../apps/web/openapi.json
cd ../../apps/web && pnpm gen:api

# Whole stack with a scripted model, from the repo root, then the browser journey
docker compose -f compose.yaml -f compose.e2e.yaml up -d --build --wait
cd apps/web && pnpm test:e2e
```

## Working here

- **Start from a failing test.** For a safety law, write the test that breaks the law first.
- Unit tests use `FakeChatModel` and `HashingEmbedder` from `tests/conftest.py`. Never call a real model in them.
- Changing a prompt means bumping its `*_PROMPT_VERSION` and running the evals.
- Changing what a treatment costs, lasts or closes off means editing `catalog.yaml` and the article that backs it
  together.
- A decision that is hard to reverse gets an ADR. If it overturns an old one, mark the old one superseded.
- Never commit a real person's mouth. Fixtures are synthetic or licensed, with the licence noted.
- Keep the README honest: if a claim in it stops being true, fix it in the same pull request.
- Finished a phase? Tick it in the roadmap and move its laws above to "Now".
