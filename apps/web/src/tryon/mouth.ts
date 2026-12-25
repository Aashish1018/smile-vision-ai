import { daylight, percentile, toLab, type Light, type Picture } from "./colour";

/** What the finder says about a face in a photo. */
export interface Face {
  /** The inner edge of the lips, in pixels: from the corner on the left along the upper lip, and back along the lower one. */
  lips: [x: number, y: number][];
  /** How the head is turned: a rotation as nine numbers, row by row, with x to the right, y up and z to the viewer. */
  turn: number[];
  /** Pixels in a millimetre. */
  scale: number;
}

/** The mouth, cut out of the photo, and what's known about each of its pixels. */
export interface Mouth {
  cut: Picture;
  /** Where the cut belongs: its corner in the photo, and how many of the photo's pixels one of its own stands for. */
  at: { x: number; y: number; zoom: number };
  /** The face, in the cut's pixels. */
  face: Face;
  light: Light;
  /** Lightness, red and yellow of each pixel, as if the light had been good. */
  lab: Float32Array;
  /** 0 to 1, how far inside the lips. */
  inside: Float32Array;
  /** 0 to 1, how much it looks like a tooth. */
  tooth: Float32Array;
}

/** How much redder enamel gets for every bit that it gets more yellow. */
const FLESH = 0.45;
/** The mouth is at most this many pixels wide, which is what a phone shows of it. */
const WIDE = 640;
const ramp = (v: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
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
          const px = Math.min(width - 1, Math.max(0, Math.floor(x0 + (x + (i + 0.5) / n) * zoom)));
          const py = Math.min(height - 1, Math.max(0, Math.floor(y0 + (y + (j + 0.5) / n) * zoom)));
          const at = (py * width + px) * 4;
          for (let c = 0; c < 3; c++) sum[c] += data[at + c];
        }
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(sum[c] / (n * n));
      out[o + 3] = 255;
    }
  return { width: w, height: h, data: out };
}

/** A smooth line through the points of the lips, sharp only at the two corners of the mouth. */
function smooth(lips: Face["lips"]): Face["lips"] {
  const half = lips.length / 2;
  const out: Face["lips"] = [];
  for (const line of [lips.slice(0, half + 1), [...lips.slice(half), lips[0]]])
    for (let i = 0; i < line.length - 1; i++) {
      const [a, b, c, d] = [line[Math.max(0, i - 1)], line[i], line[i + 1], line[Math.min(line.length - 1, i + 2)]];
      for (let k = 0; k < 1; k += 0.125) {
        const spline = (n: 0 | 1) =>
          b[n] + 0.5 * k * (c[n] - a[n] + k * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + k * (3 * (b[n] - c[n]) + d[n] - a[n])));
        out.push([spline(0), spline(1)]);
      }
    }
  return out;
}

/** How much of each pixel is inside an outline, 0 to 1. */
function fill(outline: Face["lips"], width: number, height: number): Float32Array {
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

export function findMouth(photo: Picture, face: Face): Mouth {
  const xs = face.lips.map((p) => p[0]);
  const ys = face.lips.map((p) => p[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const zoom = Math.max(1, (right - left) / WIDE);
  const margin = (right - left) * 0.06;
  const [x, y] = [Math.floor(left - margin), Math.floor(top - margin)];
  const [w, h] = [Math.ceil((right + margin - x) / zoom), Math.ceil((bottom + margin - y) / zoom)];
  const cut = cutOut(photo, x, y, w, h, zoom);
  const lips = face.lips.map(([px, py]) => [(px - x) / zoom, (py - y) / zoom] as [number, number]);
  const light = daylight(photo);
  const lab = toLab(cut, light);
  const inside = fill(smooth(lips), w, h);
  return { cut, at: { x, y, zoom }, face: { lips, turn: face.turn, scale: face.scale / zoom }, light, lab, inside, tooth: teethIn(lab, inside) };
}

/** The same mouth after a change: what's a tooth and what isn't is looked at again. */
export function after(mouth: Mouth, cut: Picture): Mouth {
  const lab = toLab(cut, mouth.light);
  return { ...mouth, cut, lab, tooth: teethIn(lab, mouth.inside) };
}

/** Like the mask on the server: what's surely a tooth says what this person's teeth look like, and the rest is compared with that. */
function teethIn(lab: Float32Array, inside: Float32Array): Float32Array {
  const sure: [number[], number[], number[]] = [[], [], []];
  for (let i = 0, o = 0; i < inside.length; i++, o += 3) {
    const [l, a, b] = [lab[o], lab[o + 1], lab[o + 2]];
    if (inside[i] > 0.99 && l > 58 && a < 7 && b > -6 && b < 32 && Math.hypot(a, b) < 30) [l, a, b].forEach((v, c) => sure[c].push(v));
  }
  const [light, red, yellow] = sure.map((v) => percentile(v, 0.5));
  // Gums and lips are more red than yellow. Enamel in the shade gets redder too, but then it gets even more yellow.
  const flesh = red - yellow * FLESH;
  return inside.map((there, i) => {
    if (!there || !sure[0].length) return 0;
    const o = i * 3;
    return there * ramp(lab[o] / light, 0.2, 0.42) * (1 - ramp(lab[o + 1] - lab[o + 2] * FLESH - flesh, 6, 12)) * (1 - ramp(lab[o + 2] - yellow, 22, 32));
  });
}
