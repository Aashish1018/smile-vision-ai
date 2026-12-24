/**
 * Photographs the live 3D scene for the places that can't run it: machines without a graphics card
 * (src/landing/assets/stills) and link previews (public/share.jpg).
 *
 *   pnpm dev       in one terminal
 *   pnpm stills    in another, on a computer with a graphics card
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STILLS = join(ROOT, "src/landing/assets/stills");
const SITE = process.env.SITE ?? "http://localhost:5173";
const SCENES: [name: string, chapter: string, at: number][] = [
  ["jaw", "top", 0],
  ["map", "scan", 0.6],
  ["inside", "visit", 0.56],
];
const SIZES = { wide: [1600, 1000], tall: [800, 1500] } as const;

async function open(page: Page, hide: string) {
  await page.goto(`${SITE}/?3d=on`);
  await page.waitForFunction(() => "jaw" in window, null, { timeout: 40_000 });
  await page.addStyleTag({ content: `${hide} { opacity: 0 !important; }` });
  await page.waitForTimeout(3500); // the teeth pop in one by one
}

/** Chromium can write WebP itself, which saves an image library. */
async function toWebp(page: Page, png: Buffer): Promise<Buffer> {
  const encoded = await page.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
    canvas.getContext("2d")!.drawImage(picture, 0, 0);
    return canvas.toDataURL("image/webp", 0.8).split(",")[1];
  }, png.toString("base64"));
  return Buffer.from(encoded, "base64");
}

mkdirSync(STILLS, { recursive: true });
const browser = await chromium.launch({
  channel: "chromium",
  args: process.platform === "linux" ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] : [],
});
for (const [shape, [width, height]] of Object.entries(SIZES)) {
  const page = await browser.newPage({ viewport: { width, height } });
  await open(page, "main, .l-nav, .l-notes, .l-tooth-card");
  for (const [name, chapter, at] of SCENES) {
    await page.evaluate(([id, k]) => {
      const el = document.getElementById(id as string)!;
      window.scrollTo(0, el.offsetTop + (k as number) * Math.max(0, el.offsetHeight - window.innerHeight));
    }, [chapter, at] as const);
    await page.waitForTimeout(2600);
    const webp = await toWebp(page, await page.screenshot());
    writeFileSync(join(STILLS, `${name}-${shape}.webp`), webp);
    console.log(`${name}-${shape}.webp ${(webp.length / 1024).toFixed(0)} KB`);
  }
  await page.close();
}
const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await open(card, ".l-nav nav, .l-nav-side, .l-hint, .l-actions, .l-hero .l-fine");
await card.addStyleTag({ content: ".l-hero { padding-bottom: 0 !important; }" });
await card.waitForTimeout(400);
const share = await card.screenshot({ path: join(ROOT, "public/share.jpg"), type: "jpeg", quality: 86 });
console.log(`share.jpg ${(share.length / 1024).toFixed(0)} KB`);
await browser.close();
