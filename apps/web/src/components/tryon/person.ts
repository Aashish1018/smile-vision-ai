import { photoOf } from "@/example";
import borrowed from "@/example/points.json";
import { upright } from "@/lib/photo";
import type { Tooth } from "@/teeth/find";
import { areaOf, boxOf, shapeOf, type Point } from "@/teeth/outline";
import type { Change } from "@/tryon/change";
import { LINEAR, percentile, type Picture } from "@/tryon/colour";
import { lit } from "@/tryon/light";
import { simulate } from "@/tryon/simulate";

/** Somebody in front of the mirror: their photo, and what every look makes of their mouth. */
export interface Person {
  photo: HTMLCanvasElement;
  /** Where the mouth is in the photo. */
  mouth: { x: number; y: number; w: number; h: number };
  /** The mouth in every look, see-through where nothing ever changes, by how far along it is: 0 is today and 3 is all of it. */
  frames: { at: number; image: HTMLCanvasElement }[];
  /** What there is to see when their teeth go into line. Null where we can't tell where they'd go. */
  change: Change | null;
  /** What was found, to draw over the photo: the outline of every tooth. */
  lines: Point[][];
}

/** Why there's nothing to show. */
export type Trouble = "offline" | "broken" | "no-teeth" | "failed";

/** The lighter parts of teeth have this much light in a good photo, from 0 to 1. A dark photo gets up to this many times more. */
const BRIGHT = 0.5;
const MOST_LIGHT = 12;

const breathe = () => new Promise((done) => setTimeout(done));
const pictureOf = (canvas: HTMLCanvasElement): Picture => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);

/** A photo that's being opened. It ends in null if it can't be. */
export type Opening = Promise<HTMLCanvasElement | null>;
export const open = (photo: Blob): Opening => upright(photo).catch(() => null);

/** A phone can run out of memory half way. That shouldn't leave anybody waiting. */
const orTrouble = (work: Promise<Person | Trouble>) =>
  work.catch((error: unknown): Trouble => {
    console.error(error);
    return "failed";
  });

/** Everything happens right here, on the person's own device: the photo goes nowhere. */
export const meet = (photo: Opening) => orTrouble(find(photo));
/** One of the people we made up. We know where their teeth are, so nothing has to be looked for. */
export const borrow = (name: string) => orTrouble(fetchOne(name as keyof typeof borrowed));

async function find(photo: Opening): Promise<Person | Trouble> {
  const canvas = await photo;
  if (!canvas) return "broken";
  const finder = await import("@/teeth").then(async (f) => (await f.getReady(), f)).catch(() => null);
  if (!finder) return "offline";
  await breathe();
  return dress(canvas, await finder.findTeeth(canvas));
}

async function fetchOne(name: keyof typeof borrowed): Promise<Person | Trouble> {
  const photo = await fetch(photoOf(name)!).then(async (res) => upright(await res.blob())).catch(() => null);
  const teeth = borrowed[name].map((line): Tooth => {
    const outline = line.flatMap((x, i): Point[] => (i % 2 ? [] : [[x, line[i + 1]]]));
    return { outline, box: boxOf(outline), area: areaOf(outline), shape: shapeOf(outline), sure: 1, colour: [70, 2, 12] };
  });
  return photo ? dress(photo, teeth) : "offline";
}

/** A dark photo as if the camera had measured the teeth, and not the window behind them. */
function exposed(photo: HTMLCanvasElement, teeth: Tooth[]): HTMLCanvasElement {
  const { data, width } = pictureOf(photo);
  const light = teeth.flatMap(({ box, shape }) =>
    Array.from({ length: 25 }, (_, i) => {
      const [x, y] = [shape.middle[0] + ((i % 5) / 8 - 0.25) * (box.right - box.left), shape.middle[1] + (Math.floor(i / 5) / 8 - 0.25) * (box.bottom - box.top)];
      const at = (Math.round(y) * width + Math.round(x)) * 4;
      return 0.2 * LINEAR[data[at]] + 0.7 * LINEAR[data[at + 1]] + 0.1 * LINEAR[data[at + 2]];
    }),
  );
  const more = Math.min(MOST_LIGHT, BRIGHT / Math.max(0.001, percentile(light, 0.9)));
  return more < 1.3 ? photo : lit(photo, more);
}

async function dress(found: HTMLCanvasElement, teeth: Tooth[]): Promise<Person | Trouble> {
  if (!teeth.length) return "no-teeth";
  const photo = exposed(found, teeth);
  const looks = await simulate(pictureOf(photo), teeth, breathe);
  if (!looks) return "no-teeth";
  const { cut, at, inside } = looks.mouth;
  return {
    photo,
    mouth: { x: at.x, y: at.y, w: cut.width * at.zoom, h: cut.height * at.zoom },
    frames: looks.frames.map(({ at, picture }) => ({ at, image: seeThrough(picture, inside) })),
    change: looks.change,
    lines: teeth.map(({ outline }) => [...outline, outline[0]]),
  };
}

/** The picture as a canvas on which only what can change is there. Towards its edges it's the photo itself, so it may end quickly. */
function seeThrough({ width, height, data }: Picture, inside: Float32Array): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const paint = canvas.getContext("2d")!;
  const image = paint.createImageData(width, height);
  image.data.set(data);
  inside.forEach((v, i) => (image.data[i * 4 + 3] = Math.round(Math.min(1, 4 * v) * 255)));
  paint.putImageData(image, 0, 0);
  return canvas;
}
