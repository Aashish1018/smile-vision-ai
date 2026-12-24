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
