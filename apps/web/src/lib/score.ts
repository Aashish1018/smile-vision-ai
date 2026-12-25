import type { Scan, Treatment } from "@/lib/api";
import { SCORE_PARTS } from "@/lib/labels";

export type Scores = NonNullable<Scan["scores"]>;
type Deductions = Scan["deductions"];
type Part = Exclude<keyof Scores, "overall">;

/**
 * The score once these treatments have done what they can, or today's without any. The sum is the API's
 * (`vision/scoring.py`): a part loses the points of its worst note, and the whole loses what all its parts lost.
 */
export function scoreWith(deductions: Deductions, codes: string[] = []): Scores {
  const lost = Object.fromEntries(SCORE_PARTS.map(({ key }) => [key, 0])) as Record<Part, number>;
  for (const { dimension, points, after } of deductions) {
    const left = Math.min(points, ...codes.map((code) => after[code] ?? points));
    lost[dimension] = Math.max(lost[dimension], left);
  }
  const parts = Object.fromEntries(SCORE_PARTS.map(({ key }) => [key, 10 - lost[key]])) as Record<Part, number>;
  return { ...parts, overall: Math.max(1, 10 - Object.values(lost).reduce((a, b) => a + b, 0)) };
}

/** The parts of a score as columns of the jaw's chart. */
export const toColumns = (scores: Scores) => SCORE_PARTS.map(({ key, name }) => ({ name, value: scores[key] * 10, label: String(scores[key]) }));

/** How much a treatment adds to what's already picked. */
export const lift = (deductions: Deductions, code: string, picked: string[] = []) =>
  scoreWith(deductions, [...picked, code]).overall - scoreWith(deductions, picked).overall;

/** The treatments that would lift the score, the biggest lift first. They come gentlest first and stay so where two lift the same. */
export const lifts = (deductions: Deductions, treatments: Treatment[]) =>
  treatments.filter(({ code }) => lift(deductions, code) > 0).sort((a, b) => lift(deductions, b.code) - lift(deductions, a.code));

/** Adds a treatment, or takes it out again. One that has nothing left to add makes room: nobody needs aligners and braces. */
export function pick(deductions: Deductions, picked: string[], code: string): string[] {
  if (picked.includes(code)) return picked.filter((c) => c !== code);
  return picked.reduce((all, c) => {
    const others = all.filter((x) => x !== c);
    return lift(deductions, c, others) > 0 ? all : others;
  }, [...picked, code]);
}

/** Porcelain and resin fronts are for teeth that show. */
const FRONT_ONLY = ["VENEER", "BONDING"];

/**
 * What a treatment costs for this mouth, or null when the clinic hasn't named a price. A price per tooth counts for every
 * tooth in the notes that it helps with. `of` says what it's for, if that isn't plain.
 */
export function costFor({ code, unit, low, high }: Treatment, { deductions, findings }: Scan) {
  if (low == null || high == null) return null;
  // Nobody can tell from a photo how many quarters of a mouth need it.
  if (unit === "quadrant") return { low, high: high * 4, of: "1 to 4 quarters of the mouth" };
  if (unit !== "tooth") return { low, high, of: "" };
  const named = deductions.filter((d) => code in d.after).flatMap((d) => findings.observations![d.observation].teeth);
  const teeth = new Set(named.filter((fdi) => !FRONT_ONLY.includes(code) || fdi % 10 <= 4)).size;
  return teeth ? { low: low * teeth, high: high * teeth, of: teeth === 1 ? "1 tooth" : `${teeth} teeth` } : { low, high, of: "a tooth" };
}
