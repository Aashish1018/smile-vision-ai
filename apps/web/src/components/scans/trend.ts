import { count, lastWord } from "@/components/scan/notes";
import type { Scan } from "@/lib/api";
import { formatDay, SCORE_PARTS } from "@/lib/labels";

export type Scored = Scan & { scores: NonNullable<Scan["scores"]> };

/** Photos that were too dark or blurred have no score. */
const scored = (scans: Scan[]) => scans.filter((s): s is Scored => s.scores !== null);

/** In the online version you can borrow several smiles. Every photo of your own is of the same mouth. */
const whose = (scan: Scan) => scan.model_meta.example;
/** The scored scans that can be compared with the newest one. */
export const comparable = (scans: Scan[]) => scored(scans.filter((s) => whose(s) === whose(scans[0])));

/** One scan in two or three words, for a list. */
export function inShort({ triage, findings }: Scan) {
  if (triage.level === "retake") return "Photo wasn't clear";
  if (triage.level === "unseen") return "Not looked at yet";
  if (triage.level === "see_dentist") return "See a dentist first";
  const notes = findings.observations?.length ?? 0;
  return notes ? count(notes, "note") : "Nothing stood out";
}

/** How each part of the score moved between two scans. */
export const changes = (now: Scored, before: Scored) =>
  SCORE_PARTS.map(({ key, name }) => ({ name, before: before.scores[key], now: now.scores[key], by: now.scores[key] - before.scores[key] }));

/** One mild note more or less, which the light alone can do. */
const SAME = 0.5;

/** What to say above a list of scans, the newest first. */
export function summary(scans: Scan[]): { lines: string[]; lead: string } {
  const last = lastWord(scans);
  if (last?.triage.level === "see_dentist")
    return { lines: ["See a dentist first"], lead: `Your scan of ${formatDay(last.created_at)} has something for a dentist to look at` };
  const [now, before] = comparable(scans);
  if (!now && scans[0].triage.level === "unseen")
    return { lines: ["Nobody has looked", "at it yet"], lead: "The AI didn't answer. Your photo is saved, so you can ask it again" };
  if (!now) return { lines: ["Let's try", "another photo"], lead: "The teeth weren't clear enough to score yet" };
  if (!before && scans.some((s) => whose(s) !== whose(now)))
    return { lines: [`${count(scans.length, "scan")} so far`], lead: "They're of different people, so there's nothing to compare" };
  if (!before) return { lines: ["One scan so far"], lead: "The next one shows what changed" };

  const by = now.scores.overall - before.scores.overall;
  const [most] = changes(now, before).sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
  return {
    lines: [Math.abs(by) <= SAME ? "About the same" : `${count(Math.abs(by), "point")} ${by > 0 ? "up" : "down"}`],
    lead: `Since ${formatDay(before.created_at)}${most.by === 0 ? "" : `, ${most.name.toLowerCase()} moving the most`}. Light and angle change from photo to photo, so small steps mean little`,
  };
}
