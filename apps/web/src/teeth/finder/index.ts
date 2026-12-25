import type { Point } from "../outline";
import { ANSWERS, COLUMNS, HIGH, ROWS, WIDE, type Asked, type Told } from "./talk";

export { CELL, COLUMNS, HIGH, ROWS, WIDE } from "./talk";

/** One answer to "what's at this point?" */
export interface Answer {
  /** Above zero where it is, and the higher the surer. Row by row on the coarse grid. */
  mask: Float32Array;
  /** How good the network thinks its answer is, 0 to 1. */
  score: number;
}

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, { done: (told: Extract<Told, { ok: true }>) => void; failed: (why: Error) => void }>();

function send(asked: Omit<Asked, "id">): Promise<Extract<Told, { ok: true }>> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Told>) => {
      const who = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.ok) who?.done(data);
      else who?.failed(new Error(data.why));
    };
    worker.onerror = (event) => {
      waiting.forEach(({ failed }) => failed(new Error(event.message || "The worker didn't start")));
      waiting.clear();
      worker?.terminate();
      worker = undefined;
    };
  }
  const id = ++last;
  return new Promise((done, failed) => {
    waiting.set(id, { done, failed });
    worker!.postMessage({ id, ...asked } satisfies Asked, [asked.picture, asked.points].flatMap((v) => (v ? [v.buffer] : [])));
  });
}

/** Loads the network, about 14 MB, once. Everything comes from our own site and runs on this device. */
export const getReady = () => send({}).then(() => {});

/** Shows the network a picture. After that it can be asked about points of it. */
export async function look({ data }: ImageData): Promise<void> {
  const size = WIDE * HIGH;
  const picture = new Float32Array(3 * size);
  for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) picture[c * size + i] = data[i * 4 + c];
  await send({ picture });
}

/** What's at these points of the picture? Three answers for each of them. */
export async function ask(points: Point[]): Promise<Answer[]> {
  const { masks, scores } = await send({ points: Float32Array.from(points.flat()) });
  const cells = COLUMNS * ROWS;
  return Array.from({ length: points.length * ANSWERS }, (_, i) => ({ mask: masks!.subarray(i * cells, (i + 1) * cells), score: scores![i] }));
}
