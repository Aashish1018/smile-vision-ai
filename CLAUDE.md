# CLAUDE.md

Guidance for AI coding agents (and humans) working in this repo. The rebuild plan and review findings are in
`docs/ROADMAP.md`; design decisions are in `docs/adr/`.

## What this is
SmileOS: a dental clinic copilot. A patient uploads a smile photo. A vision LLM returns structured *screening*
findings, and deterministic code turns them into scores, triage and a teeth-only whitening preview. A LangGraph
agent drafts a cited, costed care plan that pauses until a dentist approves it. Patients can ask grounded
questions answered by hybrid RAG over a curated knowledge base.

## Layout
```
apps/web/           React 19 + Vite + TS + shadcn/ui (pnpm)
  src/jaw/          the 3D jaw, shared by the landing page and the app (everything that needs three.js is in three/)
  src/landing/      the landing page (React Three Fiber, GSAP, Lenis); see docs/landing-page.md
  src/stage/        the jaw on every app screen. It outlives page changes; pages ask it for an "act" (store.ts)
services/api/       FastAPI + Python 3.12 (uv)
  src/smileos/
    api/            routes, request/response schemas, deps (auth, rate limits)
    services/       use-cases shared by REST and MCP (scans, plans)
    vision/         findings schema + prompt, scoring, triage, screening pipeline
    imaging/        upload normalization, teeth-mask whitening
    rag/            documents/chunking, embedder + reranker, stores, hybrid retriever, grounded answers
    agents/         care-plan LangGraph, treatment catalog + price sheets
    guardrails/     PII redaction, diagnostic-language filter, injection screening
    llm/            OpenAI-compatible client with provider fallback + schema repair
    mcp/            MCP server over the same services
    container.py    composition root (the one place dependencies are wired)
  knowledge/        markdown articles + catalog.yaml (treatments, clinic prices)
  evals/            datasets, thresholds, runner
  alembic/          migrations
compose.yaml        db (pgvector) + api + web, optional ollama/jaeger profiles
```

## Commands
```bash
docker compose up -d db                                   # Postgres + pgvector on :5432
cd services/api
uv sync                                                   # install
uv run alembic upgrade head                               # migrate
uv run uvicorn smileos.main:app --reload                  # API on :8000 (docs at /docs)
uv run ruff check . && uv run ruff format --check . && uv run pyright
uv run pytest                                             # unit tests (no DB needed)
TEST_DATABASE_URL=postgresql+asyncpg://smileos:smileos@localhost:5432/smileos_test uv run pytest   # + API tests
uv run python -m evals.run                                # retrieval + safety evals (gates CI)
uv run python -m evals.run --publish                      # ...and save the results that the metrics page shows
uv run python -m evals.run --suite answers                # LLM-judged answers (needs Ollama)

cd apps/web
pnpm install && pnpm dev                                  # web on :5173
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm stills                                               # remake the landing page's still pictures (needs `pnpm dev` and a GPU)
pnpm gen:api                                              # regenerate src/lib/api-types.ts from openapi.json
# (export the spec first: cd services/api && uv run python -m smileos.openapi > ../../apps/web/openapi.json)

docker compose -f compose.yaml -f compose.e2e.yaml up -d --build --wait   # full stack with a stub LLM
cd apps/web && pnpm test:e2e                              # Playwright journey
```

## Rules that matter
- **Screening, not diagnosis.** Never add code or prompts that state a user *has* a condition. Model text passes
  through `guardrails/safety.py`. Escalation is decided by rules in `vision/triage.py`, not by the LLM.
- **Clinically load-bearing logic is deterministic.** Allowed treatment codes, sequencing, citations and costs are
  enforced in `agents/care_plan.py` (`validate`, `estimate`). The LLM only drafts.
- **No fabricated data.** Scores derive from findings (`vision/scoring.py`), costs from `knowledge/catalog.yaml`.
  If something isn't real yet, the UI must say so.
- **Patient photos are private.** Served only through authorised routes; uploads are re-encoded, which strips EXIF.
- **There is no sign-in, on purpose.** `apps/web/src/lib/session.ts` gives each browser its own id. Anyone can open the
  clinic side, so this setup is for local demos only.
- **Landing page:** nothing it loads at the start may import `three` as a value, nothing may come from another site, and
  no `backdrop-filter`. Reasons are in `docs/landing-page.md`.
- **Prompt changes bump the version constant** (`FINDINGS_PROMPT_VERSION`, `ANSWER_PROMPT_VERSION`,
  `PLAN_PROMPT_VERSION`) and should come with an eval run.
- New dependencies go in `container.py`; routes and the MCP server call `services/*`, never each other.
- Tests use `FakeChatModel` and `HashingEmbedder` (see `tests/conftest.py`). Don't hit real models in unit tests.
- Python: ruff (line length 120) and pyright must pass. TS: ESLint and `tsc` must pass.

## Left to do
The rebuild is paused here. Every screen is done. This is what's open, the most useful first. The open boxes in
`docs/ROADMAP.md` say more about 3 and 4.

1. **A version that needs no server (an idea, not started).** Then anyone could try the whole app from one link. Every
   request goes through `send()` in `apps/web/src/lib/api.ts`, so a demo build could answer from recorded API responses.
   It must say that it's an example. It also needs a photo: `apps/web/e2e/fixtures/smile.jpg` has no source or licence
   noted, and its teeth are already white, so a note about yellow teeth would be wrong. Idea: photograph the 3D jaw with
   a stain, a chip or a gap, so that the notes are true by design.
2. **README and docs.** The README says 66 backend tests at 92% coverage. There are 108 now, and coverage hasn't been
   measured again. It shows none of the new app screens, and `apps/web/src/stage/` has no page in `docs/` yet.
3. **Prompts, with a real model.** Version 4 of the care-plan prompt was only tried with the stand-in model and has no
   evals. The screening prompt doesn't say whose left and right it means.
4. **Sign-in, before real photos go online.** The API refuses to start in production without it, so a hosted landing
   page would have nowhere to send "Try a screening".
5. **Not checked yet.** Safari, a real phone, a real webcam, printing, and the sounds by ear. Not looked at again since
   their last small changes: the landing page at 1600×860, 1280×720 and 360×640, Solutions on phones, and the results
   page on a phone held sideways.
6. **Small things.** `apps/web/src/assets/ref-front.jpg` is unused. The landing page's Engineer view writes ₹272,000
   with Western commas, while the app writes ₹2,72,000.
