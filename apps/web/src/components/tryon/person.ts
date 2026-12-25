import { photoOf } from "@/example";
import borrowed from "@/example/points.json";
import { upright } from "@/lib/photo";
import type { Picture } from "@/tryon/colour";
import { findMouth, type Face, type Mouth } from "@/tryon/mouth";
import { simulate } from "@/tryon/simulate";
import type { Change } from "@/tryon/straight";
import { lineOf, type Found } from "@/tryon/teeth";

/** Somebody in front of the mirror: their photo, and what every look makes of their mouth. */
export interface Person {
  photo: HTMLCanvasElement;
  /** Where the mouth is in the photo. */
  mouth: { x: number; y: number; w: number; h: number };
  /** The mouth in every look, see-through outside the lips, by how far along it is: 0 is today and 3 is all of it. */
  frames: { at: number; image: HTMLCanvasElement }[];
  /** What there is to see when their teeth go into line. Null where we couldn't tell the teeth apart. */
  change: Change | null;
  /** What was found, to draw over the photo: the lips, and the lines between the teeth. */
  lines: [x: number, y: number][][];
}

/** Why there's nothing to show. */
export type Trouble = "offline" | "broken" | "no-face" | "turned" | "no-teeth" | "failed";

/** Looking at a photo from further to the side than this, the teeth on the far side are out of sight. */
const STRAIGHT_ON = Math.cos((32 * Math.PI) / 180);
/** At least this many millimetres of open mouth, and this share of it teeth. */
const OPEN = 3;
const TEETH = 0.12;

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
/** One of the people we made up. We know where their lips are, so nothing has to be looked for. */
export const borrow = (name: keyof typeof borrowed) => orTrouble(fetchOne(name));

async function find(photo: Opening): Promise<Person | Trouble> {
  const canvas = await photo;
  if (!canvas) return "broken";
  const findFace = await import("@/tryon/finder").then(async (finder) => (await finder.getReady(), finder.findFace)).catch(() => null);
  if (!findFace) return "offline";
  await breathe();
  const found = await findFace(canvas);
  if (!found) return "no-face";
  if (found.face.turn[8] < STRAIGHT_ON) return "turned";
  await breathe();
  return dress(found.photo, found.face);
}

async function fetchOne(name: keyof typeof borrowed): Promise<Person | Trouble> {
  const photo = await fetch(photoOf(name)!).then(async (res) => upright(await res.blob())).catch(() => null);
  return photo ? dress(photo, borrowed[name] as unknown as Face) : "offline";
}

async function dress(photo: HTMLCanvasElement, face: Face): Promise<Person | Trouble> {
  const mouth = findMouth(pictureOf(photo), face);
  const sum = (v: Float32Array) => v.reduce((a, b) => a + b, 0);
  const inside = sum(mouth.inside);
  const tall = inside / mouth.cut.width / mouth.face.scale;
  if (tall < OPEN || sum(mouth.tooth) / inside < TEETH) return "no-teeth";
  const { frames, found, change } = await simulate(mouth, breathe);
  const { x, y, zoom } = mouth.at;
  return {
    photo,
    mouth: { x, y, w: mouth.cut.width * zoom, h: mouth.cut.height * zoom },
    frames: frames.map(({ at, picture }) => ({ at, image: seeThrough(picture, mouth.inside) })),
    change,
    lines: found ? [[...face.lips, face.lips[0]], ...between(mouth, found)] : [[...face.lips, face.lips[0]]],
  };
}

/** The picture as a canvas on which only what's inside the lips can be seen. */
function seeThrough({ width, height, data }: Picture, inside: Float32Array): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const paint = canvas.getContext("2d")!;
  const image = paint.createImageData(width, height);
  image.data.set(data);
  inside.forEach((v, i) => (image.data[i * 4 + 3] = Math.round(v * 255)));
  paint.putImageData(image, 0, 0);
  return canvas;
}

/** The lines between the upper teeth, on the photo. */
function between({ at }: Mouth, { row, teeth }: Found): Person["lines"] {
  return teeth.slice(1).map((tooth, i) =>
    [0.5, 2, 3.5, 5, 6.5].map((up) => {
      const l = Math.round(lineOf(up));
      const [x, y] = row.toPhoto((teeth[i].right[l] + tooth.left[l]) / 2, up);
      return [at.x + x * at.zoom, at.y + y * at.zoom];
    }),
  );
}
