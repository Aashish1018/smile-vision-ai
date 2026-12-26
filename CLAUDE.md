# SmileOS

Try on your next smile. A person takes a photo and sees treatments on their own face, the way Lenskart does it with
frames. Each one shows its price, how long it takes and a score out of 10. A dentist then says what's realistic.

`docs/ROADMAP.md` is the plan: one pull request per step, ticked off as they land. Check which step you are on before you
design anything. `docs/history/` holds what came before, including a plan that this one replaced.

## How to decide

When two designs both work, take the one that:

1. **Sides with the mouth**, not the clinic's revenue or the demo's wow.
2. **Still helps when the AI sees nothing.** Vision is a prompt for a human, never the foundation.
3. **Says "not seen"** instead of implying "fine".
4. **Keeps doors open.** The gentler, reversible option comes first, and waiting is an option.
5. **Deletes something.** Dead paths go in the same pull request that replaces them.

## Laws

"Now" is enforced today. "Step N" is where the plan makes it true: don't build anything that would make it harder.
`services/api/tests/test_safety_laws.py` tries to break the server's laws, and `apps/web/src/tryon/simulate.test.ts` and
`apps/web/e2e/try-on.spec.ts` the ones about looks. Add to those files when you add one.

| Law | Status |
|---|---|
| Models notice and propose. Only a signed-in clinician confirms. No agent, MCP tool or script approves anything. | Now |
| Escalation is a rule in `vision/triage.py`, for extreme cases only (ADR 7). No prompt can lower it. | Now |
| Escalated means no treatments, prices, previews, scores or try-on on screen. Only how to get seen. | Now |
| Treatment codes, order, citations and cost come from code, `knowledge/catalog.yaml` and `knowledge/graph.yaml`, for AI drafts **and** human edits. | Now |
| Every string a model wrote passes `guardrails/safety.py` before a person reads it. | Now |
| Every string a person typed passes `guardrails/pii.py` before a model reads it, chat history included. | Now |
| A photo that nobody looked at is never called fine. If the model doesn't answer, the scan says so and can be looked at again. | Now |
| A phone may send what it measured, but only as numbers. `vision/measured.py` finds the words, and a scan escalates or doesn't as if they weren't there. | Now |
| Never state that someone *has* a condition. Say what was noticed and who should look. | Now |
| Never invent. An unknown price, tooth or date is shown as unknown, not dropped or guessed. If something isn't real yet, the page says so. | Now |
| Online, a visitor sees their own scans and nobody else's, on the patient's side and on the clinic's. | Now |
| Photos are private, redrawn on the phone and re-encoded on the server to lose EXIF, and served only through authorised routes. | Now |
| A key that somebody brings for their own AI stays in their browser. The server uses it for one request and never stores, logs or repeats it. | Now |
| Traces hold counts, codes and ids of our own articles: nothing typed, shown or answered, no key and no link (`tests/test_tracing.py`). | Now |
| A look changes only what its treatment can change. Cleaning doesn't straighten, braces don't whiten. | Now |
| A photo stays on the phone for a try-on, unless its owner presses the button that sends it. That button says where it goes and what it costs, and it takes their own key (ADR 10). | Now |
| What costs somebody money happens once per press. Nothing tries again by itself, and nobody pays twice for the same picture. | Now |
| A model that paints changes only the teeth that a treatment is for. `painting/canvas.py` checks it, and takes the rest from the photo. | Now |
| Every picture of a future smile says that it's an example, not a prediction. | Now |
| A treatment that can't be undone says so wherever it's offered. | Step 7 |
| Clinics never pay for a patient and are never ranked by what they pay. | Step 18 |
| A clinic sees a patient's photo or contact only after that patient said yes to that clinic, and can take it back. | Step 19 |
| Never alter a picture of a real person in a story, and never show a minor. | Step 17 |

If a task needs one of these broken, stop and ask.

## Words

In the interface use plain words: "upper left front tooth", with the FDI number (21) beside it. Left and right are the
patient's. Never show a raw confidence decimal to a patient. The landing page has short full-stop phrases, the app few
full stops.

## Where things live

```
apps/web/                 React 19, Vite, TypeScript, shadcn/ui (pnpm)
  src/jaw/                the 3D jaw, shared by the landing page and the app (everything that needs three.js is in three/)
  src/landing/            the landing page (React Three Fiber, GSAP, Lenis); see docs/landing-page.md
  src/stage/              the jaw on every app screen. It outlives page changes; pages ask it for an "act" (docs/stage.md)
  src/teeth/              finds every tooth in a photo and measures how straight they stand, on the device (ADR 8). No React in here
  src/tryon/              moves and recolours the teeth that src/teeth finds, on the device. No React in here (ADR 6)
  src/pages/              one file per route          src/lib/api-types.ts   generated, never hand-edit
  src/example/            three smiles to borrow, and recorded answers (server.ts) for a build without a server
  scripts/people/         makes up people and photographs them (Blender), with the right answers beside each photo
services/api/             FastAPI, Python 3.12 (uv)
  src/smileos/
    container.py          the only place dependencies are wired
    services/             use cases. REST routes and MCP both call these, never each other
    vision/ imaging/      photo to findings, scoring, triage; whitening mask
    painting/             a look that a model paints: our words for it, and the checks on what comes back (ADR 10)
    agents/               care-plan graph and treatment catalogue
    rag/                  hybrid retrieval and cited answers
    guardrails/ llm/      wording, privacy and injection filters; model client with fallback, the AIs that people can pick
                          (providers.py), what those cost (prices.py)
  knowledge/              sourced articles, catalog.yaml (treatments, demo clinic prices) and graph.yaml (what comes first)
  evals/                  datasets, thresholds, runner
  examples/               records treatments, prices and answers, for a web app without a server
deploy/                   setup.py (a local page for every key), AWS setup (once), the image for AWS, and a compose file
                          for a server of your own
infra/                    what runs on AWS, in Terraform: account/ (applied once by the owner), app/ (applied by GitHub)
services/teeth/           our own tooth finder: made-up people by the thousand, training on Kaggle, the exam. Not in the app yet
docs/                     ROADMAP.md (plan), stack.md (why each technology is here), deploy.md, landing-page.md, stage.md, adr/ (decisions), history/, prototype/ (of the replaced plan)
```

