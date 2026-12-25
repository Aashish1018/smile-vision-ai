import type { Observation, Scan } from "@/lib/api";
import { CATEGORY_LABEL } from "@/lib/labels";
import type { Note } from "@/stage/store";

const ON_THE_GUMS: Observation["category"][] = ["gum_inflammation", "gum_recession"];

/** The findings as numbered notes: the same numbers on the page, on the jaw and on paper. */
export function toNotes(findings: Scan["findings"]): Note[] {
  return (findings.observations ?? []).map((o, i) => ({
    n: i + 1,
    teeth: o.teeth,
    gums: ON_THE_GUMS.includes(o.category),
    title: CATEGORY_LABEL[o.category],
    sure: o.measured ? "measured" : `${Math.round(o.confidence * 100)}% sure`,
  }));
}

const WORSE: Observation["severity"][] = ["mild", "moderate", "marked"];
/** Below this an AI is guessing (services/api/src/smileos/vision/schemas.py). */
const MIN_CONFIDENCE = 0.5;

/** The most serious note of every kind, in the order in which the kinds were noticed. Treatments have to fit its size. */
export function worstOf(findings: Scan["findings"]): Map<Observation["category"], Observation> {
  const worst = new Map<Observation["category"], Observation>();
  for (const o of findings.observations ?? []) {
    const before = worst.get(o.category);
    if (o.confidence >= MIN_CONFIDENCE && (!before || WORSE.indexOf(o.severity) > WORSE.indexOf(before.severity))) worst.set(o.category, o);
  }
  return worst;
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** "Two", or "14" when a word would be long. For the start of a sentence. */
export const word = (n: number) => WORDS[n] ?? String(n);
/** "Two points" */
export const count = (n: number, thing: string) => `${word(n)} ${thing}${n === 1 ? "" : "s"}`;

/** The newest photo that somebody looked at. One that was too dark, or that got no answer, doesn't lift an earlier warning. */
export const lastWord = (scans: Scan[]) => scans.find(({ triage }) => triage.level === "routine" || triage.level === "see_dentist");

/** What the screening makes of a photo, in a few words. Decided by the triage rules, not by the model. */
export function headline({ triage, findings }: Scan): string[] {
  if (triage.level === "retake") return ["Let's try", "another photo"];
  if (triage.level === "unseen") return ["The AI", "didn't answer"];
  if (triage.level === "see_dentist") return ["See a dentist first"];
  const [first, ...others] = findings.observations ?? [];
  if (!first) return ["Nothing stood out,", "keep brushing"];
  return [`${CATEGORY_LABEL[first.category]},`, others.length ? `and ${count(others.length, "more note").toLowerCase()}` : "nothing urgent"];
}

/** With fewer teeth than this in sight, there's no row to look at. */
const A_ROW = 4;
/** Were enough teeth found in this photo to show how they stand? */
export const standing = ({ teeth }: Pick<Scan, "teeth">) => (teeth?.teeth.length ?? 0) >= A_ROW;
