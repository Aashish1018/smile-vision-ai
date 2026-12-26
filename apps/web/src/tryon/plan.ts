import { neckInSight, ORDINARY, type Row } from "@/teeth/crooked";
import type { Tooth } from "@/teeth/find";
import { distance, hullOf, shapeOf, type Point } from "@/teeth/outline";
import type { Fit, Match } from "@/teeth/ruler";
import { turned } from "@/teeth/rows";
import { around, between, bodyOf, mean, outlineOf, wayOf, WAYS, type Body } from "./body";
import { clamp } from "./mouth";

/** Where a tooth is, and where it goes. In pixels. */
export interface Move {
  match: Match;
  from: Body;
  to: Body;
  /** 1 if we see its neck end, 0 if a lip lies over it. */
  free: number;
  /** Which of two neighbours is in front: the one with the higher number. */
  front: number;
  /** Millimetres by which some part of it moves. */
  far: number;
  /** It keeps its place: a tooth behind the canines, one that the photo cuts off, or an outline with two teeth in it. */
  stays: boolean;
}

/** These many teeth on each side of the middle go into line. Further back a photo from the front shows too little of them. */
const FRONT = 3;
/**
 * How wide and how tall a tooth of an ordinary mouth shows, compared with our regular jaw: the front teeth, the second ones and so
 * on. From 87 mouths, the same ones as in teeth/crooked.ts.
 */
const NATURAL = {
  upper: { wide: [1.03, 1, 1.12, 1.02], high: [0.97, 0.93, 0.94] },
  lower: { wide: [1.05, 0.99, 1.03, 1.17], high: [1.06, 1.06, 0.98] },
};
/** A neighbour hides a part of what shows less of its width than this, for the front teeth, the second ones and the canines. */
const HIDDEN = [0.9, 0.9, 0.8];
/** But only if so much of its height shows. Else it's a lip that hides the rest. */
const SHOWS = 0.6;
/** What's so much wider or taller than its regular tooth is two of them in one outline. */
const TWO = 1.4;
/** An outline is this exact, in millimetres. A tooth that would move by less stays where it is, just as it is. */
const EXACT = 0.35;
/**
 * So much is off even in mouths that look straight, in millimetres: how high a tooth stands, and how far neighbours stand apart or
 * behind each other. Up to the first number it stays that way, and from the second one on it's put right.
 */
const OFF = [0.5, 1];
/** Neighbours in line are never further apart than this, or further behind each other. */
const SNUG = 0.15;
/**
 * The same for how a tooth leans, in degrees. `AXIS` is how the long axis of the front teeth, the second ones and the canines leans in
 * the 87 mouths: plus means that the biting edge is closer to the middle than the neck. Biting edges are level.
 */
const LEAN = [5, 10];
const AXIS = { upper: [6, 9, 12], lower: [1, 2, -9] };
/** No tooth leans further than this, in degrees. */
const MOST = 25;
/** Whether we can tell at all how a tooth leans. Not with so few of the photo's pixels in a millimetre, or with the head turned this far, in radians. */
const PIXELS = [3, 6];
const ASIDE = [0.12, 0.28];
/** How round a crown is towards its biting edge and towards its neck, for the front teeth, the second ones and the canines: 2 is an ellipse, more is squarer. */
const EDGE = [6, 4.5, 1.9];
const NECK = 2.5;
/**
 * Further off a regular jaw than this, in millimetres, or seen from further round, in radians, we don't know where teeth would go.
 * Of 118 mouths from the front, crooked ones too, none was off by more than 1.57.
 */
const LOOSE = 1.6;
const TURNED = 0.5;

const share = (v: number, from: number, to: number) => clamp((v - from) / (to - from), 0, 1);
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const middle = (v: number[]) => {
  const sorted = [...v].sort((a, b) => a - b);
  return (sorted[(v.length - 1) >> 1] + sorted[v.length >> 1]) / 2;
};
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** From where to where an outline reaches at a height, or nothing if it isn't there. */
function across(line: Point[], y: number): [number, number] | null {
  let [left, right] = [Infinity, -Infinity];
  line.forEach(([ax, ay], i) => {
    const [bx, by] = line[(i + 1) % line.length];
    if (ay > y === by > y) return;
    const x = ax + ((y - ay) / (by - ay)) * (bx - ax);
    [left, right] = [Math.min(left, x), Math.max(right, x)];
  });
  return right > left ? [left, right] : null;
}

