import type { Picture } from "./colour";
import type { Mouth } from "./mouth";
import { alongOf, COLUMNS, columnOf, FINE, LINES, lineOf, upOf, type Found, type Tooth } from "./teeth";

/** Where a tooth is, and where it goes. All in millimetres. */
interface Move {
  tooth: Tooth;
  middle: number;
  edge: number;
  /** How far its top leans to the right for every millimetre up. */
  lean: number;
  width: number;
  /** What changes. */
  aside: number;
  up: number;
  upright: number;
  wider: number;
}

/** How much shorter than its neighbours a side tooth is, and an eye tooth. */
const SHORTER: Record<number, number> = { 1: 0, 2: 0.6, 3: 0.1 };
/** How far apart two teeth look that touch: that's the shadow between them. */
const TOUCH = 0.65;
/** Up or down, less than this could be a mistake in finding the edge. */
const SURE = 0.25;
/**
 * What a photo can tell, measured on 67 good and bad ones of made-up people. Front teeth that touch looked 0.1 to 1.3 mm
 * apart. A real gap of 1.9 mm looked like 2.2 to 2.9, and once, upside down, like 1.5. Straight teeth moved by 0.1 mm in
 * most photos, by 0.5 in poor ones and by 0.9 in the worst.
 */
const GAP = 1.7;
const LITTLE = 0.5;
const clamp = (v: number, from: number, to: number) => Math.min(to, Math.max(from, v));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const at = (v: ArrayLike<number>, i: number) => {
  const k = clamp(i, 0, v.length - 1.001);
  const f = Math.floor(k);
  return v[f] + (v[f + 1] - v[f]) * (k - f);
};

/** The lines on which a tooth's sides can be trusted: from 1 to 6 millimetres above its edge. */
function trusted(edge: number): number[] {
  const first = Math.round(lineOf(edge + 1));
  return Array.from({ length: 5 / FINE }, (_, i) => first + i).filter((l) => l > 0 && l < LINES);
}

function measure(tooth: Tooth, edge: Float32Array): Move {
  const half = LINES >> 1;
  const [a, b] = [tooth.left[half], tooth.right[half]];
  const under = Array.from({ length: 21 }, (_, i) => at(edge, columnOf(a + (b - a) * (0.25 + i * 0.025)))).sort((p, q) => p - q);
  const low = tooth.fdi % 10 === 3 ? under[2] : under[10];
  const lines = trusted(low);
  const centre = lines.map((l) => (tooth.left[l] + tooth.right[l]) / 2);
  const widths = lines.map((l) => tooth.right[l] - tooth.left[l]).sort((p, q) => p - q);
  const [mx, my] = [mean(lines), mean(centre)];
  const lean = lines.reduce((s, l, i) => s + (l - mx) * (centre[i] - my), 0) / lines.reduce((s, l) => s + (l - mx) ** 2, 0) / FINE;
  return { tooth, middle: my, edge: low, lean, width: widths[Math.floor(widths.length * 0.9)], aside: 0, up: 0, upright: 0, wider: 1 };
}

/** Lines up the six front teeth: no gaps, edges on one curve, both sides alike. */
export function plan({ teeth, edge }: Found): Move[] {
  const moves = teeth.filter((t) => t.fdi % 10 <= 3).map((t) => measure(t, edge));
  // Turned or half hidden, a tooth looks narrower than its twin on the other side. Straight, they look the same.
  moves.forEach((m, i) => {
    const twin = moves[moves.length - 1 - i];
    m.wider = clamp(Math.max(m.width, twin.width) / m.width, 1, 1.2);
    m.upright = clamp((m.lean - twin.lean) / 2 - m.lean, -0.25, 0.25);
  });
  // Edges: a straight line through all of them, which keeps a smile that's a little slanted as it is.
  const xs = moves.map((m) => m.middle);
  const ys = moves.map((m) => m.edge - SHORTER[m.tooth.fdi % 10]);
  const [mx, my] = [mean(xs), mean(ys)];
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);

  /** A side of a tooth after the move, as it would be with its middle at 0. */
  const side = (m: Move, which: "left" | "right", l: number) =>
    (m.tooth[which][l] - m.middle) * m.wider + m.upright * (upOf(l) - m.edge - 3.5);
  const lines = trusted(my);
  const apart = (a: Move, b: Move) => {
    const now = Math.min(...lines.map((l) => b.tooth.left[l] - a.tooth.right[l]));
    return Math.max(...lines.map((l) => side(a, "right", l) - side(b, "left", l))) + clamp(now, 0, TOUCH);
  };
  const half = moves.length / 2;
  const middle = mean([moves[half - 1].tooth.right[Math.round(mean(lines))], moves[half].tooth.left[Math.round(mean(lines))]]);
  const to = new Array<number>(moves.length);
  const front = apart(moves[half - 1], moves[half]);
  const share = Math.max(...lines.map((l) => side(moves[half - 1], "right", l)));
  to[half - 1] = middle - share - (front - share + Math.min(...lines.map((l) => side(moves[half], "left", l)))) / 2;
  to[half] = to[half - 1] + front;
  for (let i = half + 1; i < moves.length; i++) to[i] = to[i - 1] + apart(moves[i - 1], moves[i]);
  for (let i = half - 2; i >= 0; i--) to[i] = to[i + 1] - apart(moves[i], moves[i + 1]);
  moves.forEach((m, i) => {
    m.aside = to[i] - m.middle;
    const up = my + slope * (to[i] - mx) + SHORTER[m.tooth.fdi % 10] - m.edge;
    m.up = Math.sign(up) * clamp(Math.abs(up) - SURE, 0, 1.5);
  });
  return moves;
}

