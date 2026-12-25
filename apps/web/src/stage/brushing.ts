import { BRUSHING } from "@/hooks/useBrushTimer";

/**
 * Two minutes of brushing, as a route: half a minute a quarter, and in each quarter the outsides, the
 * insides and then the chewing sides. Pure numbers, so the page and the 3D brush agree on where you are.
 */
export const QUARTERS = ["Upper right", "Upper left", "Lower left", "Lower right"];
export const SIDES = ["Outsides", "Insides", "Chewing sides"];
export type Side = "outside" | "inside" | "chewing";
const SIDE: Side[] = ["outside", "inside", "chewing"];
/** Teeth in a quarter. */
const TEETH = 7;
/** Which way each quarter's first pass runs. Alternating keeps the brush from jumping. */
const FROM_THE_BACK = [true, false, true, false];

export interface Spot {
  /** 0..3, in the order of `QUARTERS`. The FDI numbers of its teeth start with one more. */
  quarter: number;
  side: Side;
  /** 0..2. */
  pass: number;
  /** Position from the midline, 1 to 7, between teeth too. */
  tooth: number;
}

/** How far through the two minutes it is, 0 to 1, or null when nobody has started. `end` is when they're over. */
export const brushedBy = (end: number | null, now = Date.now()): number | null =>
  end === null ? null : Math.min(1, Math.max(0, 1 - (end - now) / (BRUSHING * 1000)));

/** Where the brush is after `done` of the two minutes, 0..1. */
export function spotAt(done: number): Spot {
  const at = Math.min(0.99999, Math.max(0, done)) * QUARTERS.length;
  const quarter = Math.floor(at);
  const pass = Math.floor((at - quarter) * 3);
  const along = (at - quarter) * 3 - pass;
  const backwards = FROM_THE_BACK[quarter] === (pass % 2 === 0);
  return { quarter, side: SIDE[pass], pass, tooth: 1 + (TEETH - 1) * (backwards ? 1 - along : along) };
}

/** How much plaque a tooth still has, 1 to 0. Each side the brush has passed takes a third. */
export function plaqueLeft(fdi: number, done: number): number {
  const quarter = Math.floor(fdi / 10) - 1;
  const at = done * QUARTERS.length - quarter;
  if (at <= 0) return 1;
  if (at >= 1) return 0;
  let left = 1;
  for (let pass = 0; pass < 3; pass++) {
    const backwards = FROM_THE_BACK[quarter] === (pass % 2 === 0);
    const place = ((fdi % 10) - 1) / (TEETH - 1);
    const reached = (at * 3 - pass - (backwards ? 1 - place : place) * 0.94) / 0.06;
    left -= Math.min(1, Math.max(0, reached)) / 3;
  }
  return Math.max(0, left);
}
