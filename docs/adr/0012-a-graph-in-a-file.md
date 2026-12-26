# 12. How treatments hang together is a graph, and the graph is a file

**Status:** accepted

## Context
A plan has to be in the right order: gums before braces, whitening before bonding. That order was a table of numbers in the
code. It was right, but it couldn't say why, and nobody would have noticed if an article had come to say something else.

## Decision
- **`knowledge/graph.yaml` holds the links**: what comes before what, what can't be undone, and what somebody is in for
  afterwards.
- **Every link quotes a sentence of our library.** A test looks each quote up in the passage that it names, so changing an
  article breaks the build until its links have followed.
- **Three links have no quote.** They say "ours" with a reason, no page shows them, and a test keeps their number from growing.
  A clinician has to confirm them.
- **The order is worked out from the links** with `graphlib`, which comes with Python and refuses links that go in circles.
  Another test holds the order that plans had before, so a new link can't move a treatment unnoticed.

## What was considered
- **Neo4j**, or a graph extension for Postgres. They pay off with links that change while the app runs, or too many to read.
  Ours are two dozen, change with an article, and should be reviewed like code.
- **Letting a model find the links in the articles.** Fast, but then the order of a plan would rest on something that a model
  said, which is what our laws forbid.
- **Following the links in search** ("GraphRAG"), so that a question about gums and veneers finds both articles. We tried it on
  20 questions that need two, and on the 32 old ones. The last of the five passages made room for the best linked one:

  | What the model gets | Two articles | Old questions |
  |---|---|---|
  | Search as it is | 0.950 | 0.906 |
  | With a linked passage | 0.975 | 0.948 |
  | With any passage of another article | 0.975 | 0.948 |

  The links did no better than plain variety, and a score that counts articles likes variety anyway. So search stays as it is.
- **Keeping the table.** It's shorter. It just can't be checked against anything.

## Consequences
- The library may say nothing about a treatment that can't be undone. The pages only repeat what it does say, and silence
  doesn't mean that it can be. Closing that gap is part of [step 7](../ROADMAP.md) and needs a clinician.
- How gentle a treatment is (`INVASIVENESS`) stays in the code, because no article ranks them.
