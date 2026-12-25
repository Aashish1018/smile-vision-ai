# SmileOS as the record of one mouth (superseded)

> This was the plan for one day. On 25 December 2026 the direction became [trying treatments on](../ROADMAP.md).
> What stayed: phase 0, the safety laws in `CLAUDE.md`, and saying which treatments can't be undone.
> What didn't: having no score and no picture of a future smile.

> **SmileOS becomes the memory of one mouth.** It belongs to the person, follows them between dentists, and shows
> which choices can't be undone before anyone makes them.

Click through it: [`docs/prototype/index.html`](../prototype/index.html) (open the file in a browser).
The previous plan, fully completed, is in [`history/2026-rebuild-log.md`](2026-rebuild-log.md).

## The turn

Today SmileOS is a funnel. One photo goes in, a score and a costed plan come out, a dentist approves it, and the story
ends. That is a crowded shape: SmileMate, from DentalMonitoring, is a white-label photo consultation that a dentist's
review praises for [bringing in leads for aligners and veneers][smilemate].

The harder problem sits on the other side of the desk. When 43 patients were each examined by several dentists, only
[22% of the teeth that got a treatment recommendation got a unanimous one][agree]. The study is from 1993, so read it
as evidence of the problem and not of its size today. A patient hears one opinion, with one price, from the person who
will be paid for it, and some of the options remove enamel that never comes back.

So the main character changes from the scan to the mouth.

| Today | Reimagined |
|---|---|
| A scan, then another unrelated scan | One record per mouth, tooth by tooth, over years |
| A 0 to 100 aesthetics score | No score. What was noticed, by whom, and whether a dentist confirmed it |
| One AI plan to approve or reject | Several paths side by side, and waiting is always one of them |
| Cost of doing it once | Cost over 1 to 30 years, because bonding and veneers get redone |
| Whitening preview as the hook | "One-way door" labels as the hook |
| Dentist works a queue alone | Dentist and patient look at the same map in the chair |
| Belongs to a clinic | Belongs to the person, who lets clinics in |

## The five screens

1. **My mouth.** All 32 teeth on one map with a timeline. Teeth the camera didn't reach are drawn hollow, because
   "not seen" and "nothing wrong" are different facts.
2. **Paths.** Each option says what it settles, what it costs over the years, and which doors it closes. No picture of
   a future smile, because nobody can promise one.
3. **Check a quote.** Paste any clinic's quote. Every line is held against the record: which teeth have something
   noted, which don't, what can't be undone, and what to ask. It gives questions, never accusations.
4. **In the chair.** The dentist answers "I see it", "Not there" or "Can't tell yet" for each mark. That answer is the
   record. The AI's reading was only a prompt.
5. **When it's serious.** A possible lesion clears the screen. No paths, prices or previews, only how to get seen.

## Taking "OS" literally

The name earns itself if the architecture works like an operating system: a small trusted core, and everything clever
kept outside it.

```mermaid
flowchart TB
  subgraph Outside["Outside the core: can be wrong"]
    V[Vision model] ; Q[Quote reader] ; A[Any AI client over MCP]
  end
  subgraph People
    P[Patient] ; D[Dentist]
  end
  V & Q & A -->|notice · propose| K
  P -->|tell · choose| K
  D -->|confirm · rule out| K
  subgraph K["Core: plain code, no model"]
    L[(Record<br/>append-only claims)] --> T[Triage] --> F[Paths<br/>doors · order · cost]
  end
  K --> M[Map · Paths · Quote · Chair]
```

**A claim** is the only thing the record stores: *what*, *where* (a tooth number or a wider region), *who said so*,
*how sure*, and *the evidence*. Claims are never edited. A newer one replaces an older one, and the map at any date is
computed by replaying them.

| Who | Can write | Can never write |
|---|---|---|
| Model or agent | `noticed`, a proposed path | `confirmed`, `ruled_out`, a price, a treatment code |
| Patient | `told`, a chosen path | `confirmed`, `ruled_out` |
| Dentist | `confirmed`, `ruled_out`, `needs_another_look` | someone else's claim |

**A door** is a new field on every treatment in `knowledge/catalog.yaml`: `open`, `reversible`, `commitment` or
`one_way`, next to a lifespan range. Both come from the knowledge articles, which already say that bonding lasts 3 to
10 years and that a veneer is not reversible. Paths and long-run cost are then arithmetic.

## What I would remove

- **The aesthetics score.** It measures nothing clinical. Before phase 0, a photo with a likely lesion and nothing else
  scored **100 out of 100**, because no dimension counts lesions. Escalated scans no longer get one; the rest still do.
- **The model as plan author.** Code already overrides its codes, order, duplicates and prices. Let code build the
  paths and let the model explain them. LangGraph and its checkpoints then have no job, and can go once paths ship.
- **Whitening as the headline.** Keep it as a small tool that declines when unsure.
- **Public before/after links.** Replace them with a record you hand to a dentist.

