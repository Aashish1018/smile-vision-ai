import { Arch, type Jaw } from "@/jaw/anatomy";
import { percentile } from "./colour";
import type { Mouth } from "./mouth";
import { Row, type Place } from "./row";

/** One tooth on the photo: where its two sides are along the arch, in millimetres, for every line of the grid. */
export interface Tooth {
  fdi: number;
  left: Float32Array;
  right: Float32Array;
}

/** A row of teeth, found on the photo. */
export interface Found {
  row: Row;
  /** How far up the biting edge is, for every column of the grid. */
  edge: Float32Array;
  /** How far up the lip is that covers the other end. */
  lip: Float32Array;
  /** From left to right on the photo. */
  teeth: Tooth[];
}

/** The mouth is read on a grid of an eighth of a millimetre, flattened out along the arch. */
export const FINE = 0.125;
const SIDE = 26;
const TOP = 13;
const FLOOR = -13;
export const COLUMNS = (2 * SIDE) / FINE + 1;
export const LINES = (TOP - FLOOR) / FINE + 1;
export const alongOf = (column: number) => column * FINE - SIDE;
export const upOf = (line: number) => line * FINE + FLOOR;
/** The other way, not rounded. */
export const columnOf = (along: number) => (along + SIDE) / FINE;
export const lineOf = (up: number) => (up - FLOOR) / FINE;

/** What the mouth shows along the arch, column by column: how light it is next to a typical tooth, and how much like one. */
interface Flat {
  light: Float32Array;
  tooth: Float32Array;
  inside: Float32Array;
}

function flatten({ cut: { width, height }, lab, tooth, inside }: Mouth, row: Row): Flat {
  const flat: Flat = { light: new Float32Array(COLUMNS * LINES), tooth: new Float32Array(COLUMNS * LINES), inside: new Float32Array(COLUMNS * LINES) };
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < tooth.length; i++) {
    sum += lab[i * 3] * tooth[i];
    weight += tooth[i];
  }
  const typical = sum / Math.max(1, weight);
  for (let c = 0; c < COLUMNS; c++) {
    if (alongOf(c) < row.from || alongOf(c) > row.to) continue;
    for (let l = 0; l < LINES; l++) {
      const [x, y] = row.toPhoto(alongOf(c), upOf(l));
      const [x0, y0] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
      if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) continue;
      const [kx, ky] = [x - 0.5 - x0, y - 0.5 - y0];
      const i = y0 * width + x0;
      const at = (v: (i: number) => number) => (v(i) * (1 - kx) + v(i + 1) * kx) * (1 - ky) + (v(i + width) * (1 - kx) + v(i + width + 1) * kx) * ky;
      const o = c * LINES + l;
      flat.light[o] = at((p) => lab[p * 3]) / typical;
      flat.tooth[o] = at((p) => tooth[p]);
      flat.inside[o] = at((p) => inside[p]);
    }
  }
  return flat;
}

/** The best path from left to right through a table of scores, where every step up or down costs something. */
function path(score: Float32Array, columns: number, lines: number, cost: number, reach: number): Int16Array {
  const best = Float32Array.from(score.subarray(0, lines));
  const from = new Int8Array(columns * lines);
  const next = new Float32Array(lines);
  for (let c = 1; c < columns; c++) {
    for (let l = 0; l < lines; l++) {
      let top = -Infinity;
      for (let d = -reach; d <= reach; d++) {
        const v = l + d < 0 || l + d >= lines ? -Infinity : best[l + d] - cost * Math.abs(d);
        if (v > top) {
          top = v;
          from[c * lines + l] = d;
        }
      }
      next[l] = top + score[c * lines + l];
    }
    best.set(next);
  }
  const out = new Int16Array(columns);
  out[columns - 1] = best.indexOf(Math.max(...best));
  for (let c = columns - 1; c > 0; c--) out[c - 1] = out[c] + from[c * lines + out[c]];
  return out;
}

/** Smooths a line with the average of its neighbours. */
function blur(line: Float32Array, reach: number): Float32Array {
  return line.map((_, i) => {
    const near = line.subarray(Math.max(0, i - reach), i + reach + 1);
    return near.reduce((a, b) => a + b, 0) / near.length;
  });
}

/** Adds up a column so that the sum over any stretch is a subtraction. */
function sums(values: Float32Array, column: number): Float32Array {
  const out = new Float32Array(LINES + 1);
  for (let l = 0; l < LINES; l++) out[l + 1] = out[l] + values[column * LINES + l];
  return out;
}

/**
 * The line where the upper teeth end: tooth above it, and something dark or a lip right below it. Upper teeth show 4 to 11
 * millimetres, which tells this line from the one along the lower lip.
 */
