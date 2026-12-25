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
  const notes = findings.observations?.length ?? 0;
  return notes ? ["Nothing urgent spotted,", count(notes, "note").toLowerCase()] : ["Nothing stood out,", "keep brushing"];
}
