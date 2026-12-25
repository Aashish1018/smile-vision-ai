import { daylight, percentile, toLab } from "@/tryon/colour";
import { findLips } from "@/tryon/finder";
import { ask, CELL, COLUMNS, HIGH, look, ROWS, WIDE, type Answer } from "./finder";
import { areaOf, boxOf, closest, distance, hullOf, inside, outlineOf, shapeOf, type Box, type Point, type Shape } from "./outline";
import { cutsOff, dimness, draw, light, nextView, viewOf, type View } from "./view";

/** A tooth as it shows in the photo, in the photo's own pixels. */
export interface Tooth {
  outline: Point[];
  box: Box;
  area: number;
  /** Its middle, and which way it's longest. */
  shape: Shape;
  /** How sure the network is of this outline, 0 to 1. */
  sure: number;
  /** The photo ends in the middle of it. */
  cut?: boolean;
  /** How light, how red and how yellow it is in the middle of its shades (CIE Lab), after taking away the colour of the lamp. */
  colour: [light: number, red: number, yellow: number];
}

/** Colours of a view on the network's coarse grid, three numbers a cell. */
type Colours = Float32Array;

/** A question every so many pixels, and so many at once. */
const APART = 24;
const AT_ONCE = 6;
/** We give up on a view after this many questions in vain. */
const IN_VAIN = 48;
/** Once this many teeth stand next to each other, only what's around them is still worth a question. */
const ENOUGH = 3;
/** How good an answer has to be: by its own judgement, and by how little its edge moves when we're stricter or laxer. */
const GOOD = 0.8;
const STEADY = 0.75;
/** A tooth is this much of a view at least and at most, has few dents, and isn't a strip. */
const SMALLEST = 0.0015;
const BIGGEST = 0.15;
const ROUND = 0.86;
const LONGEST = 3.2;
/** Two outlines are the same tooth if this much of the smaller one is in both. */
const SAME = 0.5;
/** An outline that's wider than this, compared with its height, may hold two teeth that stand next to each other. */
const BROAD = 1;
/** It does if there's something on both sides of it that takes up at most this much of it, and together they fill it but hardly overlap. */
const PART = 0.8;
const FILLED = 0.75;
const OVERLAP = 0.15;
/** Teeth of one mouth differ less than this in how red they are. Lips and skin next to them differ more. */
const REDDER = 7;
/** Around teeth there are gums, lips and the dark of the mouth: this much redder or darker, along at least this much of the way. */
const GUMS = 6;
const DARK = 0.5;
const FRAMED = 0.5;
/** Looking costs a second, so not more often than this. */
const LOOKS = 3;
/** Lips that are open by less than this, as a share of their width, show no teeth. */
const SHUT = 0.06;

/** Enamel is light, and never as red as lips and gums under the same light. */
const enamel = (light: number, red: number, yellow: number, slack = 0) => light > 35 - slack && red < 0.45 * yellow + 11 + slack;

type Found = Tooth & { rank: number };

/** The best of the answers about one point that could be a tooth, with at most so many cells. */
function toothIn(answers: Answer[], colours: Colours, most = BIGGEST * COLUMNS * ROWS): Found | null {
  let best: Found | null = null;
  for (const { mask, score } of answers) {
    if (score < GOOD) continue;
    const cells: number[] = [];
    let [strict, lax] = [0, 0];
    mask.forEach((v, i) => {
      if (v > 0) cells.push(i);
      if (v > 1) strict++;
      if (v > -1) lax++;
    });
    const rank = (score * strict) / lax;
    if (strict / lax < STEADY || rank < (best?.rank ?? 0)) continue;
    if (cells.length < SMALLEST * mask.length || cells.length > most) continue;
    const colour = [0, 1, 2].map((c) => percentile(cells.map((i) => colours[i * 3 + c]), 0.5)) as Tooth["colour"];
    if (!enamel(...colour)) continue;
    const outline = outlineOf(smooth(mask), COLUMNS, ROWS);
    const box = boxOf(outline);
    const area = areaOf(outline);
    if (area < 0.85 * cells.length || area < ROUND * areaOf(hullOf(outline))) continue;
    const shape = shapeOf(outline);
    if (shape.longer > LONGEST) continue;
    best = { outline, box, area, shape, sure: score, colour, rank };
  }
  return best;
}

