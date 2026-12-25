import type { Observation, Plan, Scores } from "./api";

export const DISCLAIMER =
  "AI screening aid, not a diagnosis. Only a licensed dentist can diagnose conditions after an in-person examination";

/** One sentence reads calmer without its full stop. Longer texts keep theirs. */
export const unstopped = (text: string) => text.replace(/^([^.]*)\.$/, "$1");

export const CATEGORY_LABEL: Record<Observation["category"], string> = {
  discoloration: "Discoloration",
  misalignment: "Crooked teeth",
  crowding: "Crowded teeth",
  spacing: "A gap",
  chipped_or_worn: "Chipped or worn",
  missing_tooth: "Missing tooth",
  gum_inflammation: "Red or puffy gums",
  gum_recession: "Gum recession",
  plaque_or_calculus: "Plaque or tartar",
  visible_decay: "Possible decay",
  soft_tissue_lesion: "A spot to show a dentist",
};

export const SCORE_LABEL: Record<Exclude<keyof Scores, "overall">, string> = {
  color: "Colour",
  alignment: "Alignment",
  spacing: "Spacing",
  tooth_integrity: "Tooth integrity",
  gum_health: "Gum health",
};

/** The five parts of a smile score, in the order they're always shown. */
export const SCORE_PARTS = (Object.keys(SCORE_LABEL) as (keyof typeof SCORE_LABEL)[]).map((key) => ({ key, name: SCORE_LABEL[key] }));

export const PLAN_STATUS: Record<Plan["status"], { label: string; tone: "neutral" | "warn" | "good" | "bad" }> = {
  pending_review: { label: "Awaiting dentist review", tone: "neutral" },
  escalated: { label: "Exam recommended, awaiting review", tone: "warn" },
  approved: { label: "Approved by your dentist", tone: "good" },
  rejected: { label: "Not approved", tone: "bad" },
  needs_retake: { label: "Photo retake needed", tone: "warn" },
};

/** Rupees are grouped the Indian way everywhere: ₹1,45,000. */
export function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Such as "19 Nov", or "Nov 2025" for another year. */
export function formatDay(iso: string) {
  const date = new Date(iso);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, thisYear ? { day: "numeric", month: "short" } : { month: "short", year: "numeric" });
}
