import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/** People we made up (scripts/people), not real ones: one in a dim room, and one with crooked teeth from close up. */
const PHOTO = "e2e/dim-room.jpg";
const CROOKED = "e2e/fixtures/people/crowded.webp";

/** Everything that this page sends, or asks another site for. Only the id that the app gives each browser may go out. */
let sent: string[];
test.beforeEach(({ page, baseURL }) => {
  sent = [];
  page.on("request", (r) => {
    const { origin, protocol, pathname, search } = new URL(r.url());
    const ours = ["blob:", "data:"].includes(protocol) || origin === new URL(baseURL!).origin;
    if (!ours || search.length > 100 || (r.method() !== "GET" && !pathname.startsWith("/api/auth/"))) sent.push(`${r.method()} ${r.url()}`);
  });
});

const teeth = (page: Page, how: string) => page.getByRole("img", { name: `Your photo, ${how}` });

test("your own smile, cleaned, straight and whiter, from a photo that stays with you", async ({ page }) => {
  await page.goto("/app/try");
  await page.getByTestId("own-photo").setInputFiles(PHOTO);
  await expect(teeth(page, "as it is today")).toBeVisible();
  // It told the teeth apart, in that light, and measured the gap that this person was made with.
  await expect(page.getByText(/The gap of about 2(\.5)? mm between the two upper front teeth \(11 and 21\) closes/)).toBeVisible();

  // Scrolling to a look shows it, and the slider goes along. The other way round, too.
  await page.getByRole("heading", { name: "Into line" }).evaluate((el) => el.closest("section")!.scrollIntoView({ block: "center" }));
  await expect(teeth(page, "with your teeth cleaned and straight")).toBeVisible();
  const slider = page.getByRole("slider", { name: "From today to ideal" });
  await expect(slider).toHaveValue("2");
  await slider.press("ArrowRight");
  await expect(teeth(page, "with your teeth cleaned, straight and whiter")).toBeVisible();
  await expect(page.getByRole("heading", { name: "A shade whiter" })).toBeInViewport();

  // Held down, it shows today.
  await teeth(page, "with your teeth cleaned, straight and whiter").hover();
  await page.mouse.down();
  await expect(teeth(page, "as it is today")).toBeVisible();
  await page.mouse.up();
  await expect(teeth(page, "with your teeth cleaned, straight and whiter")).toBeVisible();

  await expect(page.getByText(/₹[\d,]+ to ₹[\d,]+ for all three/)).toBeVisible();
  expect(sent).toEqual([]);
});

test("a picture of only a mouth is enough, from the nose to the chin", async ({ page }) => {
  await page.goto("/app/try");
  const whole = readFileSync(CROOKED).toString("base64");
  const mouth = await page.evaluate(async (photo) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(photo), (c) => c.charCodeAt(0))])); // a page of ours may not fetch data:
    const canvas = Object.assign(document.createElement("canvas"), { width: 580, height: 528 });
    canvas.getContext("2d")!.drawImage(image, 145, 60, 960, 874, 0, 0, 580, 528);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
  }, whole);
  await page.getByTestId("own-photo").setInputFiles({ name: "mouth.jpg", mimeType: "image/jpeg", buffer: Buffer.from(mouth, "base64") });
  await expect(teeth(page, "as it is today")).toBeVisible();
  for (const canine of ["upper right canine (13)", "upper left canine (23)"]) await expect(page.getByText(`The ${canine} comes down about`)).toBeVisible();
  expect(sent).toEqual([]);
});

test("a borrowed smile goes into line at once", async ({ page }) => {
  await page.goto("/app/try");
  await page.getByRole("button", { name: "Crooked front teeth" }).click();
  await expect(teeth(page, "as it is today")).toBeVisible();
  await expect(page.getByText("The upper right front tooth (11) goes up about 1.5 mm")).toBeVisible();
  expect(sent).toEqual([]);
});

test("says what it needs when there are no teeth in the photo", async ({ page }) => {
  await page.goto("/app/try");
  const wall = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 800 });
    canvas.getContext("2d")!.fillRect(0, 0, 300, 800);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  await page.getByTestId("own-photo").setInputFiles({ name: "wall.jpg", mimeType: "image/jpeg", buffer: Buffer.from(wall, "base64") });
  await expect(page.getByRole("alert")).toContainText("We can't see your teeth");
  expect(sent).toEqual([]);
});
