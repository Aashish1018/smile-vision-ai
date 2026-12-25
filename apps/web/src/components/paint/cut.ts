import type { Measured } from "@/lib/api";

type Teeth = Measured["teeth"];
interface Size {
  width: number;
  height: number;
}
export interface Frame extends Size {
  x: number;
  y: number;
}

/** The teeth take this much of the part that's sent, and it's this much wider than high: enough to paint them in the same light. */
const FILL = 0.6;
const SHAPE = 4 / 3;
/** The painter has no use for more pixels than this along the longer side. */
const LONGEST = 1200;

/** The part of a photo around the teeth. */
export function frameOf(teeth: Teeth, photo: Size): Frame {
  const points = teeth.flatMap((tooth) => tooth.line);
  const [across, down] = [points.map(([x]) => x * photo.width), points.map(([, y]) => y * photo.height)];
  const [left, right, top, bottom] = [Math.min(...across), Math.max(...across), Math.min(...down), Math.max(...down)];
  const width = Math.round(Math.min(photo.width, Math.max(right - left, (bottom - top) * SHAPE) / FILL));
  const height = Math.round(Math.min(photo.height, Math.max(width / SHAPE, (bottom - top) / FILL)));
  const start = (middle: number, length: number, end: number) => Math.round(Math.min(Math.max(middle - length / 2, 0), end - length));
  return { x: start((left + right) / 2, width, photo.width), y: start((top + bottom) / 2, height, photo.height), width, height };
}

/** The same teeth, as shares of that part. */
export function within(teeth: Teeth, { x, y, width, height }: Frame, photo: Size): Teeth {
  const share = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 1e4) / 1e4;
  return teeth.map(({ fdi, line }) => ({ fdi, line: line.map(([a, b]) => [share((a * photo.width - x) / width), share((b * photo.height - y) / height)]) }));
}

/** What leaves the phone when somebody presses the button: the mouth, what's right around it, and where its teeth are. */
export async function partOf(photo: HTMLCanvasElement, teeth: Teeth): Promise<{ photo: Blob; teeth: Teeth }> {
  const frame = frameOf(teeth, photo);
  const scale = Math.min(1, LONGEST / Math.max(frame.width, frame.height));
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [Math.round(frame.width * scale), Math.round(frame.height * scale)];
  const paint = canvas.getContext("2d")!;
  paint.imageSmoothingQuality = "high";
  paint.drawImage(photo, frame.x, frame.y, frame.width, frame.height, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
  if (!blob) throw new Error("This photo couldn't be drawn");
  return { photo: blob, teeth: within(teeth, frame, photo) };
}

/** A photo in 32 by 32 colours. That tells it from others, and stays the same when another browser version draws it a bit differently. */
export function printOf(photo: HTMLCanvasElement): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const paint = canvas.getContext("2d")!;
  paint.imageSmoothingQuality = "high";
  paint.drawImage(photo, 0, 0, 32, 32);
  return paint.getImageData(0, 0, 32, 32).data.filter((_, i) => i % 4 !== 3);
}

export const samePhoto = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 3);
