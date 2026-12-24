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
    sure: `${Math.round(o.confidence * 100)}% sure`,
  }));
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** "Two notes." The screening never returns more than twelve. */
export const countNotes = (n: number) => `${WORDS[n] ?? n} note${n === 1 ? "" : "s"}.`;
