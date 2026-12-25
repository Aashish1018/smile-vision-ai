import type { Tooth } from "./find";
import type { Point } from "./outline";

/** How finely we look for the line between the rows: so many steps across and down. */
const ACROSS = 72;
const DOWN = 90;
/** What the line pays, in tooth sizes, for each of its steps: for cutting into a tooth, for having none above or below, for bending. */
const CUT = 3;
const NONE_ABOVE = 0.42;
const NONE_BELOW = 0.34;
const BEND = 9;
const STEEPEST = 3;

export interface Rows {
  /** How far the rows lean, as an angle from the horizontal. */
  angle: number;
  upper: Tooth[];
  lower: Tooth[];
}

const middleOf = (tooth: Tooth): Point => tooth.shape.middle;

/** Which way the rows run: the direction in which the teeth are spread most. Nobody holds a camera more than half sideways. */
function leaning(teeth: Tooth[]): number {
  const middles = teeth.map(middleOf);
  const [mx, my] = [0, 1].map((c) => middles.reduce((sum, p) => sum + p[c], 0) / middles.length);
  let [xx, yy, xy] = [0, 0, 0];
  for (const [x, y] of middles) {
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
    xy += (x - mx) * (y - my);
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  return Math.abs(angle) > Math.PI / 4 ? 0 : angle;
}

export const turned = ([x, y]: Point, angle: number): Point => [
  x * Math.cos(angle) + y * Math.sin(angle),
  y * Math.cos(angle) - x * Math.sin(angle),
];

/** From where to where a tooth reaches on a vertical line. */
function crossing(outline: Point[], x: number): [number, number] | null {
  let [top, bottom] = [Infinity, -Infinity];
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    if (ax > x === bx > x) return;
    const y = ay + ((x - ax) / (bx - ax)) * (by - ay);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  });
  return bottom > top ? [top, bottom] : null;
}

/**
 * Upper and lower teeth. Between them runs a line from one side to the other that cuts as little as possible into any tooth,
 * bends as little as possible and has teeth above and below it wherever there are some. Where only one row shows, it's nearly
 * always the upper one.
 */
export function rowsOf(teeth: Tooth[]): Rows {
  const angle = leaning(teeth);
  const lying = teeth.map((t) => t.outline.map((p) => turned(p, angle)));
  const all = lying.flat();
  const size = Math.sqrt(teeth.reduce((sum, t) => sum + t.area, 0) / teeth.length);
  const [left, right] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [top, bottom] = [Math.min(...all.map((p) => p[1])) - size / 3, Math.max(...all.map((p) => p[1])) + size / 3];
  const step = (bottom - top) / (DOWN - 1);
  const [x, y] = [(i: number) => left + ((i + 0.5) / ACROSS) * (right - left), (j: number) => top + j * step];

  const cost = Array.from({ length: ACROSS }, (_, i) => {
    const here = lying.flatMap((outline) => crossing(outline, x(i)) ?? []);
    return Array.from({ length: DOWN }, (_, j) => {
      if (!here.length) return 0;
      let [sum, above, below] = [0, false, false];
      for (let k = 0; k < here.length; k += 2) {
        const [from, to] = [y(j) - here[k], here[k + 1] - y(j)];
        if (from > 0 && to > 0) sum += (CUT * Math.min(from, to)) / size;
        if (from > to) above = true;
        else below = true;
      }
      return sum + (above ? 0 : NONE_ABOVE) + (below ? 0 : NONE_BELOW);
    });
  });
  // The cheapest way to every place, from left to right, and then back along the best one.
  const came: number[][] = [];
  let sofar = cost[0];
  for (let i = 1; i < ACROSS; i++) {
    const from: number[] = [];
    sofar = cost[i].map((c, j) => {
      let best = Infinity;
      for (let k = Math.max(0, j - STEEPEST); k <= Math.min(DOWN - 1, j + STEEPEST); k++) {
        const sum = sofar[k] + BEND * (((j - k) * step) / size) ** 2;
        if (sum < best) [best, from[j]] = [sum, k];
      }
      return best + c;
    });
    came.push(from);
  }
  const line = [sofar.indexOf(Math.min(...sofar))];
  for (let i = came.length - 1; i >= 0; i--) line.unshift(came[i][line[0]]);

  const isUpper = (tooth: Tooth) => {
    const [mx, my] = turned(middleOf(tooth), angle);
    const i = Math.min(ACROSS - 1, Math.max(0, Math.round(((mx - left) / (right - left)) * ACROSS - 0.5)));
    return my < y(line[i]);
  };
  const inOrder = (row: Tooth[]) => row.sort((a, b) => turned(middleOf(a), angle)[0] - turned(middleOf(b), angle)[0]);
  return { angle, upper: inOrder(teeth.filter(isUpper)), lower: inOrder(teeth.filter((t) => !isUpper(t))) };
}