What stays is good: rule-based triage, the closed catalogue, cited retrieval with its evals, the OpenAI-compatible
model client, private photo storage, and the shared service layer.

## Phase 0: close the gaps first (done)

Reading the code against its own rules turned these up. Each one now has a test in
`services/api/tests/test_safety_laws.py` that failed before its fix.

| # | What used to happen | What happens now |
|---|---|---|
| 1 | An edited plan skipped validation. A possible-lesion case was edited to eight uncited veneers with the summary "You have oral cancer", and was approved. | An edit follows the draft's rules: same menu, sources, order and wording. A refused edit says why and leaves the review open. |
| 2 | Any MCP client could approve a care plan as "the dentist". | The approval tool is gone, and the review service refuses any agent. HTTP mode has no sign-in, so it is pinned to the local machine. |
| 3 | The vision model's own text reached the patient without the wording filter. | Every text field of a scan and a plan is reworded, and stays within its length limit. |
| 4 | A possible-lesion scan still got a whitening preview and a score. | An escalated scan has no preview, score, share link or price. |
| 5 | Only the latest chat question was stripped of personal details. | Earlier turns are stripped too. |
| 6 | A treatment missing from a clinic's price sheet silently dropped out of the total. | It is listed as "Price not listed", and the total says it is incomplete. |

Rules 3 and 4 are also applied when a scan is read, so scans saved earlier follow them.

One limit is deliberate: an edit can only use treatments that match something noted in the photo. A dentist who sees
something new in person can't add it yet. That needs the dentist's own claims, which arrive with phases 1 and 4.

## Phases

The order follows one finding. In a 2026 study using phone photos, a small detector trained on 229 images found and
numbered front teeth well (F1 0.92), but an untuned vision model was poor at naming a fracture (0.23) or decay (0.25)
([OMNI-Dent][omni]). Those two scores rest on few cases, but they are reason enough: **SmileOS has to be useful even
when the AI sees nothing.** Record, paths and quote check come before better vision.

| Phase | What ships | Done when |
|---|---|---|
| **1. The record** | Claims table and replay, scans migrated to *looks*, the map and timeline, score removed. Existing findings land on regions, not invented tooth numbers. | Replaying the log at any date gives the same map every time, and an agent writing `confirmed` is refused by the database itself |
| **2. Doors and paths** | `door` and `lifespan` in the catalogue, paths built by code, waiting always included, cost over time | No one-way step appears without a claim behind it; none at all when triage says see a dentist |
| **3. Check a quote** | Paste text first, then a photo of the paper | On a labelled set of quotes, every tooth number and price is read exactly or flagged as unread, never guessed |
| **4. In the chair** | Per-tooth answers on a shared screen, plan editing, visit summary to take home | A full visit runs in Playwright; the patient's map updates from the dentist's answers alone |
| **5. Better looks** | Five guided angles, last photo as a ghost overlay, mouth cropped on the phone so the face is never uploaded, a tooth finder | Tooth finder reaches F1 0.90 on held-out people. Below that, marks stay on regions |
| **6. Yours to carry** | Full export, revocable clinic access, read-and-propose MCP, a public tally of how often "likely" was right | A record leaves one install and opens in another with nothing lost |

The three smaller jobs suggested earlier fit like this: **dentist editing** joins phase 4, now that gap 1 is closed,
**the whitening leak** shrinks to "decline when unsure", and **shared rate limits** wait until a second server exists.

## Before any real patient uses it

- **It would probably be regulated.** FDA guidance from January 2026 leaves software that analyses a medical image to
  produce findings [as a device][fda], and patient-facing tools outside the decision-support exemption. India's
  regulator [finalised its own software guidance in 2026][cdsco]. Calling it "screening" does not settle this. It needs
  qualified advice; this plan assumes a demo.
- **Privacy duties have a date.** India's data protection rules bring consent notices, breach reporting, erasure and
  children's data duties into force in [May 2027][dpdp]. An append-only record must still be erasable: deleting a
  person removes their claims and photos entirely.
- **Clinical content needs a clinician.** Door labels, lifespans and triage thresholds are mine and the repository's
  until a dentist signs them.
- **Check licences before using** the AlphaDent photo set (its paper says "open" without naming the licence) or
  hosting MediaPipe's face model.

## The one number

**Every one-way step has a dentist-confirmed reason behind it: 100%, or the build fails.** Next to it, publish how
often dentists agreed with "likely". Scans processed and plans approved are not goals.

[smilemate]: https://dentaleconomics.com/science-tech/article/14213501/product-review-smilemate-by-dentalmonitoring
[agree]: https://pubmed.ncbi.nlm.nih.gov/8501287/
[omni]: https://arxiv.org/html/2602.07041
[fda]: https://www.dlapiper.com/en-am/insights/publications/2026/01/fda-updates-its-clinical-decision-support-and-general-wellness-guidances-key-points
[cdsco]: https://www.emergobyul.com/news/india-cdsco-finalizes-guidance-medical-device-software
[dpdp]: https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/