/** Every number becomes the mean of itself and its eight neighbours, which takes the fringes off an outline. */
function smooth(mask: Float32Array): Float32Array {
  const out = new Float32Array(mask.length);
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLUMNS; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          sum += mask[Math.min(ROWS - 1, Math.max(0, y + dy)) * COLUMNS + Math.min(COLUMNS - 1, Math.max(0, x + dx))];
        }
      out[y * COLUMNS + x] = sum / 9;
    }
  return out;
}

/** How much of the smaller of two outlines is in both, from a few dozen places in it. */
function shared(a: Tooth, b: Tooth): number {
  const [small, large] = a.area < b.area ? [a, b] : [b, a];
  if (small.box.right < large.box.left || large.box.right < small.box.left) return 0;
  if (small.box.bottom < large.box.top || large.box.bottom < small.box.top) return 0;
  let [both, all] = [0, 0];
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++) {
      const x = small.box.left + ((i + 0.5) / 10) * (small.box.right - small.box.left);
      const y = small.box.top + ((j + 0.5) / 10) * (small.box.bottom - small.box.top);
      if (!inside(small.outline, x, y)) continue;
      all++;
      if (inside(large.outline, x, y)) both++;
    }
  return all ? both / all : 0;
}

/** How much redder it is around every cell than in it, on whichever of a few scales shows it best. */
function redAround(colours: Colours): Float32Array {
  const sums = new Float64Array((COLUMNS + 1) * (ROWS + 1));
  for (let y = 0; y < ROWS; y++)
    for (let x = 0, line = 0; x < COLUMNS; x++) {
      line += colours[(y * COLUMNS + x) * 3 + 1];
      sums[(y + 1) * (COLUMNS + 1) + x + 1] = sums[y * (COLUMNS + 1) + x + 1] + line;
    }
  return Float32Array.from({ length: COLUMNS * ROWS }, (_, i) => {
    const [x, y] = [i % COLUMNS, Math.floor(i / COLUMNS)];
    const around = [6, 12, 24].map((far) => {
      const [x0, y0, x1, y1] = [Math.max(0, x - far), Math.max(0, y - far), Math.min(COLUMNS, x + far + 1), Math.min(ROWS, y + far + 1)];
      const at = (cx: number, cy: number) => sums[cy * (COLUMNS + 1) + cx];
      return (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / ((x1 - x0) * (y1 - y0));
    });
    return Math.max(...around) - colours[i * 3 + 1];
  });
}

/** How much of the way around some teeth, taken together, there's something redder or much darker than they are. */
function framed(teeth: Tooth[], colours: Colours): number {
  const size = Math.sqrt(percentile(teeth.map((t) => t.area), 0.5));
  const [light, red] = [0, 1].map((c) => percentile(teeth.map((t) => t.colour[c]), 0.5));
  let [good, all] = [0, 0];
  for (const { outline, shape } of teeth) {
    const { middle } = shape;
    for (let i = 0; i < outline.length; i += 3) {
      const [dx, dy] = [outline[i][0] - middle[0], outline[i][1] - middle[1]];
      const more = 1 + (0.18 * size) / Math.hypot(dx, dy);
      const [x, y] = [middle[0] + dx * more, middle[1] + dy * more];
      if (teeth.some((t) => inside(t.outline, x, y))) continue;
      all++;
      const [cx, cy] = [Math.round(x), Math.round(y)];
      if (cx < 0 || cy < 0 || cx >= COLUMNS || cy >= ROWS) continue; // cut off by the picture's edge, so we can't tell
      const cell = (cy * COLUMNS + cx) * 3;
      if (colours[cell + 1] > red + GUMS || colours[cell] < DARK * light) good++;
    }
  }
  return all ? good / all : 0;
}

/** Two crowded teeth sometimes end up in one outline. So the network gets asked again about both sides of every broad one. */
async function parted(teeth: Tooth[], colours: Colours): Promise<Tooth[]> {
  const broad = teeth.filter((t) => wide(t) > BROAD * high(t));
  const points = broad.flatMap(({ outline, box }) =>
    [0.25, 0.75].map((share): Point => {
      const x = box.left + share * (box.right - box.left);
      const { top, bottom } = boxOf(outline.filter((p) => Math.abs(p[0] - x) < 1));
      return [(x + 0.5) * CELL, ((top + bottom) / 2 + 0.5) * CELL];
    }),
  );
  const answers: Answer[] = [];
  for (let i = 0; i < points.length; i += AT_ONCE) answers.push(...(await ask(points.slice(i, i + AT_ONCE))));
  return teeth.flatMap((tooth) => {
    const i = broad.indexOf(tooth);
    if (i < 0) return [tooth];
    const [a, b] = [0, 1].map((side) => toothIn(answers.slice((2 * i + side) * 3, (2 * i + side + 1) * 3), colours, PART * tooth.area));
    const two = a && b && shared(a, b) < OVERLAP && a.area + b.area > FILLED * tooth.area;
    return two ? [a, b] : [tooth];
  });
}

/** Everything in one view that could be a tooth, in the network's coarse grid. */
async function teethIn(photo: HTMLCanvasElement, view: View): Promise<Tooth[]> {
  const [large, small] = [draw(photo, view, WIDE), draw(photo, view, COLUMNS)];
  const more = dimness(small);
  light(large, more);
  light(small, more);
  await look(large);
  const colours = toLab(small, daylight(small));
  const around = redAround(colours);
  const points: { at: Point; red: number; like: number }[] = [];
  for (let y = APART / 2; y < HIGH; y += APART)
    for (let x = APART / 2; x < WIDE; x += APART) {
      const i = Math.floor(y / CELL) * COLUMNS + Math.floor(x / CELL);
      const [light, red, yellow] = colours.subarray(i * 3, i * 3 + 3);
      const [px, py] = [view.left + x * view.zoom, view.top + y * view.zoom];
      if (px < 0 || py < 0 || px > photo.width || py > photo.height || !enamel(light, red, yellow, 3)) continue;
      points.push({ at: [x, y], red, like: light / 4 + around[i] });
    }
  points.sort((a, b) => b.like - a.like);
  let found: Found[] = [];
  let vain = 0;
  while (points.length && vain < IN_VAIN) {
    const group = together(found);
    const near = group.length >= ENOUGH ? reachOf(group) : null;
    const reddest = near ? redOf(group) + REDDER : Infinity;
    const now: Point[] = [];
    for (let i = 0; i < points.length && now.length < AT_ONCE; ) {
      const [x, y] = points[i].at.map((v) => v / CELL - 0.5);
      const covered = points[i].red > reddest || found.some((t) => inside(t.outline, x, y));
      const far = near && (x < near.left || x > near.right || y < near.top || y > near.bottom);
      if (covered || !far) {
        if (!covered) now.push(points[i].at);
        points.splice(i, 1);
      } else i++;
    }
    if (!now.length) break;
    const answers = await ask(now);
    now.forEach((_, i) => {
      const tooth = toothIn(answers.slice(i * 3, i * 3 + 3), colours);
      vain++;
      if (!tooth) return;
      const rivals = found.filter((t) => shared(t, tooth) > SAME);
      if (rivals.some((t) => t.rank >= tooth.rank)) return;
      vain = 0;
      found = [...found.filter((t) => !rivals.includes(t)), tooth];
    });
  }
  const teeth = await parted(together(found), colours);
  return teeth.length && framed(teeth, colours) > FRAMED ? teeth : [];
}

/** From the coarse grid of a view to the photo's own pixels. */
function toPhoto({ outline, area, ...rest }: Tooth, { left, top, zoom }: View, photo: HTMLCanvasElement): Tooth {
  const cell = CELL * zoom;
  const line = outline.map(([x, y]): Point => [left + (x + 0.5) * cell, top + (y + 0.5) * cell]);
  const box = boxOf(line);
  const cut = Math.min(box.left, box.top, photo.width - box.right, photo.height - box.bottom) < 1.5 * cell;
  return { ...rest, outline: line, box, cut, shape: shapeOf(line), area: area * cell ** 2 };
}

const wide = ({ box }: Tooth) => box.right - box.left;
const high = ({ box }: Tooth) => box.bottom - box.top;

/** Where the next tooth could be: around these, about as far as a tooth is big. */
function reachOf(group: Tooth[]): Box {
  const { left, top, right, bottom } = boxOf(group.flatMap((t) => t.outline));
  const size = percentile(group.map((t) => Math.max(wide(t), high(t))), 0.5);
  return { left: left - size, top: top - 0.6 * size, right: right + size, bottom: bottom + size };
}

/** Teeth stand next to each other. A shiny nose, a white shirt or a wall is on its own. */
export function together(all: Tooth[]): Tooth[] {
  const left = new Set(all);
  let best: Tooth[] = [];
  const weight = (group: Tooth[]) => group.reduce((sum, t) => sum + Math.sqrt(t.area), 0);
  while (left.size) {
    const group = [left.values().next().value!];
    left.delete(group[0]);
    for (const tooth of group)
      for (const other of left) {
        const alike = Math.max(tooth.area, other.area) < 9 * Math.min(tooth.area, other.area);
        if (!alike || distance(tooth.outline, other.outline) > 0.6 * Math.sqrt(Math.min(tooth.area, other.area))) continue;
        group.push(other);
        left.delete(other);
      }
    if (weight(group) > weight(best)) best = group;
  }
  const red = redOf(best);
  return best.filter((t) => t.colour[1] < red + REDDER);
}

const redOf = (teeth: Tooth[]) => percentile(teeth.map((t) => t.colour[1]), 0.5);

/** Finds every tooth that shows in a photo, whether that's a whole face or only a mouth. */
export async function findTeeth(photo: HTMLCanvasElement): Promise<Tooth[]> {
  const whole = viewOf({ left: 0, top: 0, right: photo.width, bottom: photo.height }, 1);
  const lips = await findLips(photo).then((line) => line && boxOf(line)).catch(() => null);
  const near = lips && viewOf(lips, 1.4);
  // Where to look first, and where else if there are no teeth. In a picture of only a mouth, the face finder often sees shut lips in the wrong place.
  const shut = lips && lips.bottom - lips.top < SHUT * (lips.right - lips.left);
  const [first, second] = !near ? [whole] : shut ? [whole, near] : [near, whole];
  let view = first;
  let best: Tooth[] = [];
  for (let looks = 1; looks <= LOOKS; looks++) {
    const teeth = (await teethIn(photo, view)).map((t) => toPhoto(t, view, photo));
    // The outline of a tooth that the view cuts off ends where the view does, and not where the tooth does.
    const uncut = teeth.filter((t) => !cutsOff(t.box, view, photo));
    if (uncut.length > best.length - 2) best = uncut;
    if (teeth.length < ENOUGH) {
      if (looks > 1 || !second) break;
      view = second;
      continue;
    }
    const next = nextView(boxOf(teeth.flatMap((t) => t.outline)), view, photo);
    if (!next) break;
    view = next;
  }
  return best;
}

/** Is there nothing between two teeth but gum and the dark of the mouth? Anything light that isn't red is a tooth that we missed. */
export function nothingBetween(photo: HTMLCanvasElement, a: Tooth, b: Tooth): boolean {
  const { left, top, zoom } = viewOf(boxOf([...a.outline, ...b.outline]));
  const image = draw(photo, { left, top, zoom }, COLUMNS);
  light(image, dimness(image));
  const colours = toLab(image, daylight(image));
  const [from, to] = closest(a.outline, b.outline);
  const clear = [0.3, 0.4, 0.5, 0.6, 0.7].filter((t) => {
    const [x, y] = [0, 1].map((c) => Math.floor((from[c] + t * (to[c] - from[c]) - [left, top][c]) / zoom / CELL));
    const [light, red, yellow] = colours.subarray((y * COLUMNS + x) * 3, (y * COLUMNS + x) * 3 + 3);
    return !enamel(light, red, yellow);
  });
  return clear.length > 2;
}
