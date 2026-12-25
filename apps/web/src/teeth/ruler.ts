import { Arch, buildTooth, gumEdge, type PlacedTooth } from "@/jaw/anatomy";
import type { Tooth } from "./find";
import { hullOf, type Point } from "./outline";
import { rowsOf, turned, type Rows } from "./rows";

/** A tooth of a regular jaw: points on its crown in millimetres, x to the right, y down and z towards the viewer, as in a photo. */
interface Regular {
  fdi: number;
  upper: boolean;
  /** From left to right in the photo: -7 to -1, then 1 to 7. */
  place: number;
  neck: [number, number, number];
  crown: [number, number, number][];
  /** Which one is next to it on the side of the middle, as an index. That one hides a part of it. */
  before: number;
}

/** How a camera saw the jaw, and by how much this person's rows of teeth are wider or rounder than the regular ones. */
interface Pose {
  x: number;
  y: number;
  /** Pixels per millimetre, as a logarithm. */
  size: number;
  roll: number;
  yaw: number;
  pitch: number;
  wide: number;
  deep: number;
  /** Where the lower teeth are, compared with a closed mouth. */
  lowerX: number;
  lowerY: number;
}
const KEYS = ["x", "y", "size", "roll", "yaw", "pitch", "wide", "deep", "lowerX", "lowerY"] as const;
/** What each of these usually is before we look, and how far from that. Radians and millimetres. */
const USUAL: Partial<Record<keyof Pose, [at: number, spread: number]>> = {
  yaw: [0, 0.3], pitch: [0, 0.16], wide: [1, 0.06], deep: [1, 0.12], lowerX: [0, 1.5], lowerY: [-2, 6],
};
const STEP: Record<keyof Pose, number> = {
  x: 0.5, y: 0.5, size: 0.004, roll: 0.004, yaw: 0.01, pitch: 0.01, wide: 0.01, deep: 0.02, lowerX: 0.1, lowerY: 0.1,
};

/** Millimetres from the lens to the front teeth: a phone at arm's length. */
const AWAY = 400;
/** We compare how far a tooth reaches in these directions, starting to the right and going round clockwise. */
const WAYS = Array.from({ length: 8 }, (_, k): Point => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
export const [RIGHT, DOWN, LEFT, UP] = [0, 2, 4, 6];
/** Gums cover a little more or a little less of every neck, so those three directions say less. For upper teeth, and for lower ones. */
const WEIGHTS = { upper: [1, 1, 1, 1, 1, 0.6, 0.35, 0.6], lower: [1, 0.6, 0.35, 0.6, 1, 1, 1, 1] };
/** A tooth this many millimetres off hardly pulls the regular jaw along any more. */
const LOOSE = 0.9;
/** What it costs to leave a found tooth out, and to leave a regular one out between two others. In square millimetres. */
const STRAY = 14;
const SKIP = 5;

function crownOf(tooth: PlacedTooth): Regular {
  const upper = tooth.jaw === "upper";
  const side = upper ? -1 : 1;
  const lean = (tooth.lean * Math.PI) / 180;
  const toPhoto = (x: number, y: number, z: number): [number, number, number] => [side * x, -side * y, z];
  const { positions } = buildTooth(tooth, 16, true);
  const crown: [number, number, number][] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3);
    if (y < gumEdge(tooth, x)) continue;
    const [up, out] = [y * Math.cos(lean) - z * Math.sin(lean), y * Math.sin(lean) + z * Math.cos(lean)];
    crown.push(toPhoto(tooth.neck[0] + tooth.along[0] * x + tooth.out[0] * out, tooth.neck[1] + up, tooth.neck[2] + tooth.along[2] * x + tooth.out[2] * out));
  }
  const neck = toPhoto(...tooth.neck);
  return { fdi: tooth.fdi, upper, place: Math.sign(neck[0]) * tooth.position, neck, crown: corners(crown), before: -1 };
}

/** Only points that stick out furthest in some direction can be on an outline. */
function corners(points: [number, number, number][]): [number, number, number][] {
  const kept = new Set<[number, number, number]>();
  for (let i = 0; i < 48; i++) {
    const h = 1 - (2 * (i + 0.5)) / 48;
    const [r, a] = [Math.sqrt(1 - h * h), i * 2.399963];
    const [dx, dy, dz] = [r * Math.cos(a), r * Math.sin(a), h];
    let [best, far] = [points[0], -Infinity];
    for (const p of points) {
      const d = p[0] * dx + p[1] * dy + p[2] * dz;
      if (d > far) [best, far] = [p, d];
    }
    kept.add(best);
  }
  return [...kept];
}

