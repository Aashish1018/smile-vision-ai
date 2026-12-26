import type { Point } from "@/teeth/outline";
import { around, mean, reachAt, type Body } from "./body";
import { bent, LINEAR, percentile, type Picture } from "./colour";
import { blur, clamp, kinds, ramp, type Mouth } from "./mouth";
import { onTheWay, type Move } from "./plan";

/** At the very edge of an outline, half of what we see may be gum or a neighbour. We take the colours from this many millimetres further in. */
const INSET = 0.3;
/** Around a tooth, this many millimetres are a mix of tooth and gum. */
const RIM = 0.45;
/** How far a tooth's soft shadow reaches, in millimetres, and how dark it is right next to it. */
const SHADOW = 0.35;
const SHADE = 0.45;
/** Light, red and dark, compared with these teeth: this much redder is flesh, this part of their light is the dark of the mouth. */
export const FLESH = 7;
const DARK = 0.4;
const DARKER = 0.2;
/** Gum has at least this part of the red that most of the gum in this photo has. What's less red is a lip. */
const GUM = 0.7;
/** Between the gum and the inside of the mouth one goes over into the other, in millimetres. */
const SOFT = 0.6;
/** Gum next to a tooth has the tooth's shadow on it if it has less light than this part of the gum around, and a bit of tooth in it if it's this much less red. */
const SHADED = 0.88;
const LESS_RED = 0.02;
/** What a neighbour hides today stands in its shade. In line it doesn't: so much of the difference goes, and at most this many times more light. */
const EVEN = 0.75;
const LIGHTER = 1.7;

/**
 * Fills a picture from the pixels that are known: every other one gets the mean of the known ones around it, and the further away
 * they are the wider it looks. It does so by making the picture smaller and smaller, and then coming back.
 */
function fillIn(data: ArrayLike<number>, known: Float32Array, width: number, height: number): Float32Array {
  const weight = Float32Array.from(known);
  const colour = Float32Array.from({ length: weight.length * 3 }, (_, i) => data[Math.floor(i / 3) * 4 + (i % 3)] * weight[Math.floor(i / 3)]);
  const levels = [{ width, height, colour, weight }];
  while (Math.min(levels[levels.length - 1].width, levels[levels.length - 1].height) > 1) {
    const big = levels[levels.length - 1];
    const [w, h] = [Math.ceil(big.width / 2), Math.ceil(big.height / 2)];
    const small = { width: w, height: h, colour: new Float32Array(w * h * 3), weight: new Float32Array(w * h) };
    for (let y = 0; y < big.height; y++)
      for (let x = 0; x < big.width; x++) {
        const [from, to] = [y * big.width + x, (y >> 1) * w + (x >> 1)];
        small.weight[to] += big.weight[from];
        for (let c = 0; c < 3; c++) small.colour[to * 3 + c] += big.colour[from * 3 + c];
      }
    // One known pixel says as much as four.
    for (let i = 0; i < small.weight.length; i++)
      if (small.weight[i] > 1) {
        for (let c = 0; c < 3; c++) small.colour[i * 3 + c] /= small.weight[i];
        small.weight[i] = 1;
      }
    levels.push(small);
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const [big, small] = [levels[l], levels[l + 1]];
    for (let y = 0; y < big.height; y++)
      for (let x = 0; x < big.width; x++) {
        const i = y * big.width + x;
        const missing = 1 - big.weight[i];
        if (missing <= 0) continue;
        const [sx, sy] = [clamp((x - 0.5) / 2, 0, small.width - 1), clamp((y - 0.5) / 2, 0, small.height - 1)];
        const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
        const [right, down] = [x0 + 1 < small.width ? 3 : 0, y0 + 1 < small.height ? small.width * 3 : 0];
        const at = (y0 * small.width + x0) * 3;
        for (let c = 0; c < 3; c++) big.colour[i * 3 + c] += missing * between(small.colour, at + c, right, down, sx - x0, sy - y0);
        big.weight[i] = 1;
      }
  }
  return colour;
}

