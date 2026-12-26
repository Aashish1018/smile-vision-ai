import { expect, test } from "@playwright/test";

/** What a small model on somebody's own computer might say about the photo. */
const FINDINGS = {
  image_quality: "good",
  quality_issues: [],
  teeth_visible: true,
  observations: [{ category: "discoloration", location: "upper front teeth", severity: "moderate", confidence: 0.8, evidence: "An even yellow tint." }],
  summary: "The teeth show an even yellow tint.",
};

test("the AI on your own computer looks at the photo, and the page carries the question there", async ({ page }) => {
  const asked: { model: string; messages: { content: unknown }[] }[] = [];
  await page.addInitScript(() =>
    localStorage.setItem("smileos.ai", JSON.stringify({ at: "yours", picks: { yours: { provider: "yours", model: "my-own-model", think: false } } })),
  );
  // Nobody starts Ollama for a test.
  const cors = { "Access-Control-Allow-Origin": "*" };
  await page.route("http://localhost:11434/api/*", (route) =>
    route.fulfill({ headers: cors, json: route.request().url().endsWith("tags") ? { models: [{ name: "my-own-model" }] } : { capabilities: ["vision"] } }),
  );
  await page.route("http://localhost:11434/v1/chat/completions", (route) => {
    asked.push(route.request().postDataJSON());
    const message = { role: "assistant", content: JSON.stringify(FINDINGS) };
    return route.fulfill({
      headers: cors,
      json: { id: "1", object: "chat.completion", created: 0, model: "my-own-model", choices: [{ index: 0, finish_reason: "stop", message }] },
    });
  });
  await page.goto("/app/scan");
  await expect(page.getByText("Then the AI on your computer looks at it")).toBeVisible();
  await page.getByTestId("file-input").setInputFiles("e2e/fixtures/people/coffee.webp");
  await page.getByRole("button", { name: "Screen my photo" }).click();
  await expect(page).toHaveURL(/\/app\/scans\//, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: /Discoloration/ })).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(asked[0].model).toBe("my-own-model");
  expect(JSON.stringify(asked[0].messages)).toContain("data:image/jpeg;base64,");
});