let jaw: Regular[] | undefined;
/** All 28 teeth of a regular jaw, from left to right, upper ones first. */
function regular(): Regular[] {
  if (jaw) return jaw;
  jaw = (["upper", "lower"] as const).flatMap((which) => new Arch(which).teeth.map(crownOf).sort((a, b) => a.place - b.place));
  for (const t of jaw) t.before = jaw.findIndex((o) => o.upper === t.upper && o.place === t.place - Math.sign(t.place));
  return jaw;
}
const FRONT = new Arch("upper").curve.front;

/**
 * Where the camera would have seen the points of every regular tooth. The rows curve away from it, so a part of every tooth
 * is behind its neighbour on the side of the middle, and those points end up at that neighbour's edge.
 */
function seen(p: Pose, which?: Set<number>): Point[][] {
  const [cr, sr, cy, sy, cp, sp] = [Math.cos(p.roll), Math.sin(p.roll), Math.cos(p.yaw), Math.sin(p.yaw), Math.cos(p.pitch), Math.sin(p.pitch)];
  const scale = Math.exp(p.size);
  const all = regular().map(({ neck, crown, upper }, i) => {
    if (which && !which.has(i)) return [];
    const [ox, oy, oz] = [neck[0] * (p.wide - 1) + (upper ? 0 : p.lowerX), upper ? 0 : p.lowerY, (neck[2] - FRONT) * (p.deep - 1) - FRONT];
    return crown.map(([x0, y0, z0]): Point => {
      const [x, y, z] = [x0 + ox, y0 + oy, z0 + oz];
      const [x1, z1] = [x * cy + z * sy, z * cy - x * sy];
      const [y2, z2] = [y * cp - z1 * sp, z1 * cp + y * sp];
      const near = (scale * AWAY) / (AWAY - z2);
      return [p.x + near * (x1 * cr - y2 * sr), p.y + near * (y2 * cr + x1 * sr)];
    });
  });
  return all.map((points, i) => {
    const { before, place } = regular()[i];
    if (before < 0 || !points.length) return points;
    const side = Math.sign(place);
    const hidden = all[before].reduce((far, [x]) => Math.max(far, x * side), -Infinity) * side;
    return points.map(([x, y]): Point => [side > 0 ? Math.max(x, hidden) : Math.min(x, hidden), y]);
  });
}

const reach = (points: Point[]) => WAYS.map(([c, s]) => points.reduce((far, [x, y]) => Math.max(far, x * c + y * s), -Infinity));

/** A tooth that was found, and how far it reaches in every direction once the rows lie level. */
interface Found {
  tooth: Tooth;
  upper: boolean;
  far: number[];
}
/** A found tooth, and which regular one it is, as an index. */
type Pair = [Found, number];

export interface Match {
  tooth: Tooth;
  fdi: number;
  upper: boolean;
  /** From left to right in the photo: -7 to -1, then 1 to 7. */
  place: number;
  /** What the regular tooth would look like there. */
  regular: Point[];
  /** Millimetres by which this one reaches further than the regular one, in all eight directions. */
  more: number[];
  /** How far off it is altogether, in millimetres. */
  off: number;
}
export interface Fit {
  rows: Rows;
  pose: Pose;
  matches: Match[];
  /** Found, but not where any regular tooth could be. */
  strays: Tooth[];
  /** The typical distance between a tooth and its regular place, in millimetres. */
  typical: number;
  /** How much better these numbers fit than the next best ones, for each row. Close to 0 it could be either. */
  ahead: { upper: number; lower: number };
}

/** Solves a small set of equations. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[best][i])) best = j;
    [m[i], m[best]] = [m[best], m[i]];
    for (let j = i + 1; j < n; j++) {
      const f = m[j][i] / m[i][i];
      for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) x[i] = (m[i][n] - x.reduce((sum, v, k) => (k > i ? sum + v * m[i][k] : sum), 0)) / m[i][i];
  return x;
}

function offOf(more: number[], upper: boolean): number {
  const weights = WEIGHTS[upper ? "upper" : "lower"];
  return Math.sqrt(more.reduce((sum, v, k) => sum + weights[k] * v * v, 0) / weights.reduce((a, b) => a + b, 0));
}

/** The regular teeth of these pairs, and those that hide a part of them. */
const needed = (pairs: Pair[]) => new Set(pairs.flatMap(([, i]) => [i, regular()[i].before]));

