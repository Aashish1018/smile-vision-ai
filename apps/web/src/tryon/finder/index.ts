import type { FaceLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";
import loader from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import binary from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import oldLoader from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url";
import oldBinary from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url";
import { bent, LINEAR, percentile } from "../colour";
import type { Face } from "../mouth";
import model from "./face_landmarker.task?url";

/** A face with everything the finder says about it. */
export interface FoundFace extends Face {
  /** All 478 points, in pixels. The third number is how far back a point is, on about the same scale. */
  points: [x: number, y: number, z: number][];
}

/** The inner edge of the lips: the upper one from the left corner to the right, then the lower one back. */
const LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
/** An iris is about as wide in everyone, so it says how big a millimetre is. */
const IRIS = 11.7;
const IRISES = [
  [469, 471],
  [474, 476],
];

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
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
      },
    );
  })();
  finder.catch(() => (finder = undefined)); // so that the next try starts over
  return finder;
}

/** A photo with this many times the light, as if it had been exposed for longer. */
function lit(photo: HTMLCanvasElement, light: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [photo.width, photo.height];
  const paint = canvas.getContext("2d")!;
  paint.drawImage(photo, 0, 0);
  const picture = paint.getImageData(0, 0, canvas.width, canvas.height);
  const brighter = Uint8ClampedArray.from(LINEAR, (v) => 255 * bent(v * light));
  for (let i = 0; i < picture.data.length; i++) if (i % 4 !== 3) picture.data[i] = brighter[picture.data[i]];
  paint.putImageData(picture, 0, 0);
  return canvas;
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
/** How bright the brightest skin and teeth of a face are in a good photo, and how much we help along at most. */
const BRIGHT = 0.55;
const MOST_LIGHT = 16;

/**
 * Finds the face in a photo and, where the light was poor, lights it as a camera would have that had measured the face and not
 * the window behind it.
 */
export async function findFace(photo: HTMLCanvasElement): Promise<{ photo: HTMLCanvasElement; face: FoundFace } | null> {
  const landmarker = await getReady();
  const detect = (canvas: HTMLCanvasElement) => {
    const { faceLandmarks, facialTransformationMatrixes } = landmarker.detect(canvas);
    const [x, y] = [(canvas.width - photo.width) / 2, (canvas.height - photo.height) / 2];
    return faceLandmarks[0] ? describe(faceLandmarks[0], facialTransformationMatrixes[0].data, canvas, x, y) : null;
  };
  let face: FoundFace | null = null;
  for (const { light, zoom } of TRIES) {
    const canvas = light === 1 ? photo : lit(photo, light);
    face = detect(zoom === 1 ? canvas : framed(canvas, zoom));
    if (face) break;
  }
  if (!face) return null;
  const more = Math.min(MOST_LIGHT, BRIGHT / brightness(photo, face));
  if (more < 1.3) return { photo, face };
  const better = lit(photo, more);
  return { photo: better, face: detect(better) ?? face };
}

/** How much light the brightest parts of a face have, from 0 to 1. Only the face counts, and not what's behind it. */
function brightness(photo: HTMLCanvasElement, { points }: FoundFace): number {
  const { data, width, height } = photo.getContext("2d")!.getImageData(0, 0, photo.width, photo.height);
  const light = points.flatMap(([x, y]) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return [];
    const i = (Math.floor(y) * width + Math.floor(x)) * 4;
    return 0.2 * LINEAR[data[i]] + 0.7 * LINEAR[data[i + 1]] + 0.1 * LINEAR[data[i + 2]];
  });
  return Math.max(0.001, percentile(light, 0.95));
}

function describe(marks: NormalizedLandmark[], m: number[], { width, height }: HTMLCanvasElement, left: number, top: number): FoundFace {
  const points = marks.map((p) => [p.x * width - left, p.y * height - top, p.z * width] as [number, number, number]);
  const irises = IRISES.map(([a, b]) => Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]));
  return {
    points,
    lips: LIPS.map((i) => [points[i][0], points[i][1]]),
    turn: [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]],
    // The eye that's turned away looks narrower.
    scale: Math.max(...irises) / IRIS,
  };
}
