/**
 * A quick look at a photo on the person's own device, before anything is sent. It only measures light, focus
 * and size, so it can say "this may be hard to read" and nothing about teeth.
 */
export interface PhotoCheck {
  light: "good" | "dark" | "washed out";
  sharp: boolean;
  big: boolean;
}

/** Everything is measured at this size, so the numbers mean the same for every camera. */
export const CHECK_SIDE = 512;
/** Shortest side, in pixels, that leaves enough of a tooth to look at. */
const SMALLEST = 480;
const TILES = 8;

/** RGBA pixels, as a canvas gives them. */
export function checkPixels(data: Uint8ClampedArray, width: number, height: number): Pick<PhotoCheck, "light" | "sharp"> {
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return { light: light(grey, width, height), sharp: sharpness(grey, width, height) > 0.26 };
}

/** Judged by the brightest spots in the middle, not by the average, so it doesn't depend on anyone's skin. */
function light(grey: Float32Array, width: number, height: number): PhotoCheck["light"] {
  const middle: number[] = [];
  for (let y = Math.floor(height * 0.2); y < height * 0.8; y++)
    for (let x = Math.floor(width * 0.2); x < width * 0.8; x++) middle.push(grey[y * width + x]);
  if (percentile(middle, 0.95) < 90) return "dark";
  return middle.filter((v) => v > 250).length / middle.length > 0.2 ? "washed out" : "good";
}

/**
 * How crisp the crispest parts are: edge strength against contrast, tile by tile. Only some of a good portrait is
 * in focus, so the best tiles count. Dividing by contrast keeps a dim photo from looking blurred.
 */
function sharpness(grey: Float32Array, width: number, height: number): number {
  const scores: number[] = [];
  for (let ty = 0; ty < TILES; ty++)
    for (let tx = 0; tx < TILES; tx++) {
      const edges: number[] = [];
      let sum = 0;
      let squares = 0;
      const [x0, x1] = [tx, tx + 1].map((t) => 1 + Math.floor((t * (width - 2)) / TILES));
      const [y0, y1] = [ty, ty + 1].map((t) => 1 + Math.floor((t * (height - 2)) / TILES));
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = y * width + x;
          const v = grey[i];
          sum += v;
          squares += v * v;
          edges.push(Math.abs(4 * v - grey[i - 1] - grey[i + 1] - grey[i - width] - grey[i + width]));
        }
      const mean = sum / edges.length;
      const contrast = Math.sqrt(Math.max(0, squares / edges.length - mean * mean));
      if (contrast > 6) scores.push(percentile(edges, 0.95) / contrast); // a plain wall says nothing about focus
    }
  return scores.length ? percentile(scores, 0.85) : 0;
}

function percentile(values: number[], p: number): number {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

/** Looks at an image, or at the current frame of a video. */
export function checkPhoto(source: HTMLImageElement | HTMLVideoElement): PhotoCheck {
  const [w, h] = source instanceof HTMLVideoElement ? [source.videoWidth, source.videoHeight] : [source.naturalWidth, source.naturalHeight];
  const scale = Math.min(1, CHECK_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(TILES * 3, Math.round(w * scale));
  canvas.height = Math.max(TILES * 3, Math.round(h * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { ...checkPixels(data, canvas.width, canvas.height), big: Math.min(w, h) >= SMALLEST };
}

/** What to do about it, worst first. Nothing to say means the photo looks fine. */
export function advice({ light, sharp, big }: PhotoCheck): string | null {
  if (light === "dark") return "A bit dark, try facing a window";
  if (light === "washed out") return "Too bright, step out of the direct light";
  if (!sharp) return "A bit blurry, hold still";
  if (!big) return "A small photo, a closer one shows more";
  return null;
}