/** The value between four neighbours: one, the one to its right, and the two below. */
function between(values: ArrayLike<number>, at: number, right: number, down: number, fx: number, fy: number): number {
  const above = values[at] + fx * (values[at + right] - values[at]);
  const below = values[at + down] + fx * (values[at + down + right] - values[at + down]);
  return above + fy * (below - above);
}

/** Calls `at` for every pixel of a tooth and next to it, with how far out it is (1 is the edge), in which direction, and how many pixels beyond the edge. */
function pixels(body: Body, more: number, width: number, height: number, at: (i: number, out: number, angle: number, beyond: number) => void) {
  const { middle, lean, wide, high } = body;
  const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
  const most = Math.max(1, ...body.reach);
  const [w, h] = [(wide * Math.abs(cos) + high * Math.abs(sin)) * most + more, (wide * Math.abs(sin) + high * Math.abs(cos)) * most + more];
  for (let y = Math.max(0, Math.floor(middle[1] - h)); y < Math.min(height, middle[1] + h); y++)
    for (let x = Math.max(0, Math.floor(middle[0] - w)); x < Math.min(width, middle[0] + w); x++) {
      const [dx, dy] = [x + 0.5 - middle[0], y + 0.5 - middle[1]];
      const [u, v] = [(dx * cos + dy * sin) / wide, (dy * cos - dx * sin) / high];
      const angle = Math.atan2(v, u);
      const out = Math.hypot(u, v) / reachAt(body, angle);
      const beyond = out ? Math.hypot(dx, dy) * (1 - 1 / out) : -Infinity;
      if (beyond < more) at(y * width + x, out, angle, beyond);
    }
}

/** For a place in the square around a tooth, how much more red (0), green (1) or blue (2) it needs to look like most of that tooth. */
type Shade = (u: number, v: number, c: number) => number;
const CELLS = 9;
const SAMPLES = 5 * CELLS;

function shadeOf({ data, width, height }: Picture, body: Body): Shade {
  const cells = Array.from({ length: CELLS * CELLS }, () => [0, 0, 0, 0]);
  const all: number[][] = [[], [], []];
  const [cos, sin] = [Math.cos(body.lean), Math.sin(body.lean)];
  for (let j = 0; j < SAMPLES; j++)
    for (let i = 0; i < SAMPLES; i++) {
      const [u, v] = [i, j].map((k) => ((k + 0.5) / SAMPLES) * 2 - 1);
      if (Math.hypot(u, v) > 0.9 * reachAt(body, Math.atan2(v, u))) continue;
      const [x, y] = [u * body.wide, v * body.high];
      const [px, py] = [Math.floor(body.middle[0] + x * cos - y * sin), Math.floor(body.middle[1] + x * sin + y * cos)];
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const cell = cells[Math.floor(j / 5) * CELLS + Math.floor(i / 5)];
      cell[3]++;
      for (let c = 0; c < 3; c++) {
        const light = LINEAR[data[(py * width + px) * 4 + c]] + 0.002;
        cell[c] += light;
        all[c].push(light);
      }
    }
  const usual = all.map((v) => percentile(v, 0.5));
  // Every cell together with those around it: what's wide is shade, and what's narrow is a line or a stain, which stays.
  const more = cells.flatMap((_, k) => {
    const sum = [0, 0, 0, 0];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const [x, y] = [(k % CELLS) + dx, Math.floor(k / CELLS) + dy];
        if (x >= 0 && y >= 0 && x < CELLS && y < CELLS) cells[y * CELLS + x].forEach((v, c) => (sum[c] += v));
      }
    return usual.map((v, c) => (sum[3] ? clamp((v * sum[3]) / sum[c], 1 / LIGHTER, LIGHTER) ** EVEN : 1));
  });
  return (u, v, c) => {
    const [x, y] = [u, v].map((k) => clamp(((k + 1) / 2) * CELLS - 0.5, 0, CELLS - 1.001));
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    return between(more, (y0 * CELLS + x0) * 3 + c, 3, CELLS * 3, x - x0, y - y0);
  };
}

