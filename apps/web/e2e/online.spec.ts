import { expect, test, type Page } from "@playwright/test";

/** Whatever goes wrong in the background, or goes anywhere: the online version only ever loads its own files. */
let trouble: string[];
test.beforeEach(({ page, baseURL }) => {
  trouble = [];
  page.on("pageerror", (e) => trouble.push(e.message));
  page.on("console", (m) => m.type() === "error" && trouble.push(m.text()));
  page.on("request", (r) => {
    const ours = [`${baseURL}/`, "blob:", "data:"].some((start) => r.url().startsWith(start));
    if (!ours || r.method() !== "GET") trouble.push(`${r.method()} ${r.url()}`);
  });
});
test.afterEach(() => expect(trouble).toEqual([]));

/** Somebody's smile, all the way to the result. */
async function screen(page: Page, whose: string) {
  await page.goto("/app/scan");
  await expect(page.getByRole("button", { name: "Screen this smile" })).toBeDisabled();
  await page.getByRole("radio", { name: whose }).check({ force: true });
  await page.getByRole("button", { name: "Screen this smile" }).click();
  await expect(page).toHaveURL(/\/app\/scans\//);
}
/** A picture that arrived, and isn't only an empty frame. */
const drawn = async (page: Page, name: string) => {
  const picture = page.getByAltText(name);
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
};

test("a borrowed smile goes from the landing page to the dentist's stamp, without a server", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Try a screening" }).click();
  await expect(page.getByText("An example with made-up people and recorded answers")).toBeVisible();
  await expect(page.getByTestId("file-input")).toHaveCount(0); // nowhere to put a photo of your own

  await screen(page, "Coffee and a chip");
  const scanUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: "Nothing urgent spotted, three notes" })).toBeVisible();
  await drawn(page, "Your photo");
  await drawn(page, "Whitening preview");
  await page.getByRole("button", { name: "Draft my plan" }).click();
  await expect(page.getByText("Awaiting dentist review")).toBeVisible();
  await expect(page.getByRole("row", { name: /Total/ })).toContainText("₹15,300 – ₹24,300");

  // There's no AI to ask, only questions that our library answers.
  await expect(page.getByLabel("Your question")).toHaveCount(0);
  await page.getByRole("button", { name: "How long does whitening last?" }).click();
  await expect(page.getByText(/typically last 6 months to 3 years/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Teeth whitening › Timeline and results" })).toBeVisible();

  await page.getByRole("group", { name: "View as" }).getByRole("link", { name: "dentist" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Three plans to sign off" })).toBeVisible();
  await page.getByTestId(`queue-${scanUrl.split("/").pop()}`).click();
  await expect(page.getByRole("heading", { name: "Our draft" })).toBeVisible();
  await page.getByRole("button", { name: "More: Composite bonding" }).click();
  await page.getByLabel("And a line from you").fill("See you on Monday");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Two plans to sign off" })).toBeVisible();
  await page.getByRole("link", { name: "AI metrics" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The first draft needed a change" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No AI online" })).toBeVisible();

  await page.goto(scanUrl);
  await expect(page.getByText("Approved by your dentist, with changes")).toBeVisible();
  await expect(page.getByText("See you on Monday")).toBeVisible();
  await expect(page.locator(".plan-steps > li").last()).toContainText("Composite bonding × 2");

  // A link works here, and says so when it can't work elsewhere.
  await page.getByRole("checkbox", { name: /I consent/ }).check();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.locator("code", { hasText: "/share/" }).innerText();
  await page.goto(link);
  await drawn(page, "Their photo");
  const elsewhere = await (await browser.newContext()).newPage();
  await elsewhere.goto(link);
  await expect(elsewhere.getByText("a link only opens in the browser that made it")).toBeVisible();
});

test("a smile that needs a dentist first gets nothing but the way there", async ({ page }) => {
  await screen(page, "Dentist first");
  await expect(page.getByRole("heading", { level: 1, name: "See a dentist first" })).toBeVisible();
  await page.getByRole("button", { name: "Ask for an examination" }).click();
  await expect(page.locator(".plan-steps > li")).toHaveText([/examination/]);
  await expect(page.locator("main")).not.toContainText(/₹|out of 100|whiter|brighter|aligners|veneers|bonding/i);
  await expect(page.getByRole("button", { name: "When can't it wait?" })).toBeVisible();
});

test("you can leave while it's working, and nothing is kept", async ({ page }) => {
  await page.goto("/app/scan");
  await page.getByRole("radio", { name: "A gap and a crowd" }).check({ force: true });
  await page.getByRole("button", { name: "Screen this smile" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("button", { name: "Screen this smile" })).toBeEnabled();
  await page.getByRole("link", { name: "My scans" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "No scans yet" })).toBeVisible();
});
