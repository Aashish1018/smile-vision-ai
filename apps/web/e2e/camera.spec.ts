import { expect, test } from "@playwright/test";

// A made-up camera that the browser lets the page use without asking.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test("takes a photo with the camera, and offers another go", async ({ page }) => {
  await page.goto("/app/scan");
  await page.getByRole("button", { name: "Use the camera" }).click();
  await page.getByRole("button", { name: "Take the photo" }).click();
  await expect(page.getByRole("img", { name: "The photo you chose" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Screen my photo" })).toBeEnabled();

  await page.getByRole("button", { name: "Choose another" }).click();
  await expect(page.getByRole("button", { name: "Use the camera" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Screen my photo" })).toBeDisabled();
});

test("says what to do when the camera is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  await page.goto("/app/scan");
  await page.getByRole("button", { name: "Use the camera" }).click();
  await expect(page.getByText("Your browser is blocking the camera.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeVisible();
});

/** Writes a place into a JPEG, and "turn me a quarter to the right", the way phones do. */
function asFromAPhone(jpeg: Buffer, place: string): Buffer {
  const text = Buffer.from(`${place}\0`);
  const tag = (id: number, type: number, count: number, value: number) => {
    const entry = Buffer.alloc(12);
    entry.writeUInt16LE(id, 0);
    entry.writeUInt16LE(type, 2);
    entry.writeUInt32LE(count, 4);
    entry.writeUInt32LE(value, 8);
    return entry;
  };
  const head = Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 2, 0]); // little-endian TIFF with two tags
  const tags = [tag(0x010e, 2, text.length, 38), tag(0x0112, 3, 1, 6)]; // a description at byte 38, then the orientation
  const body = Buffer.concat([Buffer.from("Exif\0\0"), head, ...tags, Buffer.alloc(4), text]);
  const size = Buffer.alloc(2);
  size.writeUInt16BE(body.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), size, body, jpeg.subarray(2)]);
}

test("turns a phone's photo upright and takes the place out before it's sent", async ({ page }) => {
  let sent: Buffer | null = null;
  await page.route("**/api/scans", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent = route.request().postDataBuffer();
    return route.fulfill({ status: 503, json: { error: { code: "llm_unavailable", message: "The AI service is busy." } } });
  });
  await page.goto("/app/scan");
  const drawn = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 3000, height: 2000 });
    canvas.getContext("2d")!.fillRect(0, 0, 1500, 2000);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const photo = asFromAPhone(Buffer.from(drawn, "base64"), "19.0760N 72.8777E");
  expect(photo.includes("72.8777E")).toBe(true);
  await page.getByTestId("file-input").setInputFiles({ name: "IMG_mine.jpg", mimeType: "image/jpeg", buffer: photo });

  const shown = page.getByRole("img", { name: "The photo you chose" });
  await expect(shown).toBeVisible();
  expect(await shown.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1365, 2048]);

  await page.getByRole("button", { name: "Screen my photo" }).click();
  await expect(page.getByRole("alert")).toContainText("The AI service is busy.");
  expect(sent!.includes("JFIF")).toBe(true);
  for (const secret of ["Exif", "72.8777E", "IMG_mine"]) expect(sent!.includes(secret), secret).toBe(false);
});
