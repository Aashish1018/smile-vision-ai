/** A picture as plain numbers, the way a canvas gives them: red, green, blue and how solid, row by row. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** How much more light there would have to be, by channel, for a photo to look as if it was taken in good, neutral light. */
export type Light = [number, number, number];

/** How much light each of a picture's 256 steps stands for, and the way back. */
export const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
export const bent = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const back = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));

/**
 * Colours as the eye sees them (CIE Lab), three numbers a pixel: how light, how red and how yellow. The same as in
 * imaging/preview.py on the server.
 */
export function toLab({ data }: Pick<Picture, "data">, [lr, lg, lb]: Light): Float32Array {
  const out = new Float32Array((data.length / 4) * 3);
  for (let i = 0, o = 0; i < data.length; i += 4, o += 3) {
    const [r, g, b] = [LINEAR[data[i]] * lr, LINEAR[data[i + 1]] * lg, LINEAR[data[i + 2]] * lb];
    const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
    const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
    const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
    out[o] = 116 * y - 16;
    out[o + 1] = 500 * (x - y);
    out[o + 2] = 200 * (y - z);
  }
  return out;
}

/** The way back, for one colour. Red, green and blue from 0 to 255, not rounded. */
export function fromLab(light: number, red: number, yellow: number, [lr, lg, lb]: Light): [number, number, number] {
  const fy = (light + 16) / 116;
  const x = back(fy + red / 500) * 0.95047;
  const y = back(fy);
  const z = back(fy - yellow / 200) * 1.08883;
  return [
    255 * bent((3.2404542 * x - 1.5371385 * y - 0.4985314 * z) / lr),
    255 * bent((-0.969266 * x + 1.8760108 * y + 0.041556 * z) / lg),
    255 * bent((0.0556434 * x - 0.2040259 * y + 1.0572252 * z) / lb),
  ];
}

export function percentile(values: ArrayLike<number>, share: number): number {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}

/**
 * What shines most in a photo counts as white, within reason: a bulb is warm and a room is dim, but a photo without anything
 * white in it stays as it is. The same rule as on the server.
 */
export function daylight({ data }: Pick<Picture, "data">): Light {
  const step = 4 * Math.max(1, Math.floor(data.length / 4 / 60_000));
  const white = [0, 1, 2].map((channel) => {
    const all: number[] = [];
    for (let i = channel; i < data.length; i += step) all.push(LINEAR[data[i]]);
    return Math.max(0.001, percentile(all, 0.99));
  });
  const mean = (white[0] + white[1] + white[2]) / 3;
  const more = Math.min(5, Math.max(1, 0.8 / mean));
  return white.map((w) => more / Math.min(1.5, Math.max(0.6, w / mean))) as Light;
}