function upperEdge({ light, tooth, inside }: Flat): Int16Array {
  const score = new Float32Array(COLUMNS * LINES);
  const n = (mm: number) => Math.round(mm / FINE);
  for (let c = 0; c < COLUMNS; c++) {
    const total = sums(tooth, c);
    const mean = (from: number, to: number) => (total[Math.min(LINES, Math.max(0, to))] - total[Math.min(LINES, Math.max(0, from))]) / (to - from);
    let lip = LINES - 1;
    while (lip > 0 && inside[c * LINES + lip] < 0.5) lip--;
    if (!lip) continue;
    for (let l = n(1); l < LINES - n(1); l++) {
      const o = c * LINES + l;
      const above = mean(l + n(0.25), l + n(3));
      let dark = 0;
      for (let d = 0; d <= n(0.75); d++) {
        const here = Math.min(light[o - d], tooth[o - d]);
        const beside = Math.max(light[o - d - n(0.75)] ?? 0, light[o - d + n(0.75)] ?? 0);
        dark = Math.max(dark, Math.min(1, 1 - here + 3 * Math.max(0, beside - light[o - d] - 0.04)));
      }
      const drop = light[o + n(0.25)] - light[o - n(0.25)];
      const shows = (lip - l) * FINE;
      const odd = Math.max(0, 4 - shows, shows - 11);
      score[o] = above + dark + 0.8 * Math.max(0, drop) - 0.15 * odd * odd;
    }
  }
  return path(score, COLUMNS, LINES, 0.07, 2);
}

/** How much every place along the arch looks like the line between two teeth: darker than what's beside it, all the way up. */
function seams(flat: Flat, edge: ArrayLike<number>, jaw: Jaw): Float32Array {
  const out = new Float32Array(COLUMNS);
  const wide = Math.round(1.4 / FINE);
  const way = jaw === "upper" ? 1 : -1;
  const [near, far] = [Math.round(0.6 / FINE), Math.round((jaw === "upper" ? 6 : 4) / FINE)];
  const look = enamel(flat);
  for (let c = wide; c < COLUMNS - wide; c++)
    for (const lean of [-0.16, -0.08, 0, 0.08, 0.16]) {
      let sum = 0;
      for (let k = near; k < far; k++) {
        const at = c + Math.round(lean * (k - (near + far) / 2));
        const l = edge[c] + way * k;
        const here = look(at, l);
        let [left, right] = [0, 0];
        for (let d = 2; d <= wide; d++) {
          left = Math.max(left, look(at - d, l));
          right = Math.max(right, look(at + d, l));
        }
        sum += Math.min(1, Math.max(0, Math.min(left, right) - here) / 0.3);
      }
      out[c] = Math.max(out[c], sum / (far - near));
    }
  return out;
}

/** How many teeth to look for on each side of the middle. The outer ones can be out of sight. */
const EACH = 5;
/** How much the width of a tooth may differ from the average, as a share. */
const LOOSE = 0.13;
const BEYOND = Math.round(20 / FINE);

/** Finds the lines between the teeth: places that look like one, about as far apart as teeth are wide. */
function lines(seam: Float32Array, jaw: Jaw, shown: (column: number) => boolean): number[] {
  const specs = new Arch(jaw).teeth.filter((t) => t.distal === 1).slice(0, EACH).map((t) => t.width);
  const widths = [...[...specs].reverse(), ...specs];
  const count = COLUMNS + 2 * BEYOND;
  /** What it's worth to have a line here: nothing where the mouth doesn't show it, and less than nothing on a plain tooth. */
  const worth = Float32Array.from({ length: count }, (_, i) => {
    const c = i - BEYOND;
    return c < 0 || c >= COLUMNS || !shown(c) ? 0 : seam[c] - 0.1;
  });
  let best = { at: [] as number[], score: -Infinity };
  for (let size = 0.76; size <= 1.22; size += 0.04) {
    // Line by line from left to right: the best score with this line in that place, and where the one before it was.
    let score = Float32Array.from(worth);
    const from: Int16Array[] = [];
    widths.forEach((width, i) => {
      const w = (width * size) / FINE;
      const [least, most] = [Math.round(w * 0.6), Math.round(w * 1.45)];
      const next = new Float32Array(count).fill(-1e9);
      const back = new Int16Array(count);
      for (let c = least; c < count; c++) {
        for (let d = least; d <= most && d <= c; d++) {
          const v = score[c - d] - ((d - w) / (w * LOOSE)) ** 2 * 0.1;
          if (v > next[c]) {
            next[c] = v;
            back[c] = c - d;
          }
        }
        next[c] += worth[c];
        if (i + 1 === EACH) next[c] -= (alongOf(c - BEYOND) / 3) ** 2 * 0.12; // the middle of the teeth is near the middle of the face
      }
      score = next;
      from.push(back);
    });
    let at = score.indexOf(Math.max(...score));
    const total = score[at] - ((size - 0.96) / 0.12) ** 2 * 0.08;
    if (total <= best.score) continue;
    const all = [at];
    for (let i = widths.length - 1; i >= 0; i--) all.unshift((at = from[i][at]));
    best = { at: all.map((v) => v - BEYOND), score: total };
  }
  return best.at;
}