/** How much light one of a picture's steps stands for, also between two of them. */
const linear = (v: number) => {
  const k = Math.min(254, Math.floor(v));
  return LINEAR[k] + (v - k) * (LINEAR[k + 1] - LINEAR[k]);
};

/** What the teeth are drawn on. */
interface Sheet {
  width: number;
  height: number;
  /** Red, green and blue of every pixel. */
  colour: Float32Array;
  /** 0 to 1, how much of a pixel is tooth. */
  tooth: Float32Array;
}
interface Drawn {
  move: Move;
  now: Body;
  /** 0 to 1. A tooth that hardly moves looks just as it does in the photo. */
  much: number;
  /** How far we take its colours from in every direction: a bit less far than it reaches, and without the notches of its outline. */
  calm: Float32Array;
  shade?: Shade;
}

/** Draws a tooth with the pixels that it has in the photo. Only its own: what comes out from behind a neighbour is stretched from what we see. */
function drawTooth({ width, height, colour, tooth }: Sheet, { data }: Picture, { move: { from, match }, now, much, calm, shade }: Drawn, scale: number) {
  const [cos, sin] = [Math.cos(from.lean), Math.sin(from.lean)];
  const seen = { ...from, reach: from.reach.map((r, k) => r + much * (calm[k] - r)) };
  const inset = much * INSET * scale;
  const up = match.upper ? -1 : 1;
  pixels(now, 3 * SHADOW * scale, width, height, (i, out, angle, beyond) => {
    if (beyond > -0.5) {
      // What's right behind it lies in its shadow. A neck sits in the gum, so there it's fainter.
      const dark = 1 - much * SHADE * (1 - 0.6 * ramp(Math.sin(angle) * up, 0.2, 0.7)) * Math.exp(-Math.max(0, beyond) / (SHADOW * scale));
      for (let c = 0; c < 3; c++) colour[i * 3 + c] *= dark;
    }
    const cover = clamp(0.5 - beyond, 0, 1);
    if (!cover) return;
    const [share, reach] = [Math.min(1, out), reachAt(seen, angle)];
    const [x, y] = [reach * Math.cos(angle) * from.wide, reach * Math.sin(angle) * from.high]; // the edge in this direction
    const closer = share * (1 - (inset / Math.max(Math.hypot(x, y), 2 * inset || 1)) * share ** 2);
    const [px, py] = [x * closer, y * closer];
    const sx = clamp(from.middle[0] + px * cos - py * sin - 0.5, 0, width - 1.001);
    const sy = clamp(from.middle[1] + px * sin + py * cos - 0.5, 0, height - 1.001);
    const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
    for (let c = 0; c < 3; c++) {
      let v = between(data, (y0 * width + x0) * 4 + c, 4, width * 4, sx - x0, sy - y0);
      if (shade) v = 255 * bent(Math.min(1, linear(v) * (1 + much * (shade(px / from.wide, py / from.high, c) - 1))));
      colour[i * 3 + c] += cover * (v - colour[i * 3 + c]);
    }
    tooth[i] = Math.max(tooth[i], cover);
  });
}

