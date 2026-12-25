import { distance, type Point } from "./outline";
import { DOWN, LEFT, RIGHT, UP, type Fit, type Match } from "./ruler";
import { turned } from "./rows";

export type Row = "upper" | "lower";
/** One thing that's out of line, in numbers. The server says how serious it is and puts it into words (vision/measured.py). */
export interface Fact {
  row: Row;
  /** As seen in the photo. */
  kind: "higher" | "lower" | "behind" | "gap";
  /** The odd one out and the neighbour it was compared with, or nothing where it isn't clear which ones they are. */
  tooth: number | null;
  beside: number | null;
  mm: number;
}
export interface Straightness {
  /**
   * The rows with enough front teeth in sight to judge them, and how uneven each is: the five steps between its six front teeth
   * added up, in millimetres, much like Little's irregularity index. Rows that look straight come to about 2. `off` are the teeth
   * that stand too high or too low, if it's clear which ones those are.
   */
  rows: { row: Row; uneven: number; off: number[] }[];
  facts: Fact[];
}

/** We judge canine to canine. Further back a photo from the front shows too little of a tooth. Of those six, so many have to be in sight. */
const FRONT = 3;
const ENOUGH = 5;
/** Numbers that fit this much better than any others are the right ones. In 87 mouths numbered by dentists, all but one were. */
const SURE = 2;
/** Seen from further round or further above than this (in radians), or fitting worse than this (in millimetres), we can't judge. */
const TURNED = 0.35;
const TIPPED = 0.6;
const LOOSE = 1.8;

/**
 * How the front teeth of real people differ from our regular jaw, in millimetres, for a front tooth, the second one and a canine:
 * how much closer to the gum the biting edge and the neck are, and how much of the width is hidden. The middle of 87 ordinary mouths.
 */
export const ORDINARY = {
  upper: { edge: [0.13, -0.02, 0.41], neck: [-0.13, -0.6, -0.06], hidden: [-0.25, -0.03, -0.58] },
  lower: { edge: [0.06, -0.12, 0.24], neck: [0.5, 0.35, 0.13], hidden: [-0.27, 0.03, -0.16] },
};
/** What counts as out of line, in millimetres. In ordinary mouths 95 of 100 neighbours differ by less than 1.3 in height. */
const STEP = 1.5;
const HIDDEN = 1.7;
/** In mouths that look straight, 93 of 100 front teeth stand closer to a regular row than this. */
const OFF = 0.75;
/** Teeth that touch are never further apart than 0.6. */
const GAP = 1;
/** An opening wider than this part of a tooth is more likely a tooth that we didn't find. */
const ROOM_FOR_ONE = 0.55;
/**
 * A lip covers the rest if less than this part of a tooth's height shows. Then we'd measure a gap at the necks, where even close
 * neighbours stand apart, and take the lip for a tooth that stands in front.
 */
const SHOWS = 0.6;
/** Much taller than a tooth can be: an upper and a lower one in the same outline. */
const TWO = 1.4;
/**
 * A neck ends round. Where a lip covers it, the outline is still wide so many millimetres from its end. Up to this part of its
 * full width we trust the neck, and from that one on we don't. In between we trust it a little.
 */
const NEAR_THE_END = 0.8;
const ROUND = 0.65;
const CUT = 0.85;

/** Is it clear which tooth of this row is which? */
export const numbered = (fit: Fit, row: Row) => fit.ahead[row] > SURE;

interface Placed {
  match: Match;
  /** Millimetres closer to the gum than in an ordinary row: its biting edge, its neck, and all of it. */
  edge: number;
  neck: number;
  high: number;
  /** How much less of its width shows than in an ordinary row. */
  hidden: number;
  /** How far we can trust its neck: 1 if it's in sight, 0 if a lip lies over it. */
  free: number;
}

const range = (points: Point[], axis: 0 | 1): [number, number] => {
  const all = points.map((p) => p[axis]);
  return [Math.min(...all), Math.max(...all)];
};
const size = (points: Point[], axis: 0 | 1) => range(points, axis)[1] - range(points, axis)[0];

/** From where to where an outline reaches at some height. */
function across(line: Point[], y: number): [number, number] {
  const crossings = line.flatMap(([ax, ay], i) => {
    const [bx, by] = line[(i + 1) % line.length];
    return ay > y === by > y ? [] : [ax + ((y - ay) / (by - ay)) * (bx - ax)];
  });
  return [Math.min(...crossings), Math.max(...crossings)];
}

/** How wide a tooth still is next to the end of its neck, as a part of its full width. Lips cross it at a slant, so we tilt our head too. */
function widthAtNeck({ tooth, upper }: Match, angle: number, scale: number): number {
  const widths = [-24, -16, -8, 0, 8, 16, 24].map((tilt) => {
    const line = tooth.outline.map((p) => turned(p, angle + (tilt * Math.PI) / 180));
    const [top, bottom] = range(line, 1);
    const [left, right] = across(line, upper ? top + NEAR_THE_END * scale : bottom - NEAR_THE_END * scale);
    return (right - left) / size(line, 0);
  });
  return Math.max(...widths);
}

/** How much of a tooth's neck is in sight: 1 if we see it end, 0 if a lip lies over it. */
export const neckInSight = (match: Match, { rows, pose }: Fit) =>
  Math.min(1, Math.max(0, (CUT - widthAtNeck(match, rows.angle, Math.exp(pose.size))) / (CUT - ROUND)));

