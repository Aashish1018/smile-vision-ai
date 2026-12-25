import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const FIXTURE = fileURLToPath(new URL("./fixtures/smile.jpg", import.meta.url));
const CLINIC = "Andheri demo clinic";

test("landing page → screening → AI plan → dentist approval, with no account anywhere", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Try a screening" }).click();
  await expect(page).toHaveURL(/\/app\/scan$/);

  await page.getByTestId("file-input").setInputFiles(FIXTURE);
  await page.getByRole("radio", { name: CLINIC }).check({ force: true });
  await page.getByRole("button", { name: "Screen my photo" }).click();

  await expect(page).toHaveURL(/\/app\/scans\//);
  await expect(page.getByText("What the screening noticed")).toBeVisible();
  // A note opens on the jaw, and closes again.
  const note = page.getByRole("button", { name: /Discoloration/ });
  await note.click();
  await expect(note).toHaveAttribute("aria-pressed", "true");
  await note.click();
  await expect(note).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(/not a diagnosis/).first()).toBeVisible();

  await page.getByRole("button", { name: "Draft my plan" }).click();
  await expect(page.getByText("Awaiting dentist review")).toBeVisible();
  await expect(page.getByText("In-office whitening").first()).toBeVisible();
  // The validator inserted an exam first and kept whitening before bonding.
  const steps = page.locator(".plan-steps > li");
  await expect(steps.first()).toContainText("examination");
  // Costs come from this clinic's own sheet, in its own currency.
  await expect(page.getByText(`Indicative cost at ${CLINIC}`)).toBeVisible();
  await expect(page.getByRole("row", { name: /Total/ })).toContainText("₹");

  await page.getByRole("button", { name: "How long does whitening last?" }).click();
  await expect(page.getByText(/six months to three years/)).toBeVisible();

  // Everything that could help with these notes, at this clinic's prices. The jaw acts out the one you press.
  const scanUrl = page.url();
  await page.getByRole("link", { name: "See every option" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Two notes, six ways to help" })).toBeVisible();
  const whitening = page.getByRole("button", { name: /In-office whitening/ });
  await expect(whitening).toContainText("In your draft plan");
  await expect(whitening).toContainText("₹");
  await whitening.click();
  await expect(page.locator(".fix-steps").getByText("45 to 90 minutes in the chair")).toBeVisible();
  await page.getByRole("button", { name: "Brush with me, 2:00" }).first().click();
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
  await stranger.context().close();

  await page.getByRole("group", { name: "View as" }).getByRole("link", { name: "dentist" }).click();
  await expect(page.getByRole("heading", { name: "Review queue" })).toBeVisible();
  await page.getByTestId(`queue-${scanId}`).click();
  await page.getByLabel("Review notes").fill("Let's start with a cleaning next week.");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Plan approved and shared with the patient")).toBeVisible();
  await expect(page.getByTestId(`queue-${scanId}`)).toHaveCount(0);
  await page.getByRole("link", { name: "AI metrics" }).click();
  await expect(page.getByText("vision.findings")).toBeVisible();

  await page.goto(scanUrl);
  await expect(page.getByText("Approved by your dentist")).toBeVisible();
  await expect(page.getByText("Let's start with a cleaning next week.")).toBeVisible();
});
