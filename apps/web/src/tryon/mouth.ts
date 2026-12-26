import { boxOf, hullOf, type Point } from "@/teeth/outline";
import type { Fit } from "@/teeth/ruler";
import type { Body } from "./body";
import { daylight, percentile, toLab, type Light, type Picture } from "./colour";

/** The mouth, cut out of the photo, and what's known about each of its pixels. */
export interface Mouth {
  cut: Picture;
  /** Where the cut belongs: its corner in the photo, and how many of the photo's pixels one of its own stands for. */
  at: { x: number; y: number; zoom: number };
  /** Its pixels in a millimetre. */
  scale: number;
  light: Light;
  /** Lightness, red and yellow of each pixel, as if the light had been good. */
  lab: Float32Array;
  /** 0 to 1, how far a pixel is inside the mouth. Nothing outside of it ever changes. */
  inside: Float32Array;
  /** 0 to 1, how much of a pixel is tooth. */
  tooth: Float32Array;
}

/** The cut is at most this many pixels wide, which is what a phone shows of it. */
const WIDE = 720;
/** Room around the teeth, in millimetres. */
const ROOM = 4;
/** Nothing is painted further than this from today's teeth, in millimetres. */
const GROW = 1.2;

export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/** From 0 to 1 on the way from one number to another, without a corner at either end. */
export const ramp = (v: number, from: number, to: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Part of a picture, made smaller by averaging. */
export function cutOut({ data, width, height }: Picture, x0: number, y0: number, w: number, h: number, zoom: number): Picture {
  const out = new Uint8ClampedArray(w * h * 4);
  const n = Math.max(1, Math.round(zoom)); // samples across each pixel
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const px = clamp(Math.floor(x0 + (x + (i + 0.5) / n) * zoom), 0, width - 1);
          const py = clamp(Math.floor(y0 + (y + (j + 0.5) / n) * zoom), 0, height - 1);
          const at = (py * width + px) * 4;
          for (let c = 0; c < 3; c++) sum[c] += data[at + c];
        }
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(sum[c] / (n * n));
      out[o + 3] = 255;
    }
  return { width: w, height: h, data: out };
}

/** How much of each pixel is inside an outline, 0 to 1. */
export function fill(outline: Point[], width: number, height: number): Float32Array {
  const LINES = 4;
  const out = new Float32Array(width * height);
  for (let l = 0; l < height * LINES; l++) {
    const y = (l + 0.5) / LINES;
    const hits: number[] = [];
    outline.forEach(([x1, y1], i) => {
      const [x2, y2] = outline[(i + 1) % outline.length];
      if (y1 <= y !== y2 <= y) hits.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    });
    hits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hits.length; i += 2)
      for (let x = Math.max(0, Math.floor(hits[i])); x < Math.min(width, hits[i + 1]); x++)
        out[Math.floor(y) * width + x] += Math.max(0, Math.min(x + 1, hits[i + 1]) - Math.max(x, hits[i])) / LINES;
  }
  return out;
}

/** Every pixel becomes the mean of those around it, first across and then down. */
export function blur(values: Float32Array, width: number, height: number, reach: number): Float32Array {
  const r = Math.max(1, Math.round(reach));
  const pass = (from: Float32Array, along: number, lines: number, step: number, line: number) => {
    const out = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      for (let k = -r; k < along + r; k++) {
        if (k + r < along) sum += from[l * line + (k + r) * step];
        if (k - r > 0) sum -= from[l * line + (k - r - 1) * step];
        if (k >= 0 && k < along) out[l * line + k * step] = sum / (2 * r + 1);
      }
    }
    return out;
  };
  return pass(pass(values, width, height, 1, width), height, width, width, 1);
}

/**
 * Which pixels are surely inside the mouth: today's teeth, and what's between them. Lips curve around teeth, so a line from one tooth
 * to another doesn't cross them. Close to its edge it goes from 1 to 0.
 */
function insideOf(teeth: Point[][], own: Float32Array, width: number, height: number, scale: number): Float32Array {
  const all = fill(hullOf(teeth.flat()), width, height);
  const column = new Float32Array(own.length); // from the highest to the lowest tooth above each other
  for (let x = 0; x < width; x++) {
    let [top, bottom] = [height, -1];
    for (let y = 0; y < height; y++) if (own[y * width + x] > 0.5) [top, bottom] = [Math.min(top, y), y];
    for (let y = top; y <= bottom; y++) column[y * width + x] = 1;
  }
  const near = blur(column, width, height, GROW * scale);
  return all.map((v, i) => Math.max(own[i], v * ramp(near[i], 0.02, 0.1)));
}

export function findMouth(photo: Picture, { matches, pose }: Fit): Mouth {
  const outlines = matches.map((m) => m.tooth.outline);
  const { left, right, top, bottom } = boxOf(outlines.flat());
  const room = ROOM * Math.exp(pose.size);
  const zoom = Math.max(1, (right - left + 2 * room) / WIDE);
  const [x, y] = [Math.floor(left - room), Math.floor(top - room)];
  const [w, h] = [Math.ceil((right + room - x) / zoom), Math.ceil((bottom + room - y) / zoom)];
  const cut = cutOut(photo, x, y, w, h, zoom);
  const scale = Math.exp(pose.size) / zoom;
  const light = daylight(photo);
  const teeth = outlines.map((line) => line.map(([px, py]): Point => [(px - x) / zoom, (py - y) / zoom]));
  const tooth = new Float32Array(w * h);
  for (const line of teeth) fill(line, w, h).forEach((v, i) => (tooth[i] = Math.max(tooth[i], v)));
  return { cut, at: { x, y, zoom }, scale, light, lab: toLab(cut, light), inside: insideOf(teeth, tooth, w, h, scale), tooth };
}

/** A tooth in the pixels of the cut instead of the photo's. */
export const toCut = ({ at: { x, y, zoom } }: Mouth, body: Body): Body => ({
  ...body,
  middle: [(body.middle[0] - x) / zoom, (body.middle[1] - y) / zoom],
  wide: body.wide / zoom,
  high: body.high / zoom,
});

/** The same mouth after a change, and where its teeth are now. */
export const after = (mouth: Mouth, cut: Picture, tooth = mouth.tooth): Mouth => ({ ...mouth, cut, lab: toLab(cut, mouth.light), tooth });

/** What's a tooth, what's flesh and what's the dark of the mouth, going by colour. Teeth are compared with these teeth, not with a number. */
export function kinds({ lab, tooth }: Mouth): { light: number; flesh: (i: number) => number } {
  const seen: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < tooth.length; i++) if (tooth[i] > 0.99) for (let c = 0; c < 3; c++) seen[c].push(lab[i * 3 + c]);
  const [light, red, yellow] = seen.map((v) => percentile(v, 0.5));
  // Gums and lips are more red than yellow. Enamel in the shade gets redder too, but then it gets even more yellow.
  return { light, flesh: (i) => lab[i * 3 + 1] - red - 0.45 * (lab[i * 3 + 2] - yellow) };
}