/** How far down the gum reaches in every column of the picture: to the middle of every tooth, and between two of them down to where they touch. */
function gumLine(teeth: Drawn[], up: number, scale: number, width: number): { at: Float32Array; moves: Uint8Array } | null {
  const line: Point[] = [];
  const moves = new Uint8Array(width); // 1 between two teeth of which at least one moves
  const sorted = [...teeth].sort((a, b) => a.now.middle[0] - b.now.middle[0]);
  sorted.forEach(({ now: b, move }, i) => {
    if (i) {
      const a = sorted[i - 1].now;
      if (move.far || sorted[i - 1].move.far) moves.fill(1, Math.max(0, Math.ceil(a.middle[0])), Math.max(0, Math.ceil(b.middle[0])));
      const [left, right] = [a.middle[0] + a.wide, b.middle[0] - b.wide];
      const neck = (a.middle[1] + up * a.high + b.middle[1] + up * b.high) / 2;
      // The further apart they are, the flatter the gum between them.
      line.push([(left + right) / 2, neck - up * Math.min(a.high, b.high) * (0.95 - 0.7 * ramp((right - left) / scale, 0.4, 2))]);
    }
    line.push(b.middle);
  });
  if (line.length < 2) return null;
  let k = 1;
  const at = Float32Array.from({ length: width }, (_, x) => {
    while (k < line.length - 1 && line[k][0] < x) k++;
    const [[ax, ay], [bx, by]] = [line[k - 1], line[k]];
    return ay + (by - ay) * clamp((x - ax) / (bx - ax), 0, 1);
  });
  return { at, moves };
}

export interface Moment {
  picture: Picture;
  /** 0 to 1, how much of a pixel is tooth now. */
  tooth: Float32Array;
}

/** Where no tooth hides another, the photo itself can be pushed: this many millimetres around a tooth go along with it. */
const ALONG = 5;
/** Over these many millimetres around the teeth the push fades out, so that nothing tears. */
const FADE = 2;
/** But not where a tooth would come out from behind another by more than this share of its width, or go further than this, in millimetres. */
const HIDES = 0.2;
const NEAR = 2.5;

/** The inside of the mouth and what slides along next to it, from 1 to 0. */
export const slides = ({ inside, cut: { width, height }, scale }: Mouth): Float32Array =>
  blur(inside, width, height, (FADE / 2) * scale).map((v, i) => Math.max(inside[i], Math.min(1, 2 * v)));

/** Whether next to nothing comes out from behind anything, so that nothing has to be made up. */
export const canPush = (moves: Move[]) => moves.every(({ from, to, far }) => far < NEAR && to.wide / from.wide < 1 + HIDES);

/** Which tooth is closest to every pixel, as its number from 1, and how many millimetres away its edge is. */
function closestTo(bodies: Body[], width: number, height: number, scale: number) {
  const [who, far] = [new Uint8Array(width * height), new Float32Array(width * height).fill(Infinity)];
  bodies.forEach((body, n) =>
    pixels(body, scale, width, height, (i, _, __, beyond) => {
      if (beyond / scale < far[i]) [who[i], far[i]] = [n + 1, beyond / scale];
    }),
  );
  return { who, far };
}

