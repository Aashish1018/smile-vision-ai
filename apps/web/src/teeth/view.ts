import { bent, LINEAR, percentile } from "@/tryon/colour";
import { HIGH, WIDE } from "./finder";
import type { Box } from "./outline";

/** The part of a photo that the network looks at: where it starts, and how many of the photo's pixels make one of its own. */
export interface View {
  left: number;
  top: number;
  zoom: number;
}

/** How much room there is around the teeth in a good view, and how much wider a view may be before a closer one pays. */
const ROOM = 1.3;
const FAR = 1.5;

/** A view that shows this box, in the shape the network wants, with some room around it. */
export function viewOf({ left, top, right, bottom }: Box, room = ROOM): View {
  const zoom = Math.max((right - left) / WIDE, (bottom - top) / HIGH) * room;
  return { left: (left + right - WIDE * zoom) / 2, top: (top + bottom - HIGH * zoom) / 2, zoom };
}

type Size = Pick<HTMLCanvasElement, "width" | "height">;

/** An outline that gets this close to the edge of a view, as a share of its width, probably goes on beyond it. */
const RIM = 0.02;

/** How far teeth may reach in a view before it cuts them off. As far as they like where the photo itself ends. */
function limits({ left, top, zoom }: View, photo: Size): Box {
  const [rim, right, bottom] = [RIM * WIDE * zoom, left + WIDE * zoom, top + HIGH * zoom];
  return {
    left: left > rim ? left + rim : -Infinity,
    top: top > rim ? top + rim : -Infinity,
    right: right < photo.width - rim ? right - rim : Infinity,
    bottom: bottom < photo.height - rim ? bottom - rim : Infinity,
  };
}

/** Does one tooth, or a whole mouth, go on beyond the edge of a view? */
export function cutsOff({ left, top, right, bottom }: Box, view: View, photo: Size): boolean {
  const most = limits(view, photo);
  return left < most.left || top < most.top || right > most.right || bottom > most.bottom;
}

/** Where to look after these teeth were found in a view, or nothing if that one is good enough. */
export function nextView(teeth: Box, view: View, photo: Size): View | null {
  const most = limits(view, photo);
  // Nobody knows how far they go on where they're cut off, so there it shows as much again.
  const [across, down] = [WIDE * view.zoom, HIGH * view.zoom];
  const next = viewOf({
    left: teeth.left < most.left ? Math.max(0, teeth.left - across) : teeth.left,
    top: teeth.top < most.top ? Math.max(0, teeth.top - down) : teeth.top,
    right: teeth.right > most.right ? Math.min(photo.width, teeth.right + across) : teeth.right,
    bottom: teeth.bottom > most.bottom ? Math.min(photo.height, teeth.bottom + down) : teeth.bottom,
  });
  return cutsOff(teeth, view, photo) || view.zoom > FAR * next.zoom ? next : null;
}

/** In a good photo the lightest parts of a mouth have this much light, from 0 to 1. A dark one gets up to this many times more. */
const BRIGHT = 0.7;
const MOST_LIGHT = 12;

/** How much more light a view needs, going by its lightest parts. Room around the photo doesn't count. */
export function dimness({ data }: ImageData): number {
  const light: number[] = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]) light.push(0.2 * LINEAR[data[i]] + 0.7 * LINEAR[data[i + 1]] + 0.1 * LINEAR[data[i + 2]]);
  return Math.min(MOST_LIGHT, Math.max(1, BRIGHT / Math.max(0.001, percentile(light, 0.97))));
}

/** Gives a view more light, and fills the room around the photo with the network's idea of nothing in particular. */
export function light({ data }: ImageData, more: number) {
  const brighter = Uint8ClampedArray.from(LINEAR, (v) => 255 * bent(v * more));
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]) for (let c = 0; c < 3; c++) data[i + c] = brighter[data[i + c]];
    else [data[i], data[i + 1], data[i + 2], data[i + 3]] = [124, 116, 104, 255];
  }
}

/** What the network gets to see of a photo. */
export function draw(photo: HTMLCanvasElement, { left, top, zoom }: View, width: number): ImageData {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, (width * HIGH) / WIDE];
  const paint = canvas.getContext("2d", { willReadFrequently: true })!;
  paint.imageSmoothingQuality = "high";
  const scale = width / WIDE / zoom;
  paint.drawImage(photo, -left * scale, -top * scale, photo.width * scale, photo.height * scale);
  return paint.getImageData(0, 0, canvas.width, canvas.height);
}
