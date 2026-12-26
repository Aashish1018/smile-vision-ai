/**
 * Finds the teeth of the people whose smile you can borrow, once, so that nobody has to wait for it: src/example/points.json.
 *
 *   pnpm dev                              in one terminal
 *   node scripts/outline-people.ts        in another
 */
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const SITE = process.env.SITE ?? "http://localhost:5173";
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
await page.goto(`${SITE}/app/try`);
const found = await page.evaluate(async () => {
  const at = (path: string) => import(/* @vite-ignore */ path);
  const [{ SMILES, photoOf }, { upright }, teeth] = await Promise.all([at("/src/example/index.ts"), at("/src/lib/photo.ts"), at("/src/teeth/index.ts")]);
  await teeth.getReady();
  const all: Record<string, number[][]> = {};
  for (const { name } of SMILES) {
    const photo = await upright(await (await fetch(photoOf(name))).blob());
    const outlines = (await teeth.findTeeth(photo)) as { outline: [number, number][] }[];
    all[name] = outlines.map((t) => t.outline.flat().map((n) => Math.round(n * 10) / 10));
  }
  return all;
});
await browser.close();
writeFileSync("src/example/points.json", `${JSON.stringify(found)}\n`);
console.log(Object.entries(found).map(([name, teeth]) => `${name}: ${teeth.length} teeth`).join(", "));