/** Pushes the photo's own pixels: a tooth moves as one piece, and gum, gaps and the dark behind stretch or close up between them. */
function push(mouth: Mouth, moves: Move[], t: number): Moment {
  const { cut, inside, scale, tooth } = mouth;
  const { width, height, data } = cut;
  const count = width * height;
  const [dx, dy, all] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  // Every tooth keeps its own size and shape.
  const bodies = moves.map((move): Body => ({ ...onTheWay(move, t), wide: move.from.wide, high: move.from.high, reach: move.from.reach }));
  const [before, after] = [moves.map((m) => m.from), bodies].map((all) => closestTo(all, width, height, scale));
  moves.forEach(({ from, match }, n) => {
    const now = bodies[n];
    const turn = from.lean - now.lean;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    pixels(now, ALONG * scale, width, height, (i, _, __, beyond) => {
      const mm = Math.max(0, beyond) / scale;
      const much = (match.upper ? 4 : 1) * (1 / (mm + 0.03) ** 3 - 1 / (ALONG + 0.03) ** 3);
      const [x, y] = [(i % width) + 0.5 - now.middle[0], Math.floor(i / width) + 0.5 - now.middle[1]];
      dx[i] += much * (from.middle[0] - now.middle[0] + x * cos - y * sin - x);
      dy[i] += much * (from.middle[1] - now.middle[1] + x * sin + y * cos - y);
      all[i] += much;
    });
  });
  const near = slides(mouth);
  const out = new Uint8ClampedArray(data);
  const teeth = Float32Array.from(tooth);
  const known = new Float32Array(count).fill(1);
  for (let i = 0; i < count; i++) {
    if (!all[i] || !near[i]) continue;
    // Next to the teeth things only slide along: a lip never goes up or down.
    const [x, y] = [(dx[i] / all[i]) * near[i], (dy[i] / all[i]) * inside[i]];
    if (Math.hypot(x, y) < 0.02) continue;
    const [sx, sy] = [clamp((i % width) + x, 0, width - 1.001), clamp(Math.floor(i / width) + y, 0, height - 1.001)];
    const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
    for (let c = 0; c < 3; c++) out[i * 4 + c] = between(data, (y0 * width + x0) * 4 + c, 4, width * 4, sx - x0, sy - y0);
    teeth[i] = between(tooth, y0 * width + x0, 1, width, sx - x0, sy - y0);
    // Next to a tooth we'd see a bit of another one, or of its own edge, which has gone elsewhere.
    const there = Math.round(sy) * width + Math.round(sx);
    if (before.far[there] < 0.4 && (before.who[there] !== after.who[i] || after.far[i] > before.far[there] + 0.3)) known[i] = 1 - ramp(after.far[i], 0.05, 0.35);
  }
  if (known.some((v) => v < 1)) {
    // What's around it, but not the teeth: gum, or the dark behind them.
    const filled = fillIn(out, known.map((v, i) => (after.far[i] < 0.3 || v < 1 ? 0 : v)), width, height);
    known.forEach((v, i) => {
      teeth[i] *= v;
      if (v < 1) for (let c = 0; c < 3; c++) out[i * 4 + c] += (1 - v) * (filled[i * 3 + c] - out[i * 4 + c]);
    });
  }
  return { picture: { width, height, data: out }, tooth: teeth };
}

/**
 * Gets everything ready to draw the teeth on their way into line, from 0, today, to 1. The moves are in the cut's own pixels. Behind
 * the teeth there's gum on one side of the line where they touch and the dark of the mouth on the other, both from the photo itself.
 */
