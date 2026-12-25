import { numbered } from "@/teeth/crooked";
import { distance } from "@/teeth/outline";
import type { Fit } from "@/teeth/ruler";
import { turned } from "@/teeth/rows";
import { outlineOf, type Body } from "./body";
import { neighbours, type Move } from "./plan";

/** One thing that moves by enough to see it. */
export interface Step {
  kind: "down" | "up" | "out" | "upright" | "gap";
  upper: boolean;
  /** Which tooth it is, or both sides of a gap. Null where it isn't clear which ones those are. */
  teeth: number[] | null;
  /** Millimetres, or degrees for a tooth that's put upright. */
  by: number;
}
export interface Change {
  /** What there is to see, the most of it first. */
  steps: Step[];
  /** Front teeth that we didn't find, or not on their own. They stay as they are. */
  unseen: number[];
}

/** What anybody would see, in millimetres and degrees. Next to a gap the photo's own pixels blur, so one more of those. */
const UP_OR_DOWN = 0.8;
const GAP = 1;
/** Outlines run a little inside of the teeth, so a gap looks this much wider than it is. In millimetres. */
const WIDER = 0.2;
const LEANS = 7;
/** A tooth comes out from behind its neighbours if it gets this much wider. */
const HIDDEN = 1.12;
/** The six front teeth of each row, from left to right in the photo. */
const FRONT = { upper: [13, 12, 11, 21, 22, 23], lower: [43, 42, 41, 31, 32, 33] };

/** What the moves come to, in numbers. Rounded to half a millimetre: more than that a photo can't tell. */
export function changeOf(moves: Move[], fit: Fit): Change {
  const { angle } = fit.rows;
  const scale = Math.exp(fit.pose.size);
  const front = moves.filter((m) => !m.stays);
  const half = (v: number) => Math.round(v * 2) / 2;
  const all: (Step & { much: number })[] = [];
  const add = (upper: boolean, kind: Step["kind"], teeth: Move[], by: number, much: number) => {
    all.push({ kind, upper, teeth: numbered(fit, upper ? "upper" : "lower") ? teeth.map((m) => m.match.fdi) : null, by, much });
  };
  for (const move of front) {
    const { from, to, match } = move;
    const up = match.upper ? -1 : 1;
    const edge = (b: Body) => turned(b.middle, angle)[1] - up * b.high * Math.cos(b.lean - angle);
    const [down, wider] = [(edge(to) - edge(from)) / scale, (2 * (to.wide - from.wide)) / scale];
    const lean = (Math.abs(to.lean - from.lean) * 180) / Math.PI;
    if (Math.abs(down) >= UP_OR_DOWN) add(match.upper, down > 0 ? "down" : "up", [move], half(Math.abs(down)), Math.abs(down));
    else if (to.wide > HIDDEN * from.wide && wider >= UP_OR_DOWN) add(match.upper, "out", [move], half(wider), wider);
    else if (lean >= LEANS) add(match.upper, "upright", [move], 5 * Math.round(lean / 5), lean / 8);
  }
  for (const upper of [true, false])
    for (const group of neighbours(front.filter((m) => m.match.upper === upper), fit.strays))
      group.slice(1).forEach((b, i) => {
        const a = group[i];
        const today = distance(a.match.tooth.outline, b.match.tooth.outline) / scale;
        const then = distance(outlineOf(a.to), outlineOf(b.to)) / scale;
        if (today >= GAP + 1 / scale && then < GAP / 2) add(upper, "gap", [a, b], half(today - WIDER), today + 0.5);
      });
  const unseen = (["upper", "lower"] as const).flatMap((row) => (numbered(fit, row) ? FRONT[row].filter((fdi) => !front.some((m) => m.match.fdi === fdi)) : []));
  return { steps: all.sort((a, b) => b.much - a.much).map(({ kind, upper, teeth, by }) => ({ kind, upper, teeth, by })), unseen };
}
