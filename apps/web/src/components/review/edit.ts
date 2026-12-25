import type { PlanDraft, PlanStep, Treatment } from "@/lib/api";
import { formatMoney } from "@/lib/labels";

/** What the API accepts in a plan. */
export const MOST = { steps: 6, ofOne: 32, words: 300, summary: 900 };

const UNITS: Record<string, [one: string, many: string]> = { tooth: ["tooth", "teeth"], quadrant: ["quarter", "quarters"] };
/** "1 visit" or "2 teeth". */
export function amount(n: number, unit: string) {
  const [one, many] = UNITS[unit] ?? [unit, `${unit}s`];
  return `${n} ${n === 1 ? one : many}`;
}

type Range = [low: number, high: number];
const find = (treatments: Treatment[], code: string) => treatments.find((t) => t.code === code);

/** What a step costs at this clinic, the way the API works it out. Null when the clinic hasn't named a price. */
export function costOf({ code, quantity }: PlanStep, treatments: Treatment[]): Range | null {
  const { low, high } = find(treatments, code) ?? {};
  return low == null || high == null ? null : [low * quantity, high * quantity];
}

export const totalOf = (steps: PlanStep[], treatments: Treatment[]): Range =>
  steps.reduce<Range>(([low, high], step) => {
    const cost = costOf(step, treatments);
    return cost ? [low + cost[0], high + cost[1]] : [low, high];
  }, [0, 0]);

export const money = ([low, high]: Range, currency: string) => `${formatMoney(low, currency)} to ${formatMoney(high, currency)}`;

/** Puts a treatment where it belongs in the clinical order. One that the AI had thought of keeps its reason and sources. */
export function addStep(draft: PlanDraft, treatment: Treatment, treatments: Treatment[], original: PlanDraft): PlanDraft {
  const { code, phase } = treatment;
  const known = [...original.steps, ...(original.alternatives ?? [])].find((s) => s.code === code);
  const step = known ?? { code, quantity: 1, rationale: "Added by your dentist", citations: [] };
  const later = draft.steps.findIndex((s) => (find(treatments, s.code)?.phase ?? 9) > phase);
  const at = later < 0 ? draft.steps.length : later;
  return {
    ...draft,
    steps: [...draft.steps.slice(0, at), step, ...draft.steps.slice(at)],
    alternatives: draft.alternatives?.filter((a) => a.code !== code),
  };
}

export const changeStep = (draft: PlanDraft, code: string, change: Partial<PlanStep>): PlanDraft => ({
  ...draft,
  steps: draft.steps.map((s) => (s.code === code ? { ...s, ...change } : s)),
});

/** Takes a step out. One that came from the AI's alternatives goes back there. */
export function removeStep(draft: PlanDraft, code: string, original: PlanDraft): PlanDraft {
  const left = [...(draft.alternatives ?? []).map((a) => a.code), code];
  return {
    ...draft,
    steps: draft.steps.filter((s) => s.code !== code),
    alternatives: original.alternatives?.filter((a) => left.includes(a.code)),
  };
}

export const isEdited = (now: PlanDraft, before: PlanDraft) => JSON.stringify(now) !== JSON.stringify(before);
