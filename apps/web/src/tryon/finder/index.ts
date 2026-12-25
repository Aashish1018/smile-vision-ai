import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import loader from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import binary from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import oldLoader from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url";
import oldBinary from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url";
import type { Point } from "@/teeth/outline";
import { lit } from "../light";
import model from "./face_landmarker.task?url";

/** The inner edge of the lips: the upper one from the left corner to the right, then the lower one back. */
const LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];

let finder: Promise<FaceLandmarker> | undefined;

/** Loads the finder, about 7 MB, once. Everything comes from our own site and runs on this device. */
export function getReady(): Promise<FaceLandmarker> {
  finder ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const quick = await FilesetResolver.isSimdSupported();
    return FaceLandmarker.createFromOptions(
      { wasmLoaderPath: quick ? loader : oldLoader, wasmBinaryPath: quick ? binary : oldBinary },
      {
        baseOptions: { modelAssetPath: model, delegate: "CPU" },
        runningMode: "IMAGE",
        numFaces: 1,
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
      },
    );
  })();
  finder.catch(() => (finder = undefined)); // so that the next try starts over
  return finder;
}

/** The same photo with more or less room around it. */
function framed(photo: HTMLCanvasElement, zoom: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [Math.round(photo.width / zoom), Math.round(photo.height / zoom)];
  const paint = canvas.getContext("2d")!;
  paint.fillStyle = "#777";
  paint.fillRect(0, 0, canvas.width, canvas.height);
  paint.drawImage(photo, (canvas.width - photo.width) / 2, (canvas.height - photo.height) / 2);
  return canvas;
}

/** When no face is found at first: more light, more room around it, closer up. */
const TRIES = [
  { light: 1, zoom: 1 },
  { light: 4, zoom: 1 },
  { light: 1, zoom: 0.6 },
  { light: 1, zoom: 2 },
  { light: 12, zoom: 1 },
  { light: 4, zoom: 0.6 },
];

/** The inner edge of the lips of whoever is in a photo, or null if there's no face to see. */
export async function findLips(photo: HTMLCanvasElement): Promise<Point[] | null> {
  const landmarker = await getReady();
  for (const { light, zoom } of TRIES) {
    const brighter = light === 1 ? photo : lit(photo, light);
    const canvas = zoom === 1 ? brighter : framed(brighter, zoom);
    const marks = landmarker.detect(canvas).faceLandmarks[0];
    if (!marks) continue;
    const [left, top] = [(canvas.width - photo.width) / 2, (canvas.height - photo.height) / 2];
    return LIPS.map((i) => [marks[i].x * canvas.width - left, marks[i].y * canvas.height - top]);
  }
  return null;
}
