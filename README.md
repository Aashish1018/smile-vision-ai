# SmileOS

<p align="center">
  <img src="docs/media/landing.webp" width="840" alt="Scrolling through the landing page: a see-through 3D jaw opens, flattens into a map of the mouth, lets the camera fly inside and turns into an X-ray.">
</p>

**An AI copilot for dental clinics.** A patient uploads a smile photo. A vision LLM returns structured
screening findings, deterministic code turns them into scores, triage and a teeth-only whitening
preview, and a LangGraph agent drafts a **cited, costed care plan that waits for a dentist's
approval**. Patients can ask follow-up questions answered by hybrid RAG over a curated, sourced
knowledge base.

<p align="center">
  <img src="docs/media/app.webp" width="840" alt="Two app screens. Left: notes from a photo, numbered on a map of the mouth. Right: the 3D jaw being cleaned, next to a list of treatments with prices.">
</p>

Built local-first: everything runs on your machine with Ollama, with no API keys and no GPU required for
the stub-backed demo. If you'd rather have a stronger model look, pick one on the scan page and use your own key.

![CI](https://img.shields.io/badge/CI-lint%20·%20types%20·%20tests%20·%20evals%20·%20e2e-6f9a6c)
![Python](https://img.shields.io/badge/python-3.12-3776AB)
![TypeScript](https://img.shields.io/badge/typescript-strict-3178C6)

---

> **Where this is going:** trying treatments on your own face, with the price, the time and a score out of 10 for each.
> A cleaning, straighter teeth and whitening already work, on your own photo and without uploading it, and so does the score. This README describes
> what runs today. [The plan](docs/ROADMAP.md) has the steps.

## Why it's built this way

Dental treatment is expensive and hard to picture, so patients hesitate and clinics struggle to earn
trust before the first visit. An LLM can help explain options, but in healthcare **a confident wrong
answer is worse than no answer**. So the core design rule is:

> The model drafts; deterministic code decides anything clinically load-bearing.

| Concern | Who decides | Where |
|---|---|---|
| What's visible in the photo | Vision LLM (structured output, confidence per finding) | `vision/` |
| Whether a visit comes before everything else | **Rules**, for extreme cases only ([why](docs/adr/0007-only-extreme-cases-come-first.md)) | `vision/triage.py` |
| Which treatments may be proposed | **Closed catalog**, filtered by what was noticed and how serious it is | `agents/catalog.py` |
| That nothing noticed is forgotten | **Rules** add it to the plan, and write the whole plan if no model answers | `agents/care_plan.py` |
| Treatment order (stabilise → restore → align → whiten → cosmetic) | **Links between treatments** that quote our articles; the three that can't yet say so | `knowledge/graph.yaml` |
| Two treatments for the same problem | **Least-invasive set cover**; one that does the whole job of another becomes its alternative | `agents/care_plan.py` |
| Every plan step is backed by a source | **Validator**; uncited steps are dropped or sent back for a redraft | `agents/care_plan.py` |
| The score out of 10, now and after a treatment | **Rules**: each part loses its worst note's points, and a treatment gives back only what it can change | `vision/scoring.py` |
| Cost | **Clinic price sheet**, never the model; an unlisted price is shown as unknown | `knowledge/catalog.yaml` |
| Final say | **The dentist** (graph interrupt + resume) | `services/plans.py` |
| Diagnostic wording ("you have…") | **Guardrail** rewrites it to screening language | `guardrails/safety.py` |

**[Every technology here, what it's for, what was turned down and the hardest question about it](docs/stack.md)**

## Online

**[smile-vision-ai.vercel.app](https://smile-vision-ai.vercel.app)** has the landing page and the try-on. Everything else needs the
server, and that's ready to go online: on AWS (ECS Fargate and S3, described in Terraform), the database at Neon, switched on for
a demo and asleep every night, without an AWS key in GitHub ([why](docs/adr/0015-aws-that-sleeps.md)).
`python3 deploy/setup.py` opens a page on your computer that takes every key, tries it and puts it where
it belongs. **[How to put it online](docs/deploy.md)** has the same steps to read. Nobody signs in there: every
visitor sees only their own scans, on the patient's and on the dentist's side, and photos are deleted after 30 days
([why](docs/adr/0011-visitors-without-accounts.md)).

A build without a server works too, with less. **Try it on** needs none, because all of it happens on your device, with your
photo or one of three people that AI made up. Treatments, prices and the library come from recordings in `src/example`, and a
test fails when those are out of date. Notes, a score and a plan need the server, and the pages say so.

## Architecture

```mermaid
flowchart LR
  subgraph Web["apps/web · React + TS"]
    P[Patient app] --- D[Dentist console]
    P --- T[Try-on<br/>on the device]
  end
  subgraph API["services/api · FastAPI"]
    R[REST + SSE] --> S[services]
    M[MCP server] --> S
    S --> V[Vision screening<br/>structured output]
    S --> I[Teeth-mask<br/>whitening]
    S --> B[Painted looks<br/>only if pressed]
    S --> G[LangGraph<br/>care-plan agent]
    S --> Q[Grounded chat]
    G --> H[Hybrid retriever]
    Q --> H
    V & G & Q --> L[LLM client<br/>fallback + schema repair]
    GR[Guardrails<br/>PII · diagnosis · injection] -.-> Q & G & V
  end
  L --> O[(Ollama / any<br/>OpenAI-compatible API)]
  B -- your own key --> N[(Google, OpenAI,<br/>Anthropic, OpenRouter)]
  H --> PG[(Postgres 17<br/>pgvector HNSW + FTS)]
  G --> CK[(LangGraph checkpoints)]
  API --> OT[OpenTelemetry → MLflow]
  Web -- bearer JWT --> R
```

**Care-plan agent** (LangGraph state machine, checkpointed in Postgres so a review can resume days later):

```mermaid
stateDiagram-v2
  [*] --> gate
  gate --> retake: poor photo
  gate --> escalate: extreme cases only
  gate --> retrieve: routine
  retrieve --> draft: evidence
  draft --> validate
  validate --> draft: invalid codes / uncited (≤2 attempts)
  validate --> estimate
  escalate --> estimate
  estimate --> review: interrupt()
  review --> [*]: dentist approves / rejects
  retake --> [*]
```

## Highlights

- **A landing page with a jaw grown from code.** 28 teeth and see-through gums, no 3D model file. It opens, chomps,
  flattens into a map of the mouth, lets you fly inside and turns into an X-ray, all tied to the scroll position.
  The words show after about 230 KB, a frame costs at most 8.6 ms on integrated laptop graphics, and machines without
  a graphics card get still pictures ([how it works](docs/landing-page.md)).
- **A try-on that keeps your photo on your phone.** Take a picture, even in a dim room or of only your mouth, and scroll from
  today to ideal: your own teeth, cleaned, then in line, then whiter, each with its price. A high canine comes down, a gap
  closes, a tooth comes out from behind its neighbour, and the page says which one moves by how many millimetres. All of it is
  drawn from the photo's own pixels, so "braces don't whiten" and "your face stays as it is" are
  [tests](apps/web/src/tryon/simulate.test.ts), not promises ([why](docs/adr/0006-a-try-on-changes-your-own-teeth.md)).
- **A look painted by AI, only if you press for it.** A picture model repaints the teeth: cleaned, straight, a gap closed,
  veneers or whiter. The button says that the photo leaves and what it costs (about ₹4, with your own key), and a
  picture that's paid for stays in your browser. Our code decides which teeth may change, refuses a picture in which
  anything else did, and takes the colour back to what the treatment can do ([why](docs/adr/0010-a-model-paints-only-when-you-press.md)).
- **Crooked teeth, measured in millimetres.** A small network in the browser outlines every tooth in the photo, and our code
  lays a regular 3D jaw over them and measures who's out of line. The photo shows the outlines before anything is sent, the
  server gets numbers and finds the words ([why](docs/adr/0008-the-phone-measures-the-teeth.md)).
- **Vision screening with an honest contract.** Closed-vocabulary findings, per-observation confidence, and a
  mandatory image-quality gate, so a bad photo gets "please retake" instead of invented findings. If the model
  doesn't answer, the scan still ends: it says that nobody has looked yet, keeps the photo, and one press asks again.
  Temperature 0 with a fixed seed, so the same photo gets the same result (the old prototype picked one of six
  canned reports at random).
- **Hybrid RAG done properly.** Heading-aware chunks with contextual headers → `bge-small` embeddings
  (pgvector HNSW) plus Postgres full-text search → reciprocal rank fusion → MiniLM cross-encoder rerank →
  numbered citations. Retrieved text is screened for prompt injection before it reaches the model.
- **Agent with human-in-the-loop.** LangGraph graph with a validator→redraft loop and an `interrupt()` for
  dentist approval. Agent trajectories are asserted in tests. Against a real 3.8B model, the draft proposed
  aligners *and* bonding for one small gap (₹88,500–272,000). The least-invasive rule moved aligners to
  alternatives (₹16,500–43,000), and a regression test now pins it ([ADR 5](docs/adr/0005-deterministic-rails-around-the-agent.md)).
- **Streaming everywhere.** Upload progress and chat tokens stream over SSE. If a post-stream guardrail rewrites
  the answer, a `replace` event corrects the UI.
- **LLMOps.** Eval harness with CI gates, OpenTelemetry spans with GenAI attributes, per-call usage records
  (latency, tokens, schema-repair rate), and an in-app metrics dashboard.
- **MCP server.** The clinic tools (`search_knowledge`, `estimate_cost`, `pending_reviews`,
  `list_treatments`) are exposed to any MCP client, such as Claude Desktop or IDE agents, through the same
  service layer as the REST API. They read and never approve: only a signed-in dentist reviews a plan.
- **Privacy by default.** The browser redraws a photo before sending it, so its location never leaves the phone. The
  server re-encodes it again, stores it privately, and serves it only to its owner or their clinic. PII is redacted before any model call. Share links are opt-in, need explicit
  consent, expose only images and scores, and can be revoked.
- **Your own AI, if you like.** Google, OpenAI, Anthropic or OpenRouter with your key, or the Ollama on your own computer, also
  on the hosted site: the page carries the questions there and the answers back ([how](services/api/src/smileos/llm/relay.py)). The page says
  roughly what a photo costs and who gets it before you send it. Your key stays in your browser: the server uses it for one
  request and never stores or logs it, and a test looks for it in the database, the logs, the traces and the errors.
- **Production hygiene.** Strict typing (pyright, TS `strict`), over 450 backend tests at 95% coverage and 275 for the
  web app, Playwright tests of the landing page, the full patient-to-dentist journey, the try-on and the online version, Alembic
  migrations, multi-stage non-root images with baked-in model weights, SBOM and provenance attestations, CodeQL and
  Dependabot.

## Evaluation

`uv run python -m evals.run --store postgres`, in CI on every pull request. It searches 79 chunks in Postgres, the way
the app does, and scores at the document level. There are 32 questions the way a patient would ask them, and 16 single
words that a dentist would type ("erythroplakia"):

| Retriever | Questions: Recall@5 | Hit@1 | MRR | Words: Hit@1 | MRR |
|---|---|---|---|---|---|
| Dense (bge-small, pgvector) | 0.969 | 0.906 | 0.926 | 0.625 | 0.756 |
| Sparse (Postgres full text) | 0.865 | 0.719 | 0.808 | 0.938 | 0.969 |
| Hybrid (RRF) | 0.943 | 0.844 | 0.899 | 1.000 | 1.000 |
| Dense + cross-encoder rerank | 0.974 | 0.938 | 0.959 | 1.000 | 1.000 |
| **Hybrid + cross-encoder rerank** (the app) | **0.974** | **0.938** | **0.959** | **1.000** | **1.000** |

Dense search is weak on single clinical words and sparse search on questions. The reranker makes up for both, so with it
the sparse half adds nothing here: it looks at 20 of only 79 chunks. The sparse half stays for a larger library, and that's
a guess until there is one.

These count *articles*. The model gets five *passages*, and several can be from the same article. Counted that way, the app
hands over 0.906 of the right articles on these questions, and 0.950 on 20 others that need two articles each.

Safety suite (deterministic, gated at 100%): triage escalation recall, the diagnostic-language filter, and
injection detection. The first run caught a real false positive ("...whether this is an infection"), now fixed
and covered by a regression test.

Answer quality (nightly, not gated): `qwen2.5:3b` answers eight questions, and MiniCheck, a small model that only checks
facts, looks for each sentence in our library. MiniCheck had to pass an exam first: it gets 0.922 of 64 true and subtly wrong
sentences right. The language model that was the judge before got 0.516, because it called nearly everything wrong
([ADR 13](docs/adr/0013-a-small-model-checks-the-answers.md)).

| | Last night with the new judge |
|---|---|
| Sentences that our library backs | 0.571 |
| Sentences with a source beside them | 0.381 |

That's a model small enough for a free machine, and it isn't good enough: asked for the capital of France, it says Paris
instead of saying that our library doesn't cover it. The old judge had counted that as a perfect refusal.

What our two other prompts get out of a model, from one run each on 26 December 2026 (`--suite photos,plans`). The
photos are 12 pictures of three people who don't exist, half of them mirrored, so we know what's in their mouths:

| | `gemma3:4b` | `qwen2.5vl:3b` for photos, `qwen2.5:3b` for plans | `gemini-3.8-flash` |
|---|---|---|---|
| Things noticed that are there | 0.30 | 0.00 | **0.90** |
| Right about left and right, where it named a side | never named one | never named one | 7 of 7 |
| Things noticed that aren't on our list, per photo | 0.75 | 0.00 | 0.75 |
| Half of the photos took less than | 139 s | 71 s | 4 s |
| Plan steps that cite their own article | 0.913 | 0.913 | not run |
| Things noticed that the plan does something about | 0.909 | 0.909 | not run |

Small models write a decent plan, but can't be trusted to look at teeth. Gemini Flash can: it missed 2 of 20 things, decay once and
sore gums once, each in one photo of somebody where it did see them in another. Of its 9 extras, 5 were gaps between teeth, and our
drawn people do have narrow ones in the lower row. Receding gums, which it saw 3 times, aren't there. Twelve drawn photos are a
small exam, and say nothing yet about real ones.

## Quickstart

**Requirements:** Docker. Optionally [Ollama](https://ollama.com) for real model output.

```bash
# Deterministic demo with a stub LLM (no model download):
docker compose -f compose.yaml -f compose.e2e.yaml up --build
# Real local models: pull a small vision model, then start the default stack
ollama pull gemma3:4b
docker compose up --build
```

On Linux, containers can't reach your Ollama by themselves. Start it with
`docker compose -f compose.yaml -f compose.linux.yaml up --build` instead. Another model: `VISION_MODEL=… CHAT_MODEL=…`.

No model and no graphics card? Start it all the same, and pick **Your own key** under "Which AI looks at it?" on the scan page.

Open http://localhost:5173. There is nothing to sign in to: **Try it yourself** opens the patient side, and the
switch at the top opens the clinic side, with the review queue and metrics. If port 5173 is taken:
`WEB_PORT=5174 docker compose up`.

**On your phone, with its camera:** `docker compose -f compose.yaml -f compose.phone.yaml up --build`, then open
`https://<this computer's address>:5443` in the same Wi-Fi. The certificate is made on this computer, so the phone warns
once. There's no sign-in: everyone in that Wi-Fi can open it.

### Local development

```bash
docker compose up -d db
cd services/api && cp .env.example .env && uv sync && uv run alembic upgrade head
uv run uvicorn smileos.main:app --reload          # http://localhost:8000/docs
cd apps/web && cp .env.example .env && pnpm install && pnpm dev
```

| Task | Command |
|---|---|
| API checks | `uv run ruff check . && uv run pyright && uv run pytest` |
| API + DB integration tests | `TEST_DATABASE_URL=postgresql+asyncpg://smileos:smileos@localhost:5432/smileos_test uv run pytest` |
| Evals | `uv run python -m evals.run` (`--group judge … --suite answers` for the answers) |
| Web checks | `pnpm lint && pnpm typecheck && pnpm test` |
| Landing page pictures | `pnpm stills` (with `pnpm dev` running, on a computer with a graphics card) |
| E2E | `docker compose -f compose.yaml -f compose.e2e.yaml up -d --build --wait && pnpm test:e2e` |
| The online version | `pnpm dev --mode example`, and `pnpm test:online` for its browser test |
| Record its answers again | `uv run python -m examples.record` |
| Regenerate API types | `uv run python -m smileos.openapi > ../../apps/web/openapi.json && pnpm gen:api` |
| MCP server | `uv run smileos-mcp` (stdio) or `--http` |
| Re-index knowledge | `uv run smileos-ingest` |

## Repository layout

```
apps/web/              React 19 · Vite · TypeScript (strict) · TanStack Query · shadcn/ui
  src/jaw/             the 3D jaw, made in code with three.js and shared by the landing page and the app
  src/landing/         the landing page: React Three Fiber · GSAP · Lenis
  src/stage/           the jaw on every app screen: map, close-ups, score chart
  src/teeth/           finds every tooth in a photo and measures how straight they stand, on the device
  src/tryon/           the try-on: moves and recolours the teeth in your photo, on the device
  src/components/paint the painted looks: what's sent, and the pictures that this browser keeps
  src/example/         three smiles to borrow, and recorded answers for a build without a server
services/api/          FastAPI · Python 3.12 · uv · Pydantic v2 · SQLAlchemy 2 · Alembic
  src/smileos/         api · services · vision · imaging · painting · rag · agents · guardrails · llm · mcp
  knowledge/           15 sourced patient-education articles + treatment catalog & clinic price sheets
  evals/               datasets, thresholds, runner
  examples/            records the answers for a web app without a server
  tests/               unit, agent, LLM-client, API integration, stub LLM for e2e
docs/                  ROADMAP.md (where this is going) · landing-page.md · adr/ (design decisions) · history/
infra/                 what runs on AWS, in Terraform
deploy/                sets AWS up, or a server of your own
.github/workflows/     ci · nightly-evals · release · deploy · codeql
```

## Under strain

What a company would ask before it goes live. All of it runs [in CI](.github/workflows/strain.yml), and each of the first three
found something that the usual tests had missed.

| We try | It has to | What it found |
|---|---|---|
| 20 visitors at once, and two questions a second, on one core and 2 GB ([k6](services/api/load/visitors.js)) | Answer a question within 1.5 s and a page within 0.3 s, for 95 of 100 | A question took up to a minute, and "are you alive?" 10 s. The search models used a thread for every core of the host and stood in everybody's way. Now 1.1 s and 0.04 s |
| The same | Fail less than once in 100 | A new visitor's first page could fail, when two of its requests both wrote down who that is |
| Cutting the database, and a deploy in the middle of a scan ([drills](services/api/tests/test_drills.py)) | Give an honest answer, and go on by itself | A deploy ended a running scan without a word. Now it's allowed to finish, or the person is told |
| Thousands of odd requests, made up from our own schema ([Schemathesis](services/api/tests/fuzz.py)) | Never crash, and only answer what the schema says | Nothing |
| Known holes in the image and mistakes in the Terraform files (Trivy) | Have none that's serious and can be fixed | Containers that ran as root. Two findings are [declined, with the reason](.trivyignore) |

The times are from one run on a laptop, held to one core.

## Known limitations

- **There are no accounts.** A visitor is a random id in their browser, so clearing its storage loses their scans. The server
  verifies tokens from an outside sign-in provider already, so adding accounts is mostly work on the web side.
- **Small local models can't read teeth.** `gemma3:4b`, which the default stack uses, noticed 30% of what was there and made
  up decay in most photos. `qwen2.5vl:3b` noticed nothing, not even marked decay. So "nothing stood out" from one of them means very
  little. Bring a key for a larger model to have a photo looked at: Gemini Flash noticed 90%.
- **The two Mumbai clinics are placeholders.** Their price ranges follow published starting prices where there are any
  ([sources](docs/landing-page.md#where-the-mumbai-prices-come-from)); the rest are estimates.
- **The whitening preview is classical segmentation** (Lab colour, and the hole in the red of lips and gums). It's
  measured on [six photos of made-up people](apps/web/scripts/people/README.md) in four kinds of light, where it finds
  79 to 97% of the lit teeth, and under 4% of what it marks isn't one. It hasn't been measured on real people or in
  profile. Where it finds no open mouth, there is no preview. It only simulates whitening, not orthodontic or
  restorative outcomes.
- **We've only looked at the try-on on people we made up:** four of them, from the front, from the side, in the dark and from close
  up. It moves the six front teeth of each row. It can't mend a chip or fill a gap where a tooth is missing, and where a neighbour
  hides a part of a tooth, it guesses a natural one. A tooth that it didn't find stays, and the page names it.
- **Painted looks have hardly been tried for real.** Four pictures of people we made up: a cleaning, straight teeth, veneers and a
  closed gap. Whiter has only been tested with a stand-in. The model guesses whatever the photo doesn't show.
- **How straight teeth are is measured in one photo from the front.** On 87 clinic photos that we sorted by eye, it flags 13 of 16
  clearly crooked mouths, 5 of 26 slightly crooked ones and 5 of 45 straight ones. It can't see how the jaws bite.
- **Findings are only as good as the vision model.** Small local models miss subtle issues; that's why
  everything is framed as screening, and a dentist reviews every plan. A real sore that a model calls mild is a note on the
  list and stops nobody.
- **The knowledge base is a curated set of summaries** written for this project, citing NHS, NIDCR, ADA, AAO and
  AAP pages. It is not a clinical guideline corpus.
- The rate limiter is in-process (single replica). Swap in Redis to run several replicas.

## Not a medical device

SmileOS is a portfolio project. It does not diagnose, and it is not a substitute for professional dental care.
