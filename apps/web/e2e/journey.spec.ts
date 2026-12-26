import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

/** Nobody's mouth: made on a computer (scripts/people). */
const SMILE = fileURLToPath(new URL("./fixtures/people/coffee.webp", import.meta.url));
const CLINIC = "Andheri demo clinic";

test("landing page → screening → AI plan → dentist approval, with no account anywhere", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Try it yourself" }).click();
  await expect(page).toHaveURL(/\/app\/scan$/);

  await page.getByTestId("file-input").setInputFiles(SMILE);
  // The page finds every tooth in the photo by itself, before anything is sent.
  await expect(page.getByText(/^1\d teeth found and measured$/)).toBeVisible({ timeout: 30_000 });
  const found = await page.locator(".outlines polygon").count();
  expect(found).toBeGreaterThanOrEqual(10);
  await page.getByRole("radio", { name: CLINIC }).check({ force: true });
  await page.getByRole("button", { name: "Screen my photo" }).click();

  await expect(page).toHaveURL(/\/app\/scans\//);
  await expect(page.getByText("What the screening noticed")).toBeVisible();
  await expect(page.getByRole("heading", { name: `${found} teeth in sight` })).toBeVisible();
  await expect(page.locator(".outlines polygon")).toHaveCount(found);
  // A note opens on the jaw, and closes again.
  const note = page.getByRole("button", { name: /Discoloration/ });
  await note.click();
  await expect(note).toHaveAttribute("aria-pressed", "true");
  await note.click();
  await expect(note).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(/not a diagnosis/).first()).toBeVisible();

  // Ticking a treatment lifts the score, at this clinic's price.
  await expect(page.getByRole("heading", { name: "8 out of 10" })).toBeVisible();
  await page.getByRole("checkbox", { name: /home whitening/ }).check();
  await expect(page.locator("#whatif").getByRole("status")).toContainText(/^8to9.5out of 10₹.* at /);

  await page.getByRole("button", { name: "Draft my plan" }).click();
  await expect(page.getByText("Awaiting dentist review")).toBeVisible();
  await expect(page.getByText("In-office whitening").first()).toBeVisible();
  // The validator inserted an exam first and kept whitening before bonding.
  const steps = page.locator(".plan-steps > li");
  await expect(steps.first()).toContainText("examination");
  // Costs come from this clinic's own sheet, in its own currency.
  await expect(page.getByText(`Indicative cost at ${CLINIC}`)).toBeVisible();
  await expect(page.getByRole("row", { name: /Total/ })).toContainText("₹");

  // On paper nobody can unfold anything, so the sources are there already.
  const source = page.locator("details", { hasText: "Where this comes from" }).locator("dt").first();
  const shown = () => source.evaluate((el) => el.checkVisibility({ contentVisibilityAuto: true }));
  expect(await shown()).toBe(false);
  await page.emulateMedia({ media: "print" });
  expect(await shown()).toBe(true);
  await page.emulateMedia({ media: null });

  await page.getByRole("button", { name: "How long does whitening last?" }).click();
  await expect(page.getByText(/six months to three years/)).toBeVisible();

  // Everything that could help with these notes, at this clinic's prices. The jaw acts out the one you press.
  const scanUrl = page.url();
  await page.getByRole("link", { name: "See every option" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Two notes, four ways to help" })).toBeVisible();
  const whitening = page.getByRole("button", { name: /In-office whitening/ });
  await expect(whitening).toContainText("In your draft plan");
  await expect(whitening).toContainText("₹");
  await whitening.click();
  await expect(page.locator(".fix-steps").getByText("45 to 90 minutes in the chair")).toBeVisible();
  await page.getByRole("button", { name: "Brush with me, 2:00" }).click();
  await expect(page.getByRole("timer")).toContainText("1:5");
  await page.getByRole("button", { name: "Stop" }).click();

  const scanId = scanUrl.split("/").pop()!;

  // Someone else's browser is a different visitor, so the scan isn't theirs to open.
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(new URL("/app", scanUrl).href);
  await expect(stranger.getByText("No scans yet")).toBeVisible();
  await stranger.goto(scanUrl);
  await expect(stranger.getByText("you don't have access to it")).toBeVisible();
  await expect(stranger.getByText("What the screening noticed")).toHaveCount(0);

  await page.getByRole("group", { name: "View as" }).getByRole("link", { name: "dentist" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /plans? to sign off/ })).toBeVisible();
  // With more than one plan waiting, there's a row of photos to choose from.
  const print = page.getByTestId(`queue-${scanId}`);
  if (await print.count()) await print.click();
  // The dentist changes the draft before stamping it.
  const total = page.locator(".case-bar strong");
  const before = await total.innerText();
  await page.getByRole("button", { name: "More: Composite bonding" }).click();
  await expect(total).not.toHaveText(before);
  await expect(page.getByText("4 steps, changed by you")).toBeVisible();
  await page.getByLabel("And a line from you").fill("Let's start with a cleaning next week.");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator(".stamp")).toContainText("Approved");
  await expect(page.getByText("Plan approved and shared with the patient")).toBeVisible();
  await expect(print).toHaveCount(0);
  await expect(page.locator(".stamp")).toHaveCount(0);
  await page.getByRole("link", { name: "AI metrics" }).click();
  await expect(page.getByRole("heading", { name: /drafts?/, level: 1 })).toBeVisible();
  await expect(page.getByText("vision.findings").first()).toBeVisible();
  await expect(page.getByText("Red flags go to a dentist")).toBeVisible();

  await page.goto(scanUrl);
  await expect(page.getByText("Approved by your dentist, with changes")).toBeVisible();
  await expect(page.locator(".plan-steps > li").last()).toContainText("Composite bonding × 2");
  await expect(page.getByText("Let's start with a cleaning next week.")).toBeVisible();

  // A link shows the stranger the photos and the score, but none of the notes. Until it's switched off.
  await page.getByRole("checkbox", { name: /I consent/ }).check();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.locator("code", { hasText: "/share/" }).innerText();
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { level: 1, name: "Someone sent you a smile" })).toBeVisible();
  await expect(stranger.getByAltText("Their photo")).toBeVisible();
  await expect(stranger.getByRole("heading", { name: /out of 10/ })).toBeVisible();
  await expect(stranger.getByText(/Discoloration/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await expect(page.getByRole("button", { name: "Create link" })).toBeVisible();
  await stranger.reload();
  await expect(stranger.getByRole("heading", { level: 1, name: "This link is switched off" })).toBeVisible();

  await stranger.goto(new URL("/no/such/page", scanUrl).href);
  await stranger.getByRole("button", { name: "Put the tooth back" }).click();
  await expect(stranger.getByRole("heading", { level: 1, name: "The tooth is back, the page isn't" })).toBeVisible();
  await stranger.getByRole("link", { name: "Take me home" }).click();
  await expect(stranger).toHaveURL(new URL("/", scanUrl).href);
});
