import { expect, test, type Page } from "@playwright/test";

const MENU = [
  ["Smile scan", "Your mouth, as a map."],
  ["Treatments", "Spotted in a photo. Fixed in a chair."],
  ["Look inside", "Small stuff, sorted before the chair."],
  ["Uses", "Nothing starts without a dentist."],
] as const;
const FOOTER_ONLY = [
  ["Why SmileOS", "Five things to ask any dental app."],
  ["Safety", "Some things can't wait."],
] as const;

const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

// Still pictures and no smooth scrolling: these tests are about where things lead, on any machine.
test.use({ contextOptions: { reducedMotion: "reduce" } });

test("menu and footer reach every section, and nothing is fetched from other sites", async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  page.on("request", (r) => {
    if (r.url().startsWith("http") && !r.url().startsWith(baseURL!)) elsewhere.push(r.url());
  });
  await page.goto("/?3d=off");
  await expect(heading(page, "See your next smile.")).toBeInViewport();
  const menu = page.getByRole("navigation", { name: "Sections" });
  await expect(menu.getByRole("link")).toHaveCount(MENU.length);
  for (const [label, title] of MENU) {
    await menu.getByRole("link", { name: label }).click();
    await expect(heading(page, title)).toBeInViewport();
    await expect(menu.getByRole("link", { name: label })).toHaveAttribute("aria-current", "true");
  }
  for (const [label, title] of FOOTER_ONLY) {
    await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: label }).click();
    await expect(heading(page, title)).toBeInViewport();
  }
  await page.goBack();
  await expect(heading(page, "Five things to ask any dental app.")).toBeInViewport();
  expect(elsewhere).toEqual([]);
});

test("the 3D scene starts, with nothing blocked or broken on the way", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/?3d=on"); // slow on a machine without a graphics card, but it works
  await expect(page.locator(".landing[data-ready]")).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test("every link on the page leads somewhere", async ({ page }) => {
  await page.goto("/?3d=off");
  const hrefs = await page.locator(".landing a").evaluateAll((links) => links.map((a) => a.getAttribute("href")!));
  const paths = new Set(hrefs.filter((h) => h.startsWith("/")));
  for (const id of hrefs.filter((h) => h.startsWith("#"))) await expect(page.locator(id)).toHaveCount(1);
  expect(paths.size).toBeGreaterThan(4);
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByText("This page doesn't exist.")).toHaveCount(0);
  }
});

test("a footer link reached with the keyboard is on screen", async ({ page }) => {
  await page.goto("/?3d=off");
  await expect(heading(page, "See your next smile.")).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  const last = page.locator("footer").getByRole("link", { name: "Back to top" });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
});

test("a clinic can put in its own numbers, and a dentist can stamp a plan", async ({ page }) => {
  await page.goto("/?3d=off");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Uses" }).click();
  const views = page.getByRole("group", { name: "Who's looking?" });
  await views.getByRole("button", { name: "Clinic" }).click();
  // 60 people a month, 25% book now, 35% might: 6 more a month at ₹9,000 each.
  await expect(page.getByText(/more a year, from 6 extra patients a month/)).toContainText("₹6,48,000");
  await page.getByLabel("People who ask each month").fill("120");
  await expect(page.getByText(/more a year, from 12 extra patients a month/)).toContainText("₹12,96,000");

  await views.getByRole("button", { name: "Patient" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("button", { name: "Approved. Undo" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  test("the menu opens, leads to a section and gets out of the way", async ({ page }) => {
    await page.goto("/?3d=off");
    await page.getByRole("button", { name: "Menu" }).click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    await menu.getByRole("link", { name: "Look inside" }).click();
    await expect(menu).toBeHidden();
    await expect(heading(page, "Small stuff, sorted before the chair.")).toBeInViewport();
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sideways).toBeLessThanOrEqual(0);
  });
});