/** Reads a colour between pixels, with a curve through its neighbours so that it stays sharp. */
function sample({ data, width, height }: Picture, x: number, y: number, out: Float32Array) {
  const [px, py] = [clamp(x - 0.5, 1, width - 3), clamp(y - 0.5, 1, height - 3)];
  const [ix, iy] = [Math.floor(px), Math.floor(py)];
  const weigh = (t: number) => [
    ((-0.5 * t + 1) * t - 0.5) * t,
    (1.5 * t - 2.5) * t * t + 1,
    ((-1.5 * t + 2) * t + 0.5) * t,
    (0.5 * t - 0.5) * t * t,
  ];
  const [wx, wy] = [weigh(px - ix), weigh(py - iy)];
  out.fill(0);
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      const o = ((iy + j - 1) * width + ix + i - 1) * 4;
      const w = wx[i] * wy[j];
      for (let c = 0; c < 3; c++) out[c] += data[o + c] * w;
    }
}

/** What there is to see when these teeth go into line. How far a single tooth goes is more than a photo can tell. */
export interface Change {
  /** The gap that closes between the two front teeth, in whole millimetres. 0 where they already touch. */
  gap: number;
  /** They already look straight, and hardly move. */
  little: boolean;
}

/** Teeth on their way into line: a picture for every moment from 0, how they are, to 1. */
export interface Movement {
  change: Change;
  at: (share: number) => Picture;
}

function changeOf(moves: Move[]): Change {
  const [a, b] = moves.slice(moves.length / 2 - 1);
  const apart = trusted(mean([a.edge, b.edge])).map((l) => b.tooth.left[l] - a.tooth.right[l]).sort((p, q) => p - q);
  const gap = apart[apart.length >> 1];
  const four = moves.filter((m) => m.tooth.fdi % 10 <= 2).map((m) => Math.hypot(m.aside, m.up));
  return { gap: gap > GAP ? Math.round(gap - TOUCH) : 0, little: gap <= GAP && mean(four) < LITTLE };
}

/**
 * Braces or aligners: this person's own upper front teeth, moved into line. Each tooth moves as one piece, so its colour,
 * its stains and its chips come along. The lower teeth and everything behind stay as they are.
 */
