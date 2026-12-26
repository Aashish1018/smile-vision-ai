# The stack, and why each part is in it

A technology is here because something needs it, and a number says whether it does its job. For each: what it does, what was turned
down, the evidence, where it's weak, and the hardest question about it.

| | Its one job | Evidence |
|---|---|---|
| [FastAPI](#fastapi) | Typed requests, from the database to the browser | CI fails when the web app's types drift |
| [PostgreSQL and pgvector](#postgresql-and-pgvector) | Everything that has to be remembered, search included | Right article in the top five: 0.974 |
| [RAG](#rag) | Answers and plans that can name their source | Reranker: 0.943 to 0.974 |
| [LangGraph](#langgraph) | A plan that waits days for a dentist | It resumes from Postgres |
| [Knowledge graph](#the-knowledge-graph) | What has to come before what, and who says so | Every link quotes an article, or the build breaks |
| [Evals and a judge](#evals-and-a-judge) | Notices when the AI gets worse | The judge is right on 0.922 of 64 claims, the old one on 0.516 |
| [OpenTelemetry and MLflow](#opentelemetry-and-mlflow) | Where the time goes, and runs side by side | One request is one trace |
| [AWS and Terraform](#aws-and-terraform) | The whole app online, on demand | About $0.07 an hour, nothing when it's asleep |
| [k6, Schemathesis, Trivy](#tests-under-strain) | Finds what unit tests don't | Four real mistakes in their first hour |
| [PyTorch](#pytorch) | Our own tooth finder | Not trained yet, see below |

## FastAPI
**Turned down:** a TypeScript server. The imaging and AI libraries are Python's.<br>
**Weak spot:** one process with an event loop. Anything slow in it stops everybody.<br>
**"Isn't Python too slow for this?"** It was, and we measured it: 20 visitors on one core, and "are you alive?" took 10 seconds. The
cause wasn't Python but the search models, which ran in the event loop with a thread for every core of the host. Beside the loop and
with the right number of threads it's 0.04 seconds.

## PostgreSQL and pgvector
**Turned down:** a vector database such as Pinecone or Qdrant. Our library has 79 passages. A second system means a second backup, a second
bill, and two truths to keep in step.<br>
**Weak spot:** its word search ranks more simply than BM25.<br>
**"What happens at ten million passages?"** Then this answer changes. pgvector has an HNSW index for a few million, and the search
sits behind one interface (`rag/store.py`), so the swap is one class. Building it today would be for nobody.

## RAG
**Turned down:** a model that answers from what it knows. It can't say where from, and a plan step without a source isn't allowed here.
We also turned down **GraphRAG**, after trying it: following links found more, but so did adding any other article
([the table](adr/0012-a-graph-in-a-file.md)).<br>
**Weak spot:** the small free model that answers at night backs only about 6 in 10 sentences. The search isn't the problem, the model is.<br>
**"How do you know that the search is any good?"** 32 questions with known articles run on every change, in Postgres and not in memory. The
README once showed the wrong store's numbers. It shows the app's now.

## LangGraph
**Turned down:** Temporal, which is made for this but is a cluster of its own. And a plain function, which would lose a half-finished plan
at every deploy.<br>
**Weak spot:** its saved state is LangGraph's own format, so a big upgrade needs care.<br>
**"Is it an agent?"** Only a little, on purpose. The model proposes steps. Codes, order, prices and sources come from code, and only a
person can approve ([ADR 5](adr/0005-deterministic-rails-around-the-agent.md)).

## The knowledge graph
**Turned down:** Neo4j. Ours is two dozen links that change when an article does. In a file they're reviewed like code, and need no server.<br>
**Weak spot:** three links have no source yet and wait for a clinician. A test keeps that number from growing.<br>
**"So it's a YAML file. Why call it a graph?"** Because the plan's order is worked out from it with a topological sort, and a circle
is refused. What it isn't is a graph database, and the reason is above.

## Evals and a judge
**Turned down:** a language model as judge. Ours called nearly everything wrong and nobody had noticed, because nobody had tested the judge.<br>
**Weak spot:** 64 claims that we wrote ourselves. It misses one wrong sentence in eight.<br>
**"Who judges the judge?"** An exam: 32 true and 32 subtly wrong sentences. It runs every night, and the judge has to stay above 0.85.

## OpenTelemetry and MLflow
**Turned down:** Arize Phoenix and Langfuse, which don't compare training runs. Jaeger was here and is gone, because it knows nothing
about models.<br>
**Weak spot:** no span holds what somebody typed, so a bad answer has to be tried again to be understood.<br>
**"How do you know that nothing private is in there?"** A test sends a request with a marked word, key and link through the real app, and looks for
them in every span. FastAPI's own spans failed it, because an address holds the token of a shared scan. They're off.

## AWS and Terraform
**Turned down:** Kubernetes, whose control plane alone costs more than all of this, for one container. Lambda, where our limits and the
line to a visitor's own AI would live in many copies.<br>
**Weak spot:** one container, so there's no second one when it falls over. It hasn't run in a real account yet. The image has, with
the same limits.<br>
**"Where are your AWS keys?"** There are none. GitHub shows AWS a token that lasts minutes and says which branch it's from, and the role that it gets
can't make or change roles ([ADR 15](adr/0015-aws-that-sleeps.md)).

## Tests under strain
**Turned down:** trusting 480 green unit tests.<br>
**Weak spot:** 20 visitors for 45 seconds, from the same machine. That's a demo and not a launch.<br>
**"What did they find?"** Searches that froze the server, a first page that could fail for a new visitor, a deploy that cut off running
scans without a word, and a bare error when the database is away. [Each has a test now](../README.md#under-strain).

## PyTorch
**Its job:** find every tooth. Today SlimSAM does that. It's 10.4 MB, doesn't know what a tooth is, and has 250 lines of rules around it. On our exam it
finds 64% of the teeth and takes 6 seconds a photo, on a machine without a graphics card.<br>
**Where it stands:** `services/teeth` makes the pictures and has the network, the training and the exam. **It isn't trained yet, and the app
doesn't use it.** It replaces SlimSAM only if it finds at least as many teeth, is under 4 MB and three times as fast. If it loses, we
publish that.<br>
**"Why train on made-up people?"** We may not collect real mouths, and drawing outlines around thousands of teeth takes months. Our 3D
jaw knows the answer for every pixel. The risk is that made-up mouths don't teach real ones, which is why there's an exam.

## Not here, and why

| | |
|---|---|
| Kubernetes, SageMaker, Bedrock | More to run and to pay for than the app itself |
| Redis | The API is one instance. With a second one, the limits and the line to a visitor's own AI have to move there |
| Neo4j, a vector database | See above. Too little data to need them |
| Temporal | LangGraph keeps a waiting plan in Postgres |
| Phoenix, Langfuse, Jaeger | MLflow does it |
