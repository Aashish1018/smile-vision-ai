import { expect, test } from "@playwright/test";

/** Whatever goes wrong in the background, or goes anywhere: the online version only ever loads its own files. */
let trouble: string[];
test.beforeEach(({ page, baseURL }) => {
  trouble = [];
  page.on("pageerror", (e) => trouble.push(e.message));
  // What finds the teeth reports good news as an error, too: "INFO: Created TensorFlow Lite ..."
  page.on("console", (m) => m.type() === "error" && !m.text().startsWith("INFO") && trouble.push(m.text()));
  page.on("request", (r) => {
    const ours = [`${baseURL}/`, "blob:", "data:"].some((start) => r.url().startsWith(start));
    if (!ours || r.method() !== "GET") trouble.push(`${r.method()} ${r.url()}`);
  });
});
test.afterEach(() => expect(trouble).toEqual([]));

test("a photo from the scan page goes on to the try-on, without a server and without leaving the device", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Try it yourself" }).click();
  await expect(page.getByText("No server is connected here yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try treatments on it" })).toBeDisabled();
  await page.getByTestId("file-input").setInputFiles("e2e/fixtures/people/crowded.webp");
  await page.getByRole("link", { name: "Try treatments on it" }).click();
  await expect(page.getByRole("img", { name: "Your photo, as it is today" })).toBeVisible();
  await expect(page.getByText("The upper right canine (13) comes down about")).toBeVisible();
});

test("the rest says what it needs a server for, and the prices and the brushing work", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1, name: "No scans yet" })).toBeVisible();
  await page.goto("/app/solutions");
  await expect(page.getByRole("button", { name: /In-office whitening/ })).toContainText("₹");
  await page.getByRole("button", { name: "Brush with me, 2:00" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
});

test("on paper, every heading is there, not only those that you scrolled to", async ({ page }) => {
  await page.goto("/app/solutions");
  await expect(page.getByRole("button", { name: /Implant with crown/ })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  const letters = page.locator("main .gummy-rise");
  expect(await letters.count()).toBeGreaterThan(50);
  await expect.poll(() => letters.evaluateAll((all) => all.filter((l) => getComputedStyle(l).opacity !== "1").length)).toBe(0);
});