/** By how many millimetres the found teeth reach further than their regular ones. */
function compare(pairs: Pair[], pose: Pose, which = needed(pairs)): number[][] {
  const points = seen(pose, which);
  const scale = Math.exp(pose.size);
  return pairs.map(([{ far }, i]) => {
    const there = reach(points[i]);
    return far.map((v, k) => (v - there[k]) / scale);
  });
}

/** Moves the regular jaw closer to the teeth it was matched with. Teeth that are far off count less. */
function closer(pairs: Pair[], pose: Pose): Pose {
  const which = needed(pairs);
  const now = compare(pairs, pose, which);
  const shifted = KEYS.map((key) => compare(pairs, { ...pose, [key]: pose[key] + STEP[key] }, which));
  const a = KEYS.map(() => KEYS.map(() => 0));
  const b = KEYS.map(() => 0);
  pairs.forEach(([{ upper }], i) => {
    const trust = 1 / (1 + (offOf(now[i], upper) / LOOSE) ** 2);
    now[i].forEach((value, k) => {
      const w = trust * WEIGHTS[upper ? "upper" : "lower"][k];
      const slope = KEYS.map((key, j) => (shifted[j][i][k] - value) / STEP[key]);
      for (let p = 0; p < KEYS.length; p++) {
        b[p] -= w * slope[p] * value;
        for (let q = 0; q < KEYS.length; q++) a[p][q] += w * slope[p] * slope[q];
      }
    });
  });
  KEYS.forEach((key, p) => {
    const usual = USUAL[key];
    if (usual) {
      a[p][p] += 1 / usual[1] ** 2;
      b[p] -= (pose[key] - usual[0]) / usual[1] ** 2;
    }
    a[p][p] = a[p][p] * 1.02 + 1e-9;
  });
  const by = solve(a, b);
  const next = { ...pose };
  KEYS.forEach((key, p) => (next[key] += Math.min(40 * STEP[key], Math.max(-40 * STEP[key], by[p]))));
  return next;
}

/** Who is who in a row, from left to right: regular teeth may be missing, and a found one may be something else. */
function match(row: Found[], upper: boolean, pose: Pose): Pair[] {
  const points = seen(pose);
  const scale = Math.exp(pose.size);
  const middle = (far: number[]): Point => [(far[RIGHT] - far[LEFT]) / 2, (far[DOWN] - far[UP]) / 2];
  const ideal = regular().flatMap((t, i) => (t.upper === upper ? [i] : []));
  const there = ideal.map((i) => middle(reach(points[i])));
  const here = row.map((f) => middle(f.far));
  const cost = (i: number, j: number) => ((here[i][0] - there[j][0]) / scale) ** 2 + 0.2 * ((here[i][1] - there[j][1]) / scale) ** 2;
  // best[i][j]: the cheapest way to deal with the first i found teeth and the first j regular ones.
  const best = Array.from({ length: row.length + 1 }, (_, i) => ideal.concat(0).map(() => (i ? Infinity : 0)));
  const how = best.map((line) => line.map((): "stray" | "skip" | "pair" => "stray"));
  for (let i = 1; i <= row.length; i++)
    for (let j = 0; j <= ideal.length; j++) {
      best[i][j] = best[i - 1][j] + STRAY;
      if (!j) continue;
      if (best[i][j - 1] + SKIP < best[i][j]) [best[i][j], how[i][j]] = [best[i][j - 1] + SKIP, "skip"];
      const both = best[i - 1][j - 1] + cost(i - 1, j - 1);
      if (both < best[i][j]) [best[i][j], how[i][j]] = [both, "pair"];
    }
  const pairs: Pair[] = [];
  let [i, j] = [row.length, best[row.length].indexOf(Math.min(...best[row.length]))];
  while (i > 0) {
    if (how[i][j] === "pair") pairs.unshift([row[--i], ideal[--j]]);
    else if (how[i][j] === "skip") j--;
    else i--;
  }
  return pairs;
}

interface Try {
  pose: Pose;
  pairs: Pair[];
  cost: number;
}

/** Matches and moves, a few times over. */
function settle(rows: { upper: Found[]; lower: Found[] }, from: Pose, rounds: number): Try | null {
  let [pose, pairs]: [Pose, Pair[]] = [from, []];
  for (let round = 0; round < rounds; round++) {
    pairs = [...match(rows.upper, true, pose), ...match(rows.lower, false, pose)];
    if (pairs.length < FEWEST) return null;
    for (let i = 0; i < 3; i++) pose = closer(pairs, pose);
  }
  const off = compare(pairs, pose).map((more, i) => offOf(more, pairs[i][0].upper));
  const skipped = [true, false].reduce((sum, upper) => {
    const used = pairs.filter(([f]) => f.upper === upper).map(([, i]) => i);
    return used.length ? sum + used[used.length - 1] - used[0] + 1 - used.length : sum;
  }, 0);
  const strays = rows.upper.length + rows.lower.length - pairs.length;
  const cost = off.reduce((sum, v) => sum + Math.log(1 + (v / LOOSE) ** 2), 0) + 2.5 * strays + 1.2 * skipped + (pose.yaw / 0.5) ** 2 + (pose.lowerX / 2) ** 2;
  return { pose, pairs, cost };
}

