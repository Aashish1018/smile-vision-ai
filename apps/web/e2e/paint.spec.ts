import { expect, test } from "@playwright/test";

/** Somebody we made up, in a dim room (scripts/people): not a real person's mouth. */
const PHOTO = "e2e/dim-room.jpg";
/** Nobody asks Google in a test. This is what comes back instead: one see-through pixel. */
const NOTHING = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg==", "base64");

test("a look that AI paints is only paid for with a press, and only once", async ({ page }) => {
  const sent: { key?: string; body: string }[] = [];
  await page.addInitScript(() =>
    localStorage.setItem("smileos.ai", JSON.stringify({ at: "google", picks: { google: { provider: "google", model: "any", key: "AIza-nobody", think: false } } })),
  );
  await page.route("**/api/paint", (route) => {
    sent.push({ key: route.request().headers()["x-ai-key"], body: route.request().postDataBuffer()!.toString("latin1") });
    return route.fulfill({ contentType: "image/png", body: NOTHING });
  });
  const open = async () => {
    await page.goto("/app/try");
    await page.getByTestId("own-photo").setInputFiles(PHOTO);
    await expect(page.getByRole("heading", { name: "Painted by AI" })).toBeAttached();
  };
  const button = page.getByRole("button", { name: "Paint it for about ₹4" });
  const picture = page.getByText("An example that AI painted, not a prediction");

  await open();
  await page.getByRole("radio", { name: "Veneers" }).check({ force: true });
  await expect(page.getByText("This can't be undone")).toBeVisible();
  await expect(page.getByText(/then goes to the company your key is from/)).toBeVisible();
  expect(sent).toHaveLength(0);
  await button.click();
  await expect(picture).toBeVisible({ timeout: 60_000 });
  expect(sent).toHaveLength(1);
  expect(sent[0].key).toBe("AIza-nobody");
  // It found the teeth by itself, and sent them along with the part of the photo around the mouth.
  const teeth = JSON.parse(/name="teeth"\r\n\r\n(.*)\r\n/.exec(sent[0].body)![1]) as { fdi: number | null }[];
  expect(teeth.length).toBeGreaterThanOrEqual(8);

  // The same photo on another day: the picture is still there, and nobody pays for it again.
  await open();
  await expect(button).toBeVisible();
  await page.getByRole("radio", { name: "Veneers" }).check({ force: true });
  await expect(picture).toBeVisible();
  expect(sent).toHaveLength(1);

  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(button).toBeVisible();
});
