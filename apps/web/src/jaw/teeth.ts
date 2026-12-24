/** Plain-words introductions, by position from the midline. General dental knowledge, no advice. */
const INTRO: Record<number, { name: string; line: string }> = {
  1: { name: "Central incisor", line: "The front door. First to bite." },
  2: { name: "Lateral incisor", line: "The sidekick. Small. Sharp." },
  3: { name: "Canine", line: "The gripper. Longest root of all." },
  4: { name: "First premolar", line: "The hand-off. Bite to chew." },
  5: { name: "Second premolar", line: "The warm-up. Crushes first." },
  6: { name: "First molar", line: "The workhorse. Here since age six." },
  7: { name: "Second molar", line: "The grinder. Here since age twelve." },
};

const QUADRANT = { 1: "Upper right", 2: "Upper left", 3: "Lower left", 4: "Lower right" } as const;

/**
 * Teeth counted 1 to 32, from the upper right round to the lower right (the Universal system). The
 * code itself uses the two-digit FDI numbers. 1, 16, 17 and 32 are wisdom teeth, which this jaw lacks.
 */
export function numberOf(fdi: number): number {
  const place = fdi % 10;
  return { 1: 9 - place, 2: 8 + place, 3: 25 - place, 4: 24 + place }[Math.floor(fdi / 10) as 1 | 2 | 3 | 4];
}

export function introduce(fdi: number) {
  const q = Math.floor(fdi / 10) as keyof typeof QUADRANT;
  return { ...INTRO[fdi % 10], where: QUADRANT[q], number: numberOf(fdi) };
}

const ROW = [7, 6, 5, 4, 3, 2, 1];
const KEYS = { lower: [...ROW.map((n) => 40 + n), ...[...ROW].reverse().map((n) => 30 + n)], upper: [...ROW.map((n) => 10 + n), ...[...ROW].reverse().map((n) => 20 + n)] };

/** The jaw is a piano: each tooth is a white key, rising from left to right. Lower teeth are the left hand. */
export function keyOf(fdi: number): number {
  const lower = KEYS.lower.indexOf(fdi);
  return lower >= 0 ? lower : 14 + KEYS.upper.indexOf(fdi);
}