/** The outlines of a regular jaw as a camera would see it, straight on and with this many pixels per millimetre. For our tests. */
export function regularTeeth(scale: number, change: Partial<Pose> = {}): { fdi: number; outline: Point[] }[] {
  const pose: Pose = { x: 0, y: 0, size: Math.log(scale), roll: 0, yaw: 0, pitch: 0, wide: 1, deep: 1, lowerX: 0, lowerY: -2, ...change };
  return seen(pose).map((points, i) => ({ fdi: regular()[i].fdi, outline: hullOf(points) }));
}

/** With fewer teeth than this there's nothing to compare. */
const FEWEST = 4;

/** Lays a regular jaw over the teeth in a photo: whoever they belong to, and however the camera was held. */
export function measure(teeth: Tooth[]): Fit | null {
  if (teeth.length < FEWEST) return null;
  const rows = rowsOf(teeth);
  const { angle } = rows;
  const see = (upper: boolean) => (tooth: Tooth): Found => ({ tooth, upper, far: reach(tooth.outline.map((p) => turned(p, angle))) });
  const found = { upper: rows.upper.map(see(true)), lower: rows.lower.map(see(false)) };
  // Seen from the front, the two big ones in the middle are the easiest to recognise. Where it isn't clear which those are, we
  // try a few, and also whether the head was turned.
  const twos = found.upper.flatMap((left, i) => found.upper.slice(i + 1, i + 3).map((right) => ({ left, right, size: Math.min(left.tooth.area, right.tooth.area) })));
  const tries = twos
    .sort((a, b) => b.size - a.size)
    .slice(0, 4)
    .flatMap(({ left, right }) =>
      [0, -0.45, 0.45].flatMap((yaw) => {
        const wide = (left.far[RIGHT] + left.far[LEFT] + right.far[RIGHT] + right.far[LEFT]) / 2;
        const size = Math.log(wide / 8.6 / Math.cos(yaw));
        const x = (left.far[RIGHT] - right.far[LEFT]) / 2;
        const y = (left.far[DOWN] + right.far[DOWN]) / 2;
        return settle(found, { x, y, size, roll: 0, yaw, pitch: 0, wide: 1, deep: 1, lowerX: 0, lowerY: -2 }, 2) ?? [];
      }),
    );
  // Neighbours look alike, so everything may also be one tooth further along, or only the lower row.
  const [first] = tries.sort((a, b) => a.cost - b.cost);
  if (!first) return null;
  const { pose } = first;
  const along = [-1, 1].flatMap((way): Pose[] => [{ ...pose, x: pose.x + way * 8 * Math.exp(pose.size) }, { ...pose, lowerX: pose.lowerX + way * 5.4 }]);
  const all = [...tries.slice(1), ...[pose, ...along].flatMap((from) => settle(found, from, 4) ?? [])].sort((a, b) => a.cost - b.cost);
  const [best] = all;
  if (!best) return null;
  const numbers = ({ pairs }: Try, upper: boolean) => new Map(pairs.flatMap(([f, i]) => (f.upper === upper ? [[f, i] as const] : [])));
  const ahead = (upper: boolean) => {
    const mine = numbers(best, upper);
    const others = all.filter((t) => [...numbers(t, upper)].filter(([f, i]) => mine.has(f) && mine.get(f) !== i).length > mine.size / 2);
    return Math.min(...others.map((t) => t.cost)) - best.cost;
  };
  const [points, more] = [seen(best.pose), compare(best.pairs, best.pose)];
  const matches = best.pairs.map(([{ tooth, upper }, i], k): Match => {
    const { fdi, place } = regular()[i];
    return { tooth, fdi, upper, place, regular: points[i].map((p) => turned(p, -angle)), more: more[k], off: offOf(more[k], upper) };
  });
  const known = new Set(matches.map((m) => m.tooth));
  const typical = matches.map((m) => m.off).sort((a, b) => a - b)[matches.length >> 1];
  return { rows, pose: best.pose, matches, strays: teeth.filter((t) => !known.has(t)), typical, ahead: { upper: ahead(true), lower: ahead(false) } };
}
