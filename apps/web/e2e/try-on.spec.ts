import { expect, test, type Page } from "@playwright/test";

/** Somebody we made up, in a dim room (scripts/people): not a real person's mouth. */
const PHOTO = "e2e/dim-room.jpg";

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
  await expect(page.getByRole("heading", { level: 1, name: "One question before we start" })).toBeVisible();
  await page.getByRole("button", { name: "No, all fine" }).click();
  await expect(teeth(page, "as it is today")).toBeVisible();
  // It told the teeth apart, in that light, and measured the gap that this person was made with.
  await expect(page.getByText("The gap of about 2 mm between them closes")).toBeVisible();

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

test("says what it needs when there's no face in the photo", async ({ page }) => {
  await page.goto("/app/try");
  const wall = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 800 });
    canvas.getContext("2d")!.fillRect(0, 0, 300, 800);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  await page.getByTestId("own-photo").setInputFiles({ name: "wall.jpg", mimeType: "image/jpeg", buffer: Buffer.from(wall, "base64") });
  await page.getByRole("button", { name: "No, all fine" }).click();
  await expect(page.getByRole("alert")).toContainText("We couldn't find a face");
  expect(sent).toEqual([]);
});