/** How much room there is between two teeth where they come closest, going sideways. Less than zero if they overlap. */
function roomBetween(a: Point[], b: Point[]): number {
  const [ya, yb] = [a, b].map((line) => line.map((p) => p[1]));
  const [top, bottom] = [Math.max(Math.min(...ya), Math.min(...yb)), Math.min(Math.max(...ya), Math.max(...yb))];
  const rooms = Array.from({ length: 24 }, (_, i) => {
    const y = top + ((i + 0.5) / 24) * (bottom - top);
    const [left, right] = [across(a, y), across(b, y)];
    return left && right ? right[0] - left[1] : Infinity;
  });
  const room = Math.min(...rooms);
  return Number.isFinite(room) ? room : Math.min(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0]));
}

/** The slope that most of a biting edge has. A chip has another one, and it doesn't count. */
function slopeOf(edge: Point[], near: number): number {
  let [best, most] = [0, 0];
  edge.forEach(([ax, ay], i) =>
    edge.slice(i + 4).forEach(([bx, by]) => {
      const slope = (by - ay) / (bx - ax);
      const count = edge.filter(([x, y]) => Math.abs(ay + (x - ax) * slope - y) < near).length;
      if (count > most) [best, most] = [slope, count];
    }),
  );
  return best;
}

/** How far a front tooth leans, compared with an ordinary one. The slope of its biting edge tells, and its long axis where we see all of it. */
function leanOf(line: Point[], upper: boolean, place: number, whole: number): number {
  const n = Math.abs(place) - 1;
  const [xs, ys] = [line.map((p) => p[0]), line.map((p) => p[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const found: [angle: number, trust: number][] = [];
  if (n < 2) {
    const flipped = line.map(([x, y]): Point => [y, x]);
    const edge = Array.from({ length: 13 }, (_, i) => left + (0.2 + 0.05 * i) * (right - left)).flatMap((x): Point[] => {
      const at = across(flipped, x);
      return at ? [[x, at[upper ? 1 : 0]]] : [];
    });
    found.push([Math.atan(slopeOf(edge, 0.015 * (bottom - top))), 1]);
  }
  const { angle, longer } = shapeOf(line);
  const upright = (((angle % Math.PI) + Math.PI) % Math.PI) - Math.PI / 2;
  found.push([upright - Math.sign(place) * radians(AXIS[upper ? "upper" : "lower"][n]), (n < 2 ? 0.4 : 1) * whole * share(longer, 1.15, 1.3)]);
  const lean = sum(found.map(([a, trust]) => a * trust)) / Math.max(1, sum(found.map(([, trust]) => trust)));
  return clamp(lean, -radians(MOST), radians(MOST));
}

/** A natural crown in a square from -1 to 1. */
const crown = (n: number, up: number): Float32Array =>
  Float32Array.from({ length: WAYS }, (_, k) => {
    const [x, y] = [Math.abs(Math.cos(wayOf(k))), Math.sin(wayOf(k))];
    const round = y * up > 0 ? NECK : EDGE[n];
    return (x ** round + Math.abs(y) ** round) ** (-1 / round);
  });

/** Where another tooth lies over the edge of this one, and by how many millimetres that one moves away. Less than zero where none does. */
function coverOf(body: Body, others: { line: Point[]; away: number }[], scale: number): Float32Array {
  const edge = outlineOf(body);
  const cover = new Float32Array(WAYS).fill(-1);
  for (const { line, away } of others)
    edge.forEach(([x, y], k) => {
      if (away > cover[k] && line.some(([a, b]) => Math.hypot(a - x, b - y) < EXACT * scale)) cover[k] = away;
    });
  // The corners at both ends of the cover aren't the tooth's own either.
  return around(cover, 3, (near) => Math.max(...near));
}

/** The whole shape of a tooth of which something is hidden. There it's a natural crown that goes over into the shape next to it. */
function complete(own: Float32Array, natural: Float32Array, hidden: (k: number) => boolean): Float32Array {
  const seen = Array.from(own, (_, k) => k).filter((k) => !hidden(k));
  if (!seen.length) return natural;
  return own.map((r, k) => {
    if (!hidden(k)) return r;
    const steps = (way: 1 | -1) => Math.min(...seen.map((s) => (way * (s - k) + WAYS) % WAYS));
    const [a, b] = [steps(1), steps(-1)];
    const [after, before] = [(k + a) % WAYS, (k - b + WAYS) % WAYS].map((s) => own[s] / natural[s] - 1);
    return natural[k] * (1 + ((after * b + before * a) / (a + b)) * Math.exp(-Math.max(0, Math.min(a, b) - 6) / 6));
  });
}

/** How much of the width of its regular tooth shows. */
function widthOf({ tooth, regular }: Match, angle: number): number {
  const [mine, theirs] = [tooth.outline, regular].map((line) => line.map((p) => turned(p, angle)[0]));
  return (Math.max(...mine) - Math.min(...mine)) / (Math.max(...theirs) - Math.min(...theirs));
}

/** Everything about a tooth that lies level and hasn't moved yet. */
interface Level {
  match: Match;
  /** 0 for a front tooth, 1 for the second one, and so on. */
  n: number;
  line: Point[];
  regular: Body;
  from: Body;
  free: number;
  /** Where its biting edge would be in an ordinary row. */
  best: number;
  /** The teeth that are in front of it. */
  before: Match[];
}

/** One row. Its necks are at the top for upper teeth and at the bottom for lower ones. */
function planRow(fit: Fit, row: Row, pinkAt: (at: Point) => boolean): Move[] {
  const { angle } = fit.rows;
  const scale = Math.exp(fit.pose.size);
  const upper = row === "upper";
  const up = upper ? -1 : 1; // which way the gum is, in pixels down
  const natural = NATURAL[row];
  const lying = (line: Point[]) => line.map((p) => turned(p, angle));
  const edgeOf = (b: Body) => b.middle[1] - up * b.high * Math.cos(b.lean);
  /** What's left of something that's off by this much: all of it if that's little, nothing if it's a lot. */
  const left = (off: number, [stays, goes]: number[]) => off * (1 - share(Math.abs(off), stays, goes));

  // The one that shows more of itself is in front of its neighbour. And upper teeth close over lower ones.
  const front = new Map(
    fit.matches.map((m) => {
      const shows = widthOf(m, angle) / (NATURAL[m.upper ? "upper" : "lower"].wide[Math.abs(m.place) - 1] ?? 1.4);
      return [m, Math.min(1, shows) - 0.05 * Math.abs(m.place)];
    }),
  );
  const matches = fit.matches.filter((m) => m.upper === upper && Math.abs(m.place) <= FRONT + 1).sort((a, b) => a.place - b.place);
  const teeth = matches.map((match): Level => {
    const n = Math.abs(match.place) - 1;
    const line = lying(match.tooth.outline);
    const regular = bodyOf(lying(hullOf(match.regular)), 0);
    const free = neckInSight(match, fit);
    const whole = free * share(bodyOf(line, 0).wide / natural.wide[n] / regular.wide, 0.8, 0.9); // whether we see all of it
    // Where an upper tooth lies over its biting edge, we see that one's edge and not its own.
    const covered = !upper && fit.matches.some((o) => o.upper && distance(o.tooth.outline, match.tooth.outline) < EXACT * scale);
    const from = bodyOf(line, n < FRONT && !covered ? leanOf(line, upper, match.place, whole) : 0);
    const before = fit.matches.filter((o) => o !== match && (o.upper === upper ? front.get(o)! > front.get(match)! : o.upper));
    return { match, n, line, regular, from, free, best: edgeOf(regular) + up * (ORDINARY[row].edge[n] ?? 0) * scale, before };
  });
  // The row as a whole stays where it is.
  const offs = teeth.filter((t) => t.n < FRONT).map((t) => edgeOf(t.from) - t.best);
  const level = offs.length ? middle(offs) : 0;

  const tells = share(scale, PIXELS[0], PIXELS[1]) * (1 - share(Math.abs(fit.pose.yaw), ASIDE[0], ASIDE[1]));
  const moves = teeth.map(({ match, n, regular, from, free, best }): Move => {
    const same = { match, from, free, front: front.get(match)!, far: 0, stays: true };
    const [wide, high] = [natural.wide[n] * regular.wide, natural.high[n] * regular.high];
    if (n >= FRONT || match.tooth.cut || from.wide > TWO * wide || from.high > TWO * high) return { ...same, to: { ...from } };
    // Its size stays, unless a neighbour hides a part of it.
    const touches = matches.some((o) => o !== match && distance(o.tooth.outline, match.tooth.outline) < EXACT * scale);
    const least = touches && from.high > SHOWS * high ? HIDDEN[n] * wide : 0;
    // Its biting edge goes where the others are. An edge that lies on a lip can't go any further that way.
    const off = edgeOf(from) - best - level;
    let by = left(off / scale, OFF) * scale - off;
    if (by * up < 0 && pinkAt(turned([from.middle[0], edgeOf(from) - up * 0.8 * scale], -angle))) by = 0;
    const edge = edgeOf(from) + by;
    // A neck that's in sight comes along. Where a lip lies over it, more or less of the tooth comes out from under it.
    const neck = from.middle[1] + up * from.high + free * by;
    const lean = from.lean - tells * (from.lean - radians(left((from.lean * 180) / Math.PI, LEAN)));
    const to = { middle: [(from.middle[0] + regular.middle[0]) / 2, (edge + neck) / 2] as Point, lean, wide: Math.max(from.wide, least), high: Math.abs(edge - neck) / 2 };
    return { ...same, stays: false, to: { ...to, reach: from.reach } };
  });
  const shift = (move: Move, by: number) => (move.to.middle = [move.to.middle[0] + by, move.to.middle[1]]);
  const wished = new Map(moves.map((m) => [m, m.to.middle[0]]));
  const sideOf = (b: Body, side: number) => b.middle[0] + side * b.wide;
  /** Every front tooth goes next to its neighbour, and all of them together as little to the side as they can. */
  const settle = () => {
    for (const group of neighbours(moves, fit.strays)) {
      group.slice(1).forEach((b, i) => {
        const a = group[i];
        const today = roomBetween(outlineOf(a.from), outlineOf(b.from)) / scale;
        const rest = left(today, OFF);
        const then = Math.abs(rest) > SNUG ? rest : clamp(today, -SNUG, SNUG);
        shift(b, then * scale - roomBetween(outlineOf(a.to), outlineOf(b.to)));
      });
      // Next to a front tooth that isn't in the group, nobody moves away or closer.
      const ends: [Move, number][] = [[group[0], -1], [group[group.length - 1], 1]];
      const held = ends.filter(([{ match }, side]) => Math.abs(match.place + side || side) <= FRONT);
      const by = mean(held.length ? held.map(([m, side]) => sideOf(m.from, side) - sideOf(m.to, side)) : group.map((m) => wished.get(m)! - m.to.middle[0]));
      for (const m of group) shift(m, by);
    }
  };
  /** How many millimetres the furthest point of a tooth moves, without what its shape gains. */
  const farOf = ({ from, to }: Pick<Move, "from" | "to">) => {
    const [a, b] = [outlineOf(from), outlineOf({ ...to, reach: from.reach })];
    return Math.max(...a.map(([x, y], k) => Math.hypot(b[k][0] - x, b[k][1] - y))) / scale;
  };

  settle();
  // The shape of a tooth stays too: braces don't mend a chip. But a tooth in front may hide a corner, and the gum between two teeth lies
  // over the side of a neck. When one of them moves away from there, that comes out, and it looks like a natural crown.
  const gone = (m?: Move) => (m ? [0, 1].map((c) => (m.to.middle[c] - m.from.middle[c]) / scale) : [0, 0]);
  const loose = moves.map((move, i) => {
    const { from, to, stays, free } = move;
    if (stays) return 0;
    const { n, line, regular, before } = teeth[i];
    const far = farOf(move);
    const [x, y] = gone(move);
    const cover = coverOf(from, before.map((o) => {
      const [ox, oy] = gone(moves.find((m) => m.match === o));
      return { line: lying(o.tooth.outline), away: Math.hypot(ox - x, oy - y) };
    }), scale);
    /** How far the tooth on this side (left is -1) goes away from this one, or up or down past it. */
    const parts = ([-1, 1] as const).map((side) => {
      const next = moves[i + side];
      const [nx, ny] = gone(next);
      return next ? Math.max(0, side * (nx - x)) + Math.abs(ny - y) : far;
    });
    const [own, whole, usual] = [from.reach, bodyOf(hullOf(line), from.lean).reach, crown(n, up)];
    const towardsNeck = (k: number) => up * Math.sin(wayOf(k));
    const full = complete(own, usual, (k) => cover[k] >= 0 || (towardsNeck(k) > -0.3 && whole[k] > 1.04 * own[k]));
    const slim = 1 - share(from.wide / natural.wide[n] / regular.wide, 0.7, 0.85); // too little of it shows to know its shape
    const next = own.map((r, k) => {
      const now = r + share(Math.max(far, cover[k]), EXACT, 2 * EXACT) * (full[k] + slim * (usual[k] - full[k]) - r);
      const fresh = share(parts[Math.cos(wayOf(k)) < 0 ? 0 : 1], EXACT, 2 * EXACT) * share(towardsNeck(k), -0.5, 0) * (1 - share(towardsNeck(k), 0.3, 0.6) * (1 - free));
      return now + fresh * (usual[k] * (1 + 0.3 * clamp(whole[k] / usual[k] - 1, -0.2, 0.2)) - now);
    });
    // Where something new comes out, it goes over softly into what was there.
    const fresh = around(own.map((r, k) => share(Math.abs(next[k] - r), 0, 0.04)), 3, mean);
    const soft = around(next, 3, mean);
    to.reach = next.map((r, k) => r + fresh[k] * (soft[k] - r));
    return Math.max(far, ...cover);
  });
  settle();
  moves.forEach((move, i) => {
    const { from, to } = move;
    if (loose[i] < EXACT) move.to = { ...from };
    else if (farOf(move) < EXACT) move.to = { ...from, wide: to.wide, reach: to.reach };
  });
  // A canine that moves away from the tooth behind it shows more of that one.
  for (const { match, from, to } of moves) {
    const side = Math.sign(match.place);
    const canine = moves.find((m) => m.match.place === side * FRONT);
    if (Math.abs(match.place) !== FRONT + 1 || !canine) continue;
    const by = Math.max(0, side * (sideOf(canine.from, side) - sideOf(canine.to, side)));
    to.reach = from.reach.map((r, k) => r + (Math.max(0, -side * Math.cos(wayOf(k))) * by) / from.wide);
  }

  const back = (b: Body): Body => ({ ...b, middle: turned(b.middle, -angle), lean: b.lean + angle });
  return moves.map((move) => {
    const [a, b] = [outlineOf(move.from), outlineOf(move.to)];
    const far = Math.max(...a.map(([x, y], k) => Math.hypot(b[k][0] - x, b[k][1] - y))) / scale;
    return { ...move, far, from: back(move.from), to: back(move.to) };
  });
}

/** Whether a tooth that fits nowhere in the jaw stands between these two. */
function parted(a: Match, b: Match, strays: Tooth[]): boolean {
  const middleOf = ({ box }: Tooth): Point => [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const [[ax, ay], [bx, by]] = [a, b].map((m) => middleOf(m.tooth));
  const [dx, dy] = [bx - ax, by - ay];
  return strays.some((stray) => {
    const [x, y] = middleOf(stray);
    const [along, beside] = [((x - ax) * dx + (y - ay) * dy) / Math.hypot(dx, dy) ** 2, Math.abs((x - ax) * dy - (y - ay) * dx) / Math.hypot(dx, dy)];
    return along > 0 && along < 1 && beside < (a.tooth.box.bottom - a.tooth.box.top) / 2;
  });
}

/**
 * The front teeth of a row in groups that stand next to each other, from left to right. Where one is missing, stays or fits nowhere,
 * a new group begins.
 */
export function neighbours(row: Move[], strays: Tooth[]): Move[][] {
  const groups: Move[][] = [];
  for (const move of row.filter((m) => !m.stays)) {
    const last = groups.at(-1)?.at(-1)?.match;
    const next = last && (last.place + 1 || 1) === move.match.place && !parted(last, move.match, strays);
    if (next) groups.at(-1)!.push(move);
    else groups.push([move]);
  }
  return groups;
}

/**
 * Where every tooth goes when it's put in line, or nothing where we can't tell. `pinkAt` looks at the photo: is there a lip or gum at
 * this point?
 */
export function plan(fit: Fit, pinkAt: (at: Point) => boolean = () => false): Move[] {
  if (fit.typical > LOOSE || Math.abs(fit.pose.yaw) > TURNED) return [];
  return [...planRow(fit, "lower", pinkAt), ...planRow(fit, "upper", pinkAt)];
}

/** Where a tooth is part of the way. */
export const onTheWay = ({ from, to }: Move, t: number): Body => between(from, to, t);
