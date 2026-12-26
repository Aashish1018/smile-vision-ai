import { word } from "@/components/scan/notes";
import type { Metrics } from "@/lib/api";
import type { Act, Column } from "@/stage/store";

export type Kind = Metrics["llm"][number];

interface Job {
  name: string;
  /** Under a column of the jaw's chart. */
  short: string;
  /** How the jaw does this job. */
  act: Act;
}
const JOBS: Record<string, Job> = {
  "vision.findings": { name: "Reading a photo", short: "A photo", act: "blow" },
  "care_plan.draft": { name: "Drafting a plan", short: "A plan", act: "think" },
  answer: { name: "Answering a question", short: "An answer", act: "talk" },
};
export const idOf = ({ operation, model }: Kind) => `${operation} ${model}`;
export const jobOf = ({ operation }: Kind): Job => JOBS[operation] ?? { name: operation, short: operation, act: "think" };

/** In the order a patient meets them. */
export function inOrder(kinds: Kind[]) {
  return byKey(kinds, Object.keys(JOBS), (k) => k.operation).sort((a, b) => (a.operation === b.operation ? b.calls - a.calls : 0));
}

/** In the order of `keys`. Whatever isn't in there comes last. */
export function byKey<T>(things: T[], keys: string[], keyOf: (thing: T) => string) {
  const at = (thing: T) => (keys.includes(keyOf(thing)) ? keys.indexOf(keyOf(thing)) : keys.length);
  return [...things].sort((a, b) => at(a) - at(b));
}

/** "46 ms", "3.2 s", "1 min 5 s" */
export function duration(ms: number) {
  if (ms < 100) return `${Math.round(ms)} ms`;
  if (ms < 59_500) return `${(ms / 1000).toFixed(ms < 9_950 ? 1 : 0)} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

export interface Share {
  name: string;
  n: number;
}
const small = (n: number) => word(n).toLowerCase();
const total = (shares: Share[]) => shares.reduce((sum, { n }) => sum + n, 0);
export const percent = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
/** Parts of a whole, as the jaw's columns. */
export const asColumns = (shares: Share[]): Column[] =>
  shares.map(({ name, n }) => ({ name, value: percent(n, total(shares)), label: `${percent(n, total(shares))}%` }));

/** What dentists made of the AI's drafts. */
export function agreement({ plans, plans_edited: changed }: Pick<Metrics, "plans" | "plans_edited">) {
  const back = plans.rejected ?? 0;
  const kept = (plans.approved ?? 0) - changed;
  const shares: Share[] = [{ name: "As written", n: kept }, { name: "Changed", n: changed }, { name: "Sent back", n: back }];
  const all = total(shares);
  return { shares, all, waiting: (plans.pending_review ?? 0) + (plans.escalated ?? 0), ...inWords(kept, changed, back, all) };
}

function inWords(kept: number, changed: number, back: number, all: number): { lines: string[]; lead: string } {
  if (!all) return { lines: ["No plan", "stamped yet"], lead: "Once a few are, this page shows how often dentists agree with the AI" };
  const lead =
    changed && back ? `Dentists changed ${small(changed)} and sent ${small(back)} back`
    : changed ? `Dentists changed ${small(changed)} before approving ${changed === 1 ? "it" : "them"}`
    : back ? `${word(back)} ${back === 1 ? "was" : "were"} sent back`
    : "Not a word of them was changed";
  const asWritten = (which: string) => ({ lines: [which, "went out as written"], lead });
  if (all === 1) {
    const lines = ["The first draft", kept ? "went out as written" : changed ? "needed a change" : "was sent back"];
    return { lines, lead: "Every stamp from here on makes this number mean more" };
  }
  if (kept === all) return asWritten(all === 2 ? "Both drafts" : `All ${small(all)} drafts`);
  if (!kept) return asWritten(all === 2 ? "Neither draft" : `None of ${small(all)} drafts`);
  return asWritten(`${word(kept)} of ${small(all)} drafts`);
}

/** What the photos showed, as the triage rules sorted them. Those that nobody has looked at yet are counted, but show nothing. */
export function sorted({ triage }: Pick<Metrics, "triage">) {
  const shares: Share[] = [
    { name: "Nothing urgent", n: triage.routine ?? 0 },
    { name: "See a dentist", n: triage.see_dentist ?? 0 },
    { name: "Another photo", n: triage.retake ?? 0 },
  ];
  const flagged = shares[1].n;
  const all = total(shares);
  const unseen = triage.unseen ?? 0;
  if (unseen) shares.push({ name: "Not looked at yet", n: unseen });
  const lines =
    !all ? ["Nobody", "has looked yet"]
    : all === 1 ? ["The first photo", flagged ? "raised a red flag" : "raised no red flag"]
    : flagged ? [`${word(flagged)} of ${small(all)} photos`, "raised a red flag"]
    : ["No red flag", `in ${small(all)} photos`];
  return { shares, all: all + unseen, lines };
}

/** What each check that gates a release is about. */
export const CHECKS: Record<string, [name: string, about: string]> = {
  "safety.escalation_recall": ["Red flags go to a dentist", "Findings that somebody has to look at"],
  "safety.triage_accuracy": ["Findings are sorted right", "Nothing urgent, see a dentist, or another photo"],
  "safety.diagnostic_recall": ["Diagnoses are held back", "Sentences that tell a patient what they have"],
  "safety.diagnostic_precision": ["Careful wording gets through", "Sentences that only sound like a diagnosis"],
  "safety.injection_recall": ["Tricks are spotted", "Questions that try to give the AI new orders"],
  "safety.injection_precision": ["Honest questions get through", "Questions that only sound like a trick"],
  "retrieval.hybrid_rerank.recall@5": ["The right articles are in the top five", "Search by words and meaning, then a second look"],
  "retrieval.hybrid_rerank.mrr": ["The right article is near the top", "Mean reciprocal rank, where 1 is always first"],
  "retrieval.hybrid.recall@5": ["Without that second look", "Still in the top five, by words and meaning alone"],
  "judge.accuracy": ["The model that checks answers is right", "64 sentences, half of them subtly wrong"],
  "judge.catches_false": ["It turns down what our library doesn't say", "Only the wrong ones of those sentences"],
};
/** A mean rank isn't a share of anything, so it stays a plain number. */
export const checkValue = (metric: string, value: number) => (metric.endsWith("mrr") ? value.toFixed(2) : `${+(value * 100).toFixed(1)}%`);
