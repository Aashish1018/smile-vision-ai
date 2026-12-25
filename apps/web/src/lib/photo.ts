/** Longest side of the photo we send, in pixels. More than the API keeps, and still quick to send from a phone. */
const LONGEST = 2048;

/** A photo as a picture to draw with: upright, and no bigger than it needs to be. */
export async function upright(photo: Blob): Promise<HTMLCanvasElement> {
  const image = await createImageBitmap(photo);
  const scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const paint = canvas.getContext("2d")!;
  paint.fillStyle = "#fff"; // behind a see-through PNG
  paint.fillRect(0, 0, canvas.width, canvas.height);
  paint.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
}

/**
 * Draws a photo again on the person's own device, without the place, the time and the phone that a camera writes into it. Those
 * never leave the device this way, and neither does its name.
 */
export async function redraw(photo: Blob): Promise<File> {
  const canvas = await upright(photo);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
  if (!blob) throw new Error("This photo couldn't be drawn");
  return new File([blob], "smile.jpg", { type: "image/jpeg" });
}