/** How bright a spot is, counting only what looks like a tooth. */
const enamel = ({ light, tooth }: Flat) => (c: number, l: number) =>
  c < 0 || c >= COLUMNS || l < 0 || l >= LINES ? 0 : light[c * LINES + l] * Math.min(1, 0.4 + tooth[c * LINES + l]);

/** The two sides of the line between two teeth: where the left one ends and the right one begins, line by line. */
function sides(flat: Flat, edge: ArrayLike<number>, column: number, jaw: Jaw): { left: Float32Array; right: Float32Array } {
  const look = enamel(flat);
  const n = (mm: number) => Math.round(mm / FINE);
  const way = jaw === "upper" ? 1 : -1;
  const aside = n(1.25);
  const start = edge[Math.min(COLUMNS - 1, Math.max(0, column))];
  // Only as far as the lip lets see. Beyond that the sides go straight on.
  let tall = n(9);
  while (tall > n(2) && !(flat.inside[column * LINES + start + way * tall] > 0.9)) tall--;
  const across = 2 * aside + 1;
  // The darkest way up between the teeth.
  const dark = new Float32Array(tall * across);
  for (let k = 0; k < tall; k++)
    for (let d = 0; d < across; d++) dark[k * across + d] = 1 - look(column + d - aside, start + way * k) - 0.02 * Math.abs(d - aside) * FINE;
  const middle = path(dark, tall, across, 0.12, 1);
  const out = { left: new Float32Array(LINES), right: new Float32Array(LINES) };
  const found = [new Float32Array(tall), new Float32Array(tall)];
  for (let k = 0; k < tall; k++) {
    const l = start + way * k;
    const c = column + middle[k] - aside;
    [-1, 1].forEach((side, i) => {
      let top = 0;
      for (let d = 0; d <= n(3); d++) top = Math.max(top, look(c + side * d, l));
      const enough = top * 0.72;
      let d = 0;
      while (d < n(2.5) && look(c + side * d, l) < enough) d++;
      // Between two columns, for a smooth side.
      const [a, b] = [look(c + side * (d - 1), l), look(c + side * d, l)];
      found[i][k] = alongOf(c + side * (d && b > a ? d - (b - enough) / (b - a) : d));
    });
  }
  const steady = found.map((v) => blur(v.map((_, k) => percentile(v.subarray(Math.max(0, k - 4), k + 5), 0.5)), 4));
  for (let l = 0; l < LINES; l++) {
    const k = Math.min(tall - 1, Math.max(2, way * (l - start)));
    [out.left[l], out.right[l]] = [steady[0][k], steady[1][k]];
  }
  return out;
}

const FRONT = [15, 14, 13, 12, 11, 21, 22, 23, 24, 25];

/** Finds the upper teeth, or nothing where a photo doesn't let you tell one tooth from the next. */
export function findUpper(mouth: Mouth): Found | null {
  const { lips, turn, scale } = mouth.face;
  const half = lips.length / 2;
  const [a, b] = [lips[half / 2], lips[half + half / 2]];
  const place: Place = { x: (a[0] + b[0]) / 2, y: a[1] + (b[1] - a[1]) * 0.6, scale };
  const row = new Row("upper", turn, place);
  const flat = flatten(mouth, row);
  const edge = upperEdge(flat);
  const seam = seams(flat, edge, "upper");
  const shown = (c: number) => {
    const l = edge[c] + Math.round(2.5 / FINE);
    return l < LINES && flat.inside[c * LINES + l] > 0.5;
  };
  const at = lines(seam, "upper", shown);
  // The five lines around the four front teeth say whether this worked. One of them may be hard to see.
  if (at.slice(3, 8).filter((c) => seam[c] > 0.4).length < 4) return null;
  const between = at.map((c) => sides(flat, edge, c, "upper"));
  const lip = Float32Array.from({ length: COLUMNS }, (_, c) => {
    let l = LINES - 1;
    while (l > 0 && flat.inside[c * LINES + l] < 0.5) l--;
    const [here, above] = [flat.inside[c * LINES + l], flat.inside[c * LINES + l + 1] ?? 0];
    return upOf(l + (here > above ? (here - 0.5) / (here - above) : 0));
  });
  return {
    row,
    edge: blur(Float32Array.from(edge, upOf), 2),
    lip: blur(lip, 3),
    teeth: FRONT.map((fdi, i) => ({ fdi, left: between[i].right, right: between[i + 1].left })),
  };
}
