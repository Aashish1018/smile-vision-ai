import * as ort from "onnxruntime-web/wasm";
import loader from "../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url";
import binary from "../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url";
import see from "./see.onnx?url";
import tell from "./tell.onnx?url";
import { HIGH, WIDE, type Asked, type Told } from "./talk";

ort.env.wasm.wasmPaths = { mjs: loader, wasm: binary };
// Several threads only work on a page that shuts everybody else out, see the headers in vercel.json and nginx.conf.template.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = "error";

let ready: Promise<{ see: ort.InferenceSession; tell: ort.InferenceSession }> | undefined;
let seen: ort.Tensor | undefined;

/** One after the other: the runtime can't start two at once. */
const start = async () => ({ see: await ort.InferenceSession.create(see), tell: await ort.InferenceSession.create(tell) });

async function answer(asked: Asked): Promise<Omit<Extract<Told, { ok: true }>, "id" | "ok">> {
  const network = await (ready ??= start());
  if (asked.picture) {
    seen?.dispose();
    seen = (await network.see.run({ picture: new ort.Tensor("float32", asked.picture, [1, 3, HIGH, WIDE]) })).seen;
  }
  if (!asked.points || !seen) return {};
  const points = new ort.Tensor("float32", asked.points, [1, asked.points.length / 2, 1, 2]);
  const { masks, scores } = await network.tell.run({ seen, points });
  return { masks: (masks.data as Float32Array).slice(), scores: (scores.data as Float32Array).slice() };
}

self.onmessage = async ({ data }: MessageEvent<Asked>) => {
  try {
    const told = await answer(data);
    self.postMessage({ id: data.id, ok: true, ...told } satisfies Told, { transfer: told.masks ? [told.masks.buffer] : [] });
  } catch (error) {
    ready = undefined; // so that the next try starts over
    self.postMessage({ id: data.id, ok: false, why: String(error) } satisfies Told);
  }
};