export function straighten({ cut, inside, face: { scale } }: Mouth, found: Found): Movement {
  const { row, edge, lip } = found;
  const moves = plan(found);
  const { from, lift } = layOut(moves);

  /** The new biting edge. */
  const newEdge = new Float32Array(COLUMNS);
  for (let c = 0; c < COLUMNS; c++) {
    let e = edge[c];
    for (let round = 0; round < 3; round++) {
      const o = c * LINES + clamp(Math.round(lineOf(e + 0.5)), 0, LINES - 1);
      e = at(edge, columnOf(from[o])) + lift[o];
    }
    newEdge[c] = e;
  }

  // For every pixel in the mouth: where its piece of tooth is now, and whether it's above the biting edge, before and after.
  const spots: Spot[] = [];
  const [colour, dark] = [new Float32Array(3), new Float32Array(3)];
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    const [x, y] = [(i % cut.width) + 0.5, Math.floor(i / cut.width) + 0.5];
    const [s, u] = row.toTeeth(x, y);
    const [c, l] = [columnOf(s), lineOf(u)];
    if (c < 1 || c >= COLUMNS - 2 || l < 1 || l >= LINES - 2 || s <= row.from + 0.01 || s >= row.to - 0.01) continue;
    const [before, after] = [u - at(edge, c), u - at(newEdge, c)].map((d) => (d + MARGIN) * scale + 0.5);
    if (before <= 0 && after <= 0) continue;

    const [move, top, e] = [field(lift, c, l), at(lip, c), at(newEdge, c)];
    const high = clamp((u - e) / Math.max(1, top - e), 0, 1);
    const next = 1 / scale / FINE;
    /** The lip stays where it is, so a tooth that moves stretches a little towards it. */
    const source = (column: number): [number, number] => {
      const s0 = field(from, clamp(column, 0, COLUMNS - 2), l);
      return row.toPhoto(s0, u - move - high * high * (top - move - at(lip, columnOf(s0))));
    };
    const [px, py] = source(c);
    const many = clamp(Math.ceil(source(c + next / 2)[0] - source(c - next / 2)[0]), 1, 5);
    const spot: Spot = { i, dx: px - x, dy: py - y, before, after, many, behind: null };
    if (before > 0 && after < 1) {
      // A tooth was here and won't be. The darkest bit of the shadow below it goes on.
      let darkest = Infinity;
      for (let d = 0; d < 0.8; d += 0.1) {
        sample(cut, ...row.toPhoto(s, at(edge, c) - d), colour);
        const sum = colour[0] + colour[1] + colour[2];
        if (sum < darkest) {
          darkest = sum;
          dark.set(colour);
        }
      }
      const higher = clamp((at(newEdge, c) - at(edge, c) - 0.05) / 0.2, 0, 1) * clamp(before, 0, 1);
      spot.behind = [0, 1, 2].map((k) => cut.data[i * 4 + k] + (dark[k] - cut.data[i * 4 + k]) * higher) as Spot["behind"];
    }
    spots.push(spot);
  }

  return {
    change: changeOf(moves),
    at: (share) => {
      const data = new Uint8ClampedArray(cut.data);
      const sum = new Float32Array(3);
      for (const { i, dx, dy, before, after, many, behind } of spots) {
        const over = clamp(before + (after - before) * share, 0, 1);
        const [x, y] = [(i % cut.width) + 0.5 + dx * share, Math.floor(i / cut.width) + 0.5 + dy * share];
        // Where a gap closes, several of the photo's pixels share one.
        sum.fill(0);
        for (let n = 0; n < many; n++) {
          sample(cut, x + ((n + 0.5) / many - 0.5) * (1 + (many - 1) * share), y, colour);
          for (let k = 0; k < 3; k++) sum[k] += colour[k] / many;
        }
        for (let k = 0; k < 3; k++) {
          const under = behind ? behind[k] : cut.data[i * 4 + k];
          const now = cut.data[i * 4 + k];
          data[i * 4 + k] = Math.round(now + (sum[k] * over + under * (1 - over) - now) * inside[i]);
        }
      }
      return { ...cut, data };
    },
  };
}

/** One pixel of the mouth that a moving tooth passes over. */
interface Spot {
  i: number;
  dx: number;
  dy: number;
  before: number;
  after: number;
  many: number;
  behind: [number, number, number] | null;
}

/** The dark line under a tooth belongs to it, and moves along. */
const MARGIN = 0.25;

/** For every spot of the grid where the teeth will be: where its picture is now, along the row, and how far up it goes. */
function layOut(moves: Move[]): { from: Float32Array; lift: Float32Array } {
  const FADE = 12;
  const from = new Float32Array(COLUMNS * LINES);
  const lift = new Float32Array(COLUMNS * LINES);
  for (let l = 0; l < LINES; l++) {
    const knots = moves.flatMap((m) => {
      const old = l - m.up / FINE;
      return (["left", "right"] as const).map((which) => {
        const now = at(m.tooth[which], old);
        return { from: now, to: m.middle + m.aside + (now - m.middle) * m.wider + m.upright * (upOf(old) - m.edge - 3.5), up: m.up };
      });
    });
    for (let i = 1; i < knots.length; i++) knots[i].to = Math.max(knots[i].to, knots[i - 1].to + 0.01);
    // Behind the eye teeth the movement fades out: soon if it's up or down, and slowly if it's along the row.
    [knots[0], knots[knots.length - 1]].forEach(({ from: now, to }, i) => {
      const way = i ? 1 : -1;
      const add = [3, FADE].map((d) => ({ from: to + way * d + (now - to) * (1 - d / FADE), to: to + way * d, up: 0 }));
      if (i) knots.push(...add);
      else knots.unshift(...add.reverse());
    });
    let k = 0;
    for (let c = 0; c < COLUMNS; c++) {
      const s = alongOf(c);
      while (k < knots.length - 2 && s > knots[k + 1].to) k++;
      const [a, b] = [knots[k], knots[k + 1]];
      const t = (s - a.to) / (b.to - a.to);
      const outside = t < 0 || t > 1;
      from[c * LINES + l] = outside ? s : a.from + (b.from - a.from) * t;
      lift[c * LINES + l] = outside ? 0 : a.up + (b.up - a.up) * t;
    }
  }
  return { from, lift };
}

/** Reads a table of the grid between its spots. */
function field(v: Float32Array, c: number, l: number): number {
  const [c0, l0] = [Math.min(COLUMNS - 2, Math.floor(c)), Math.floor(l)];
  const [kc, kl] = [c - c0, l - l0];
  const o = c0 * LINES + l0;
  return (v[o] * (1 - kl) + v[o + 1] * kl) * (1 - kc) + (v[o + LINES] * (1 - kl) + v[o + LINES + 1] * kl) * kc;
}