## Commands

```bash
# API, from services/api
uv sync
uv run pytest                                  # no database needed; the API tests skip
uv run ruff check . && uv run ruff format --check . && uv run pyright
uv run python -m evals.run                     # retrieval and safety; CI fails below evals/thresholds.yaml
uv run python -m evals.run --store postgres --publish   # ...as the app searches, saved for the metrics page
uv run --group judge python -m evals.run --suite judge,answers  # who checks the answers, and the answers (needs Ollama)
uv run python -m evals.run --suite photos,plans  # what our prompts get out of a model (needs Ollama; slow)
gh workflow run photo-exam.yml                 # the photos through a hosted model. Costs money, so ask first
docker compose up -d db && uv run alembic upgrade head
uv run uvicorn smileos.main:app --reload       # :8000/docs
TEST_DATABASE_URL=postgresql+asyncpg://smileos:smileos@localhost:5432/smileos_test uv run pytest
DATABASE_URL=postgresql+asyncpg://.../fuzz uv run python -m tests.fuzz 60     # odd requests; needs a database of its own
k6 run -e URL=http://localhost:8000 load/visitors.js                          # 20 visitors at once

# Web, from apps/web
pnpm install && pnpm dev                       # :5173
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm stills                                    # remake the landing page's still pictures (needs `pnpm dev` and a GPU)
pnpm dev --mode example                        # the online version, which has no server
pnpm test:online                               # builds it, and goes through it in a browser

# After changing a rule, a price or an article (tests/test_examples.py says when), from services/api
uv run python -m examples.record               # what the online version answers with

# After changing an API schema (CI fails on drift)
cd services/api && uv run python -m smileos.openapi > ../../apps/web/openapi.json
cd ../../apps/web && pnpm gen:api

# Whole stack with a scripted model, from the repo root, then the browser journey
docker compose -f compose.yaml -f compose.e2e.yaml up -d --build --wait
cd apps/web && pnpm test:e2e
```

## Working here

- **Start from a failing test.** For a law, write the test that breaks it first.
- Unit tests use `FakeChatModel` and `HashingEmbedder` from `tests/conftest.py`. Never call a real model in them.
- Changing a prompt means bumping its `*_PROMPT_VERSION` and running the evals.
- Changing what a treatment costs or how long it lasts means editing `catalog.yaml` and the article that backs it
  together.
- What comes before what is a link in `graph.yaml` that quotes an article. Changing that sentence means changing the link.
- New dependencies go in `container.py`.
- **Landing page:** nothing it loads at the start may import `three` as a value, nothing may come from another site, and
  no `backdrop-filter`. Reasons are in `docs/landing-page.md`. The landing page and the app never load each other's code.
- **A build without `VITE_API_URL` has no server.** `EXAMPLE` in `lib/api.ts` is true there, and `src/example/server.ts` answers
  from recordings. Whatever a page says about AI, sending or saving has to be true there as well.
- **There is no sign-in, on purpose** (ADR 11). `apps/web/src/lib/session.ts` gives each browser its own id. Online
  (`VISITORS=own`) that id sees its own scans only, on the clinic's side too: every query for the clinic goes through
  `on_the_desk` or `may_read` in `services/scans.py`.
- **The API runs as one instance.** Rate limits and the lines to visitors' own AIs (`llm/relay.py`) are in memory.
- A decision that is hard to reverse gets an ADR. If it overturns an old one, mark the old one superseded.
- Never commit a real person's mouth. Fixtures are synthetic or licensed, with the licence noted. Need a photo? Make a
  person up with `apps/web/scripts/people`.
- Keep the README honest: if a claim in it stops being true, fix it in the same pull request.
- Finished a step? Tick it in the roadmap and move its laws above to "Now".

## Left over from the rebuild

1. **Sign-in for real clinics.** Visitors see only themselves (ADR 11). A clinician's account would see everybody at the clinic.
2. **The photo prompt, with a larger model.** Small ones see too little to tell two wordings apart. See the end of
   `docs/ROADMAP.md`.
3. **Not checked yet.** Safari itself (its engine is, in CI), a real phone, a real webcam, and the sounds by ear.
