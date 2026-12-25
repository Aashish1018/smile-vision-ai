import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toLab, type Picture } from "./colour";
import points from "./fixtures/points.json";
import { after, findMouth, type Face, type Mouth } from "./mouth";
import { cleaned, whiter } from "./recolour";
import { simulate } from "./simulate";
import { straighten } from "./straight";
import { findUpper, lineOf, type Found } from "./teeth";

/** People we made up (scripts/people), cut down to their mouths: `gap` has one between the front teeth, `coffee` has stains. */
const mouthOf = (name: keyof typeof points) => {
  const { lips, turn, scale } = points[name];
  return findMouth(readPng(`src/tryon/fixtures/${name}.png`), { lips, turn, scale } as Face);
};
const [gap, coffee] = [mouthOf("gap"), mouthOf("coffee")];
const teethOf = (mouth: Mouth) => findUpper(mouth)!;
const middles = ({ teeth }: Found) => teeth.slice(2, 8).map((t) => (t.left[lineOf(4)] + t.right[lineOf(4)]) / 2);
/** How far apart the two front teeth are, in millimetres. */
const gapOf = ({ teeth }: Found) => teeth[5].left[lineOf(4)] - teeth[4].right[lineOf(4)];

/** The colour in the middle of the four front teeth: what someone would call the colour of their teeth. */
function colour(mouth: Mouth, found: Found, cut: Picture): number[] {
  const lab = toLab(cut, mouth.light);
  const all = found.teeth.slice(3, 7).flatMap((t) =>
    [2.5, 3, 3.5, 4, 4.5].map((up) => {
      const [x, y] = found.row.toPhoto((t.left[lineOf(up)] + t.right[lineOf(up)]) / 2, up);
      const i = (Math.floor(y) * cut.width + Math.floor(x)) * 3;
      return [lab[i], lab[i + 1], lab[i + 2]];
    }),
  );
  return [0, 1, 2].map((k) => all.reduce((sum, v) => sum + v[k], 0) / all.length);
}
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
const furthest = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

describe("a look changes only what its treatment can change", () => {
  it("cleaning doesn't straighten", () => {
    for (const mouth of [gap, coffee]) expect(furthest(middles(teethOf(after(mouth, cleaned(mouth)))), middles(teethOf(mouth)))).toBeLessThan(0.15);
  });

  it("whitening doesn't straighten", () => {
    for (const mouth of [gap, coffee]) expect(furthest(middles(teethOf(after(mouth, whiter(mouth)))), middles(teethOf(mouth)))).toBeLessThan(0.15);
  });

  it("braces don't whiten", () => {
    const found = teethOf(gap);
    const straight = straighten(gap, found).at(1);
    expect(apart(colour(gap, teethOf(after(gap, straight)), straight), colour(gap, found, gap.cut))).toBeLessThan(1.5);
  });

  it("nothing outside the lips changes, whatever you try on", async () => {
    for (const mouth of [gap, coffee]) {
      const { frames } = await simulate(mouth);
      for (const { picture } of frames)
        for (let i = 0; i < mouth.inside.length; i++)
          if (!mouth.inside[i] && [0, 1, 2].some((k) => picture.data[i * 4 + k] !== mouth.cut.data[i * 4 + k])) throw new Error(`Pixel ${i} changed`);
    }
  });
});

describe("what each look does", () => {
  it("braces close the gap between the front teeth", () => {
    expect(gapOf(teethOf(gap))).toBeGreaterThan(1.8);
    expect(gapOf(teethOf(after(gap, straighten(gap, teethOf(gap)).at(1))))).toBeLessThan(1.2);
  });

  it("whitening is as strong as in trials, and no stronger", () => {
    for (const mouth of [gap, coffee]) {
      const found = teethOf(mouth);
      const [before, now] = [colour(mouth, found, mouth.cut), colour(mouth, found, whiter(mouth))];
      expect(now[0]).toBeGreaterThan(before[0]); // lighter
      expect(now[2]).toBeLessThan(before[2]); // and less yellow
      expect(apart(before, now)).toBeGreaterThan(4);
      expect(apart(before, now)).toBeLessThan(8.5);
    }
  });

  it("cleaning is hard to see on clean teeth", () => {
    const found = teethOf(gap);
    expect(apart(colour(gap, found, gap.cut), colour(gap, found, cleaned(gap)))).toBeLessThan(1.5);
  });

  it("runs from today to all of it, in small steps", async () => {
    const { frames } = await simulate(gap);
    expect(frames[0]).toEqual({ at: 0, picture: gap.cut });
    expect(frames.at(-1)!.at).toBe(3);
    expect(frames.map((f) => f.at)).toEqual([...frames.map((f) => f.at)].sort((a, b) => a - b));
  });

  it("only says what a photo can tell: that a gap closes, or that there's little to see", async () => {
    // One was made with 1.9 mm between the front teeth, the other with straight ones (scripts/people/people.json).
    expect((await simulate(gap)).change).toEqual({ gap: 2, little: false });
    expect((await simulate(coffee)).change).toEqual({ gap: 0, little: true });
  });
});

it("doesn't guess where one tooth can't be told from the next", async () => {
  const smooth = { ...gap.cut, data: gap.cut.data.map((v, i) => (i % 4 === 3 ? 255 : (v & 0) + [214, 200, 178][i % 4])) };
  const { found, change, frames } = await simulate(after(gap, smooth));
  expect([found, change]).toEqual([null, null]);
  expect(frames.map((f) => f.at)).toEqual([0, 1, 2, 3]);
  expect(frames[2].picture).toBe(frames[1].picture);
});

/** The plainest PNG there is: 8 bits, red, green and blue. */
function readPng(path: string): Picture {
  const file = readFileSync(path);
  const [width, height] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  const parts: Buffer[] = [];
  for (let at = 8; at < file.length; at += file.readUInt32BE(at) + 12)
    if (file.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(parts));
  const line = width * 3;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const above = new Uint8Array(line);
  for (let y = 0; y < height; y++) {
    const row = raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1));
    if (raw[y * (line + 1)] !== 2 && raw[y * (line + 1)] !== 0) throw new Error("Save the fixture with the filter 'none' or 'up'");
    for (let x = 0; x < line; x++) {
      above[x] = row[x] + (raw[y * (line + 1)] ? above[x] : 0);
      data[(y * width + Math.floor(x / 3)) * 4 + (x % 3)] = above[x];
    }
  }
  return { width, height, data };
}
