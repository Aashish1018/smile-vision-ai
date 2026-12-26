/**
 * How many teeth does the app find? Asks its own `findTeeth`, in a browser, about photos whose answers we know: made-up people
 * that nothing was ever tuned on. Whoever wants to replace the network has to do better here. See services/teeth/README.md.
 *
 *   pnpm dev                                           in one terminal
 *   node scripts/teeth/exam.ts [folder] [out.json]     in another. Any folder with name.webp and name-teeth.png
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const HERE = dirname(fileURLToPath(import.meta.url));
const [asked, out] = process.argv.slice(2);
const folder = asked || join(HERE, "../../../../services/api/tests/mouths");
const SITE = process.env.SITE ?? "http://localhost:5173";
const names = readdirSync(folder).filter((f) => f.endsWith("-teeth.png")).map((f) => f.replace("-teeth.png", ""));
const photoOf = (name: string) => readdirSync(folder).find((f) => f.startsWith(`${name}.`) && !f.endsWith(".json"))!;

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(180_000);
await page.route("**/exam/*", (route) => route.fulfill({ body: readFileSync(join(folder, decodeURIComponent(route.request().url().split("/exam/")[1]))) }));
await page.goto(`${SITE}/app/try`);
// The first time that somebody asks for the finder, the dev server prepares its libraries and loads the page again.
const start = () => page.evaluate(async (source) => (await import(/* @vite-ignore */ source)).getReady(), "/src/teeth/index.ts");
await start().catch(async () => {
  await page.waitForLoadState("networkidle");
  await start();
});

interface Marks {
  right: number;
  found: number;
  there: number;
  shared: number;
  ms: number;
}
const each: Record<string, Marks> = {};
for (const name of names) {
  each[name] = await page.evaluate(
    async ([photo, sheet]) => {
      const load = async (url: string) => {
        const picture = new Image();
        picture.src = url;
        await picture.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: picture.naturalWidth, height: picture.naturalHeight });
        const paint = canvas.getContext("2d", { willReadFrequently: true })!;
        paint.drawImage(picture, 0, 0);
        return { canvas, paint, width: canvas.width, height: canvas.height };
      };
      const source = "/src/teeth/index.ts"; // the dev server hands out the app's own code
      const { findTeeth, getReady } = await import(/* @vite-ignore */ source);
      const seen = await load(photo);
      await getReady();
      await findTeeth(seen.canvas); // the first look also starts things up
      const before = performance.now();
      const teeth: { outline: [number, number][] }[] = await findTeeth(seen.canvas);
      const ms = performance.now() - before;

      const answers = await load(sheet);
      const { width, height } = answers;
      const sheetOf = answers.paint.getImageData(0, 0, width, height).data;
      const true_ = new Map<number, number>();
      let [left, right, top, bottom] = [width, 0, height, 0];
      for (let i = 0; i < width * height; i++) {
        const tooth = sheetOf[i * 4];
        if (!tooth) continue;
        true_.set(tooth, (true_.get(tooth) ?? 0) + 1);
        [left, right] = [Math.min(left, i % width), Math.max(right, i % width)];
        [top, bottom] = [Math.min(top, Math.floor(i / width)), Math.max(bottom, Math.floor(i / width))];
      }
      // Slivers behind a lip don't count, and by the same measure as in teeth/find.py.
      const zoom = Math.max((right - left) / 480, (bottom - top) / 320) * 1.3;
      const least = 16 * (2 * zoom) ** 2;
      const there = [...true_].filter(([, size]) => size >= least);
      const marks = { right: 0, found: teeth.length, there: there.length, shared: 0, ms };
      const { paint } = await load(sheet);
      for (const { outline } of teeth) {
        paint.clearRect(0, 0, width, height);
        paint.beginPath();
        outline.forEach(([x, y]) => paint.lineTo(x * (width / seen.width), y * (height / seen.height)));
        paint.closePath();
        paint.fill();
        const mine = paint.getImageData(0, 0, width, height).data;
        const both = new Map<number, number>();
        let size = 0;
        for (let i = 0; i < width * height; i++) {
          if (mine[i * 4 + 3] < 128) continue;
          size++;
          both.set(sheetOf[i * 4], (both.get(sheetOf[i * 4]) ?? 0) + 1);
        }
        for (const [tooth, all] of there) {
          const shared = (both.get(tooth) ?? 0) / (size + all - (both.get(tooth) ?? 0));
          if (shared <= 0.5) continue;
          marks.right++;
          marks.shared += shared;
        }
      }
      return marks;
    },
    [`/exam/${photoOf(name)}`, `/exam/${name}-teeth.png`],
  );
}
await browser.close();

const sum = (key: keyof Marks) => Object.values(each).reduce((all, marks) => all + marks[key], 0);
const [right, found, there] = [sum("right"), sum("found"), sum("there")];
const report = {
  all: {
    f1: (2 * right) / (found + there),
    precision: right / Math.max(1, found),
    recall: right / there,
    overlap: sum("shared") / Math.max(1, right),
    teeth: there,
    seconds: sum("ms") / names.length / 1000,
  },
  each,
};
console.log(`| Photo | Found and right | There | Also found | Seconds |\n|---|---|---|---|---|`);
for (const [name, m] of Object.entries(each)) console.log(`| ${name} | ${m.right} | ${m.there} | ${m.found - m.right} | ${(m.ms / 1000).toFixed(1)} |`);
console.log(`\nF1 ${report.all.f1.toFixed(3)}, precision ${report.all.precision.toFixed(3)}, recall ${report.all.recall.toFixed(3)}, overlap ${report.all.overlap.toFixed(3)}, ${report.all.seconds.toFixed(1)} s a photo`);
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
