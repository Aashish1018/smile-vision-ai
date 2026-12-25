import type { Measured } from "@/lib/api";
import { numbered, straightness } from "./crooked";
import { findTeeth, nothingBetween } from "./find";
import type { Point } from "./outline";
import { measure } from "./ruler";

export { findTeeth } from "./find";
export { getReady } from "./finder";

/** No outline needs more points than this to look right. */
const POINTS = 40;

/** Finds the teeth in a photo, gives them their numbers and measures what's out of line. All of it happens on this device. */
export async function examine(photo: HTMLCanvasElement): Promise<Measured> {
  const teeth = await findTeeth(photo);
  const fit = measure(teeth);
  const { rows, facts } = fit ? straightness(fit, (a, b) => nothingBetween(photo, a.tooth, b.tooth)) : { rows: [], facts: [] };
  const numbers = new Map(fit?.matches.map((m) => [m.tooth, numbered(fit, m.upper ? "upper" : "lower") ? m.fdi : null]));
  const share = ([x, y]: Point): Point => [x / photo.width, y / photo.height].map((v) => Math.round(v * 1e4) / 1e4) as Point;
  return {
    teeth: teeth.map((tooth) => {
      const every = Math.ceil(tooth.outline.length / POINTS);
      return { fdi: numbers.get(tooth) ?? null, line: tooth.outline.filter((_, i) => i % every === 0).map(share) };
    }),
    rows,
    facts,
  };
}