function placed(match: Match, fit: Fit): Placed {
  const { more, upper, place } = match;
  const usual = ORDINARY[upper ? "upper" : "lower"];
  const n = Math.abs(place) - 1;
  const free = neckInSight(match, fit);
  const edge = (upper ? -more[DOWN] : -more[UP]) - usual.edge[n];
  const neck = (upper ? more[UP] : more[DOWN]) - usual.neck[n];
  return { match, edge, neck, high: (edge + free * neck) / (1 + free), hidden: -(more[RIGHT] + more[LEFT]) - usual.hidden[n], free };
}

const shows = ({ tooth, regular }: Match) => size(tooth.outline, 1) / size(regular, 1) > SHOWS;
const next = (a: Match, b: Match) => b.place - a.place === 1 || (a.place === -1 && b.place === 1);
/** How much closer to the gum one tooth stands than the other. Where a lip covers a neck, only the biting edges can tell. */
function step(a: Placed, b: Placed): number {
  const trust = Math.min(a.free, b.free);
  return (a.edge - b.edge + trust * (a.neck - b.neck)) / (1 + trust);
}

/**
 * Steps between neighbours. The odd one out is the tooth that differs from both of its neighbours, or else the one that's further
 * from a regular row. It's named only once.
 */
function steps(pairs: (readonly [Placed, Placed])[]) {
  let left = pairs.map(([a, b]) => ({ a, b, by: step(a, b) })).filter(({ by }) => Math.abs(by) >= STEP);
  const found: { odd: Placed; other: Placed; by: number }[] = [];
  while (left.length) {
    const total = new Map<Placed, number>();
    for (const { a, b, by } of left) for (const t of [a, b]) total.set(t, (total.get(t) ?? 0) + Math.abs(by) + 0.01 * Math.abs(t.high));
    const [odd] = [...total].reduce((most, one) => (one[1] > most[1] ? one : most));
    const mine = left.filter(({ a, b }) => a === odd || b === odd).sort((x, y) => Math.abs(y.by) - Math.abs(x.by));
    const { a, b, by } = mine[0];
    found.push(a === odd ? { odd, other: b, by } : { odd, other: a, by: -by });
    left = left.filter((s) => !mine.includes(s));
  }
  return found;
}

function inRow(fit: Fit, row: Row, front: Match[], empty: (a: Match, b: Match) => boolean): Straightness["rows"][0] & { facts: Fact[] } {
  const scale = Math.exp(fit.pose.size);
  const teeth = front.map((m) => placed(m, fit));
  const pairs = teeth.slice(1).flatMap((b, i) => (next(teeth[i].match, b.match) ? [[teeth[i], b] as const] : []));
  const facts: Fact[] = [];
  const named = numbered(fit, row);
  const add = (kind: Fact["kind"], tooth: Match, beside: Match | undefined, mm: number) => {
    facts.push({ row, kind, tooth: named ? tooth.fdi : null, beside: (named && beside?.fdi) || null, mm: Math.round(mm * 10) / 10 });
  };

  for (const { odd, other, by } of steps(pairs)) add(by > 0 === (row === "upper") ? "higher" : "lower", odd.match, other.match, Math.abs(by));
  for (const { match, hidden } of teeth) {
    if (hidden < HIDDEN || !shows(match)) continue;
    const from = match.more[LEFT] < match.more[RIGHT] ? (o: Placed) => next(o.match, match) : (o: Placed) => next(match, o.match);
    add("behind", match, teeth.find(from)?.match, hidden);
  }
  for (const [{ match: a }, { match: b }] of pairs) {
    const apart = distance(a.tooth.outline, b.tooth.outline) / scale;
    const room = (ROOM_FOR_ONE * Math.min(size(a.tooth.outline, 0), size(b.tooth.outline, 0))) / scale;
    if (apart >= GAP && apart < room && shows(a) && shows(b) && empty(a, b)) add("gap", a, b, apart);
  }
  const uneven = (pairs.reduce((sum, [a, b]) => sum + Math.abs(step(a, b)), 0) / Math.max(1, pairs.length)) * (2 * FRONT - 1);
  const off = named ? teeth.filter((t) => Math.abs(t.high) >= OFF).map((t) => t.match.fdi) : [];
  return { row, uneven: Math.round(uneven * 10) / 10, off, facts };
}

/**
 * How straight the front teeth stand, as far as a photo from the front can tell. A row that it can't judge isn't in `rows`.
 * `empty` looks at the photo between two teeth: is there nothing but gum and the dark of the mouth?
 */
export function straightness(fit: Fit, empty: (a: Match, b: Match) => boolean = () => true): Straightness {
  const { yaw, pitch } = fit.pose;
  if (Math.abs(yaw) > TURNED || Math.abs(pitch) > TIPPED || fit.typical > LOOSE) return { rows: [], facts: [] };
  const judged = (["upper", "lower"] as const).flatMap((row) => {
    const front = fit.matches.filter((m) => m.upper === (row === "upper") && Math.abs(m.place) <= FRONT);
    const single = front.filter((m) => size(m.tooth.outline, 1) < TWO * size(m.regular, 1)).sort((a, b) => a.place - b.place);
    return single.length >= ENOUGH ? [inRow(fit, row, single, empty)] : [];
  });
  return { rows: judged.map(({ row, uneven, off }) => ({ row, uneven, off })), facts: judged.flatMap((r) => r.facts) };
}
