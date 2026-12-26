import { count, toNotes, worstOf } from "@/components/scan/notes";
import type { Note } from "@/stage/store";
import type { Observation, Scan, Treatment } from "@/lib/api";
import { CATEGORY_LABEL, formatMoney } from "@/lib/labels";
import { teethFor, type Fix } from "@/stage/fixes";

/** A treatment, and the teeth the jaw shows it on. */
export interface Option {
  treatment: Treatment;
  fix: Fix;
}

/** What helps with one kind of thing: something that was noticed, or something people come in for. */
export interface Group {
  key: string;
  title: string;
  /** The numbers of the notes it's about. None when it isn't about a note. */
  notes: number[];
  options: Option[];
}

/** What people come in for, for when no photo says where to start. */
const AIMS: { key: string; title: string; codes: string[] }[] = [
  { key: "clean", title: "Checked and clean", codes: ["EXAM", "CLEAN", "SRP"] },
  { key: "shade", title: "A brighter shade", codes: ["WHITEN_HOME", "WHITEN_OFFICE"] },
  { key: "shape", title: "A better shape", codes: ["BONDING", "VENEER"] },
  { key: "line", title: "Back in line", codes: ["ALIGNERS", "BRACES"] },
  { key: "repair", title: "Good as new", codes: ["FILLING", "RCT", "CROWN"] },
  { key: "gap", title: "A gap filled", codes: ["BRIDGE", "IMPLANT"] },
];

/** Is this treatment for that, and the right size for it? */
export const fits = (treatment: Treatment, { category, severity }: Pick<Observation, "category" | "severity">) =>
  treatment.addresses[category]?.includes(severity) ?? false;

/** The part of a name that fits on one line: no brackets, no second name after a slash. */
const short = (name: string) => name.replace(/\s*\(.*?\)|\s*\/.*$/g, "");

/** A group of treatments, shown on the teeth a photo named, or none when nothing is left for it. */
function group(key: string, title: string, treatments: Treatment[], notes: Note[] = []): Group[] {
  const options = treatments.map((treatment) => ({
    treatment,
    fix: { key: `${key}:${treatment.code}`, code: treatment.code, name: short(treatment.name), teeth: teethFor(treatment.code, notes[0]?.teeth) },
  }));
  return options.length ? [{ key, title, notes: notes.map((n) => n.n), options }] : [];
}

function byAim(treatments: Treatment[]): Group[] {
  const known = AIMS.flatMap((aim) => aim.codes);
  return [
    ...AIMS.flatMap(({ key, title, codes }) => group(key, title, treatments.filter((t) => codes.includes(t.code)))),
    ...group("more", "And more", treatments.filter((t) => !known.includes(t.code))),
  ];
}

/**
 * Sorts the catalog by what a photo showed. It arrives gentlest first and stays that way within each group.
 * Without a photo, or with nothing noticed in it, it's sorted by what people come in for.
 *
 * A photo that needs a dentist only gets the visit, the same rule that the care plan follows
 * (services/api/src/smileos/agents/care_plan.py, `escalate`). Everything else is `rest`: on hold until then.
 */
export function sortOut(treatments: Treatment[], scan?: Scan): { groups: Group[]; rest: Group[] } {
  const notes = scan ? toNotes(scan.findings) : [];
  const seen = scan ? worstOf(scan.findings) : new Map<Observation["category"], Observation>();
  // Seeing a specialist is only for a change that was noticed. Nobody else needs that worry.
  const offered = treatments.filter((t) => t.code !== "SPECIALIST_REFERRAL" || seen.has("soft_tissue_lesion"));

  if (scan?.triage.level === "see_dentist") {
    const visit = (t: Treatment) => ["EXAM", "SPECIALIST_REFERRAL"].includes(t.code);
    return { groups: group("first", "First of all", offered.filter(visit)), rest: byAim(offered.filter((t) => !visit(t))) };
  }
  // Only what's the right size: nobody needs a deep cleaning for a little plaque, or veneers for badly crowded teeth.
  const groups = [...seen].flatMap(([category, { severity }]) =>
    group(
      category,
      CATEGORY_LABEL[category],
      offered.filter((t) => fits(t, { category, severity })),
      notes.filter((_, i) => scan!.findings.observations![i].category === category),
    ),
  );
  if (!groups.length) return { groups: byAim(offered), rest: [] };
  const shown = codesOf(groups);
  return { groups, rest: group("rest", "Everything else", offered.filter((t) => !shown.has(t.code))) };
}

const codesOf = (groups: Group[]) => new Set(groups.flatMap((g) => g.options.map((o) => o.treatment.code)));

/** The headline: what was noticed and how many ways there are to help. */
export function solutionLines(scan: Scan | undefined, groups: Group[]): string[] {
  if (!scan) return ["All the fixes,", "gentlest first"];
  if (scan.triage.level === "see_dentist") return ["See a dentist first,", "the rest can wait"];
  const notes = scan.findings.observations?.length ?? 0;
  if (!notes) return ["Nothing stood out,", "keep brushing"];
  return [`${count(notes, "note")},`, `${count(codesOf(groups).size, "way").toLowerCase()} to help`];
}

/** "6-18 months" reads better as "6 to 18 months". */
export const inWords = (duration: string) => duration.replace(/(\d)-(\d)/g, "$1 to $2").replace(/^./, (c) => c.toUpperCase());

const PER: Record<string, string> = { quadrant: "a quarter of the mouth" };

/** "₹5,000 to ₹5,800", "a tooth" and which kind that's for, or nothing when the clinic hasn't named a price. */
export function priceOf({ low, high, unit, kinds = [] }: Treatment, currency: string) {
  if (low == null || high == null) return null;
  return { range: `${formatMoney(low, currency)} to ${formatMoney(high, currency)}`, per: PER[unit] ?? `a ${unit}`, kind: kinds.length > 1 ? kinds[0].name : undefined };
}
