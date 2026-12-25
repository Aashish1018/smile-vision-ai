import { bent, LINEAR } from "./colour";

/** A photo with this many times the light, as if it had been exposed for longer. */
export function lit(photo: HTMLCanvasElement, light: number): HTMLCanvasElement {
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