export function wayInto(mouth: Mouth, moves: Move[]): (t: number) => Moment {
  if (canPush(moves)) return (t) => push(mouth, moves, t);
  const { cut, lab, inside, scale } = mouth;
  const { width, height, data } = cut;
  const count = width * height;
  const { light, flesh } = kinds(mouth);

  // What has to be made up: where a tooth stood that moves away, and around it where the photo is a mix of tooth and gum.
  const [bare, rim] = [new Float32Array(count), new Float32Array(count)];
  for (const { from, free, match } of moves.filter((m) => m.far && !m.stays))
    pixels(from, RIM * scale, width, height, (i, _, angle, beyond) => {
      // Right above a neck that we don't see the end of there's a lip, and that stays as it is.
      const lip = free < 0.5 && Math.sin(angle) * (match.upper ? -1 : 1) > 0.5;
      if (beyond < (lip ? 0.5 : 1.5)) bare[i] = 1;
      if (!lip) rim[i] = 1;
    });
  // Which side of the line where teeth touch a pixel is on today: gum above zero, the inside of the mouth below.
  const today = [false, true].map((upper) =>
    gumLine(
      moves.filter((m) => m.match.upper === upper).map((move) => ({ move, now: move.from, much: 0, calm: move.from.reach })),
      upper ? -1 : 1,
      scale,
      width,
    ),
  );
  const deepAt = ([lower, upper]: typeof today, i: number) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    return [upper ? upper.at[x] - y : -1, lower ? y - lower.at[x] : -1];
  };
  const [gum, dark, within] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) {
    if (!inside[i] || bare[i]) continue;
    if (mouth.tooth[i] > 0.5) bare[i] = rim[i];
    else if (!rim[i] && lab[i * 3] < DARK * light) dark[i] = 1;
    else if (flesh(i) > FLESH) {
      if (Math.max(...deepAt(today, i)) > 0) gum[i] = 1;
      else within[i] = 1;
    }
    else bare[i] = rim[i];
  }
  // A brown lip isn't gum: it's a good deal less red.
  const red = GUM * percentile(Float32Array.from([...gum.keys()].filter((i) => gum[i]), (i) => lab[i * 3 + 1]), 0.7);
  const gums = fillIn(data, gum.map((v, i) => (rim[i] || lab[i * 3 + 1] < red ? 0 : v)), width, height);
  const lightOf = (from: ArrayLike<number>, at: number) => from[at] + from[at + 1] + from[at + 2] + 1;
  for (let i = 0; i < count; i++) {
    if (!rim[i] || !gum[i]) continue;
    const [here, near] = [lightOf(data, i * 4), lightOf(gums, i * 3)];
    if (here < SHADED * near || data[i * 4] / here < gums[i * 3] / near - LESS_RED) bare[i] = 1;
  }
  // Behind the biting edges there may be a tongue in the light. Then it isn't black there.
  const darks = fillIn(data, dark.map((v, i) => (rim[i] ? 0 : within[i] || (lab[i * 3] > DARKER * light ? 0 : v))), width, height);
  const calms = new Map(moves.map((m) => [m, around(around(m.from.reach, 3, (near) => Math.min(...near)), 3, mean)]));
  // What stands behind another tooth today is in its shade.
  const shades = new Map(moves.filter((m) => m.to.wide > 1.03 * m.from.wide).map((m) => [m, shadeOf(cut, m.from)]));

  return (t) => {
    const teeth = moves.map((move): Drawn => {
      return { move, now: onTheWay(move, t), much: move.stays ? 0 : ramp(move.far * t, 0.05, 0.35), calm: calms.get(move)!, shade: shades.get(move) };
    });
    const order = ({ move }: Drawn) => move.front - (move.stays ? 9 : 0);
    const rows = [false, true].map((upper) => teeth.filter((d) => d.move.match.upper === upper).sort((a, b) => order(a) - order(b)));
    const [lower, upper] = [gumLine(rows[0], 1, scale, width), gumLine(rows[1], -1, scale, width)];
    const sheet: Sheet = { width, height, colour: new Float32Array(count * 3), tooth: mouth.tooth.map((v, i) => (bare[i] ? 0 : v)) };
    for (let i = 0; i < count; i++) {
      const x = i % width;
      // How many pixels this one is on the gum's side of the line. Dark places there close up when teeth move together.
      const [above, below] = deepAt([lower, upper], i);
      const deep = Math.max(above, below);
      const closes = dark[i] && ((above > 0 && upper?.moves[x]) || (below > 0 && lower?.moves[x]));
      const stays = !inside[i] || (!bare[i] && !closes);
      const pink = ramp(deep / scale, -SOFT, SOFT);
      for (let c = 0; c < 3; c++) sheet.colour[i * 3 + c] = stays ? data[i * 4 + c] : darks[i * 3 + c] + pink * (gums[i * 3 + c] - darks[i * 3 + c]);
    }
    for (const drawn of rows.flat()) drawTooth(sheet, cut, drawn, scale);

    const out = new Uint8ClampedArray(count * 4);
    const begun = ramp(t, 0, 0.15);
    for (let i = 0; i < count; i++) {
      const much = inside[i] * begun;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = data[i * 4 + c] + much * (sheet.colour[i * 3 + c] - data[i * 4 + c]);
      out[i * 4 + 3] = 255;
      sheet.tooth[i] = mouth.tooth[i] + much * (sheet.tooth[i] - mouth.tooth[i]);
    }
    return { picture: { width, height, data: out }, tooth: sheet.tooth };
  };
}
