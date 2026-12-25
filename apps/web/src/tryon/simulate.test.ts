import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { straightness } from "@/teeth/crooked";
import type { Tooth } from "@/teeth/find";
import { areaOf, boxOf, shapeOf, type Point } from "@/teeth/outline";
import { measure } from "@/teeth/ruler";
import { outlineOf, toPicture, type Body } from "./body";
import { percentile, toLab, type Picture } from "./colour";
import points from "./fixtures/points.json";
import { toCut } from "./mouth";
import { plan, type Move } from "./plan";
import { simulate, type Simulation } from "./simulate";

const toTooth = (outline: Point[]): Tooth => ({ outline, box: boxOf(outline), area: areaOf(outline), shape: shapeOf(outline), sure: 1, colour: [70, 2, 12] });

/**
 * People we made up (scripts/people), cut down to their mouths, with the outlines that the finder gave for them. `crowded` has high
 * canines and second teeth that stand behind, `gap` has one between the front teeth, `coffee` has straight teeth with stains and a chip.
 */
type Name = keyof typeof points;
const NAMES = Object.keys(points) as Name[];
interface Somebody extends Simulation {
  photo: Picture;
  teeth: Tooth[];
  /** Their front teeth, in the pixels of the mouth. */
  moves: Move[];
}
const who = {} as Record<Name, Somebody>;
beforeAll(async () => {
  for (const name of NAMES) {
    const photo = readPng(`src/tryon/fixtures/${name}.png`);
    const teeth = points[name].map((line) => toTooth(line.flatMap((x, i): Point[] => (i % 2 ? [] : [[x, line[i + 1]]]))));
    const looks = (await simulate(photo, teeth))!;
    const moves = plan(measure(teeth)!).filter((m) => !m.stays);
    who[name] = { ...looks, photo, teeth, moves: moves.map((m) => ({ ...m, from: toCut(looks.mouth, m.from), to: toCut(looks.mouth, m.to) })) };
  }
}, 60_000); // seconds of drawing, and more on a busy computer
const at = ({ frames }: Simulation, when: number) => frames.find((f) => f.at === when)!.picture;
const changed = (a: Picture, b: Picture) => Array.from({ length: a.width * a.height }, (_, i) => i).filter((i) => [0, 1, 2].some((c) => a.data[i * 4 + c] !== b.data[i * 4 + c]));

/** The colour of a tooth, from the middle of it. */
function colour({ mouth }: Simulation, picture: Picture, body: Body): number[] {
  const lab = toLab(picture, mouth.light);
  const spots = [-0.4, -0.2, 0, 0.2, 0.4].flatMap((x) => [-0.4, -0.2, 0, 0.2, 0.4].map((y) => toPicture(body, [x, y])));
  return [0, 1, 2].map((c) => percentile(spots.map(([x, y]) => lab[(Math.floor(y) * picture.width + Math.floor(x)) * 3 + c]), 0.5));
}
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

describe("a look changes only what its treatment can change", () => {
  it.each(NAMES)("nothing outside the mouth changes, whatever you try on (%s)", (name) => {
    const { mouth, frames } = who[name];
    for (const { picture } of frames) expect(changed(picture, mouth.cut).filter((i) => !mouth.inside[i])).toEqual([]);
  });

  it.each(NAMES)("cleaning only changes the colour of teeth, so it doesn't straighten them (%s)", (name) => {
    const { mouth } = who[name];
    expect(changed(at(who[name], 1), mouth.cut).filter((i) => !mouth.tooth[i])).toEqual([]);
  });

  it("whitening doesn't straighten either", () => {
    const { mouth } = who.coffee;
    const whitened = changed(at(who.coffee, 3), at(who.coffee, 2));
    expect(whitened.length).toBeGreaterThan(1000);
    expect(whitened.filter((i) => !mouth.tooth[i])).toEqual([]);
  });

  it("braces don't whiten", () => {
    for (const name of ["crowded", "gap"] as const) {
      const [before, now] = [1, 2].map((when) => who[name].moves.map(({ from, to }) => colour(who[name], at(who[name], when), when === 1 ? from : to)));
      before.forEach((lab, i) => expect(apart(lab, now[i])).toBeLessThan(3.5)); // one that goes behind a lip shows less of its neck
      const mean = (teeth: number[][], c: number) => teeth.reduce((sum, lab) => sum + lab[c], 0) / teeth.length;
      for (const c of [0, 1, 2]) expect(Math.abs(mean(now, c) - mean(before, c))).toBeLessThan(0.5);
    }
  });

  it("braces leave straight teeth alone, down to the last pixel, and a chip as it is", () => {
    expect(who.coffee.change).toEqual({ steps: [], unseen: [] });
    expect(changed(at(who.coffee, 2), at(who.coffee, 1))).toEqual([]);
  });
});

describe("what each look does", () => {
  it("braces put crooked teeth in line: what a scan would measure today isn't there any more", () => {
    const { teeth, moves } = who.crowded;
    const kinds = (all: Tooth[]) => new Set(straightness(measure(all)!).facts.map((f) => f.kind));
    expect(kinds(teeth)).toEqual(new Set(["higher", "lower", "gap"]));
    const { at: place } = who.crowded.mouth;
    const back = ([x, y]: Point): Point => [place.x + x * place.zoom, place.y + y * place.zoom];
    const others = teeth.filter((t) => !moves.some((m) => m.match.tooth === t || m.match.tooth.outline[0] === t.outline[0]));
    expect(kinds([...others, ...moves.map((m) => toTooth(outlineOf(m.to).map(back)))])).toEqual(new Set());
  });

  it("and says which ones move by how much", () => {
    // They were made with canines that stand 2.4 mm too high and 1 mm between the front teeth, and with a gap of 1.9 mm (scripts/people).
    expect(who.crowded.change!.steps).toEqual(
      expect.arrayContaining([
        { kind: "down", upper: true, teeth: [13], by: 2 },
        { kind: "gap", upper: true, teeth: [11, 21], by: 1 },
      ]),
    );
    expect(who.gap.change!.steps[0]).toEqual({ kind: "gap", upper: true, teeth: [11, 21], by: expect.closeTo(2.25, 0) });
  });

  it("the picture shows it: a gap that was dark is filled with teeth", () => {
    const { mouth, moves } = who.gap;
    const [a, b] = [11, 21].map((fdi) => moves.find((m) => m.match.fdi === fdi)!);
    const y = Math.floor((a.from.middle[1] + b.from.middle[1]) / 2);
    const dark = (when: number) => {
      const lab = toLab(at(who.gap, when), mouth.light);
      const row = Array.from({ length: Math.floor(b.from.middle[0] - a.from.middle[0]) }, (_, i) => lab[(y * mouth.cut.width + Math.floor(a.from.middle[0]) + i) * 3]);
      return row.filter((l) => l < 30).length / mouth.scale;
    };
    expect(dark(1)).toBeGreaterThan(1.8);
    expect(dark(2)).toBeLessThan(0.6);
  });

  it("whitening is as strong as in trials, and no stronger", () => {
    for (const name of NAMES) {
      const front = who[name].moves.filter((m) => [11, 21].includes(m.match.fdi));
      for (const { to } of front) {
        const [before, now] = [colour(who[name], at(who[name], 2), to), colour(who[name], at(who[name], 3), to)];
        expect(now[0]).toBeGreaterThan(before[0]); // lighter
        expect(now[2]).toBeLessThan(before[2]); // and less yellow
        expect(apart(before, now)).toBeGreaterThan(4);
        expect(apart(before, now)).toBeLessThan(8.5);
      }
    }
  });

  it("cleaning is hard to see on clean teeth", () => {
    for (const { from } of who.gap.moves) expect(apart(colour(who.gap, at(who.gap, 0), from), colour(who.gap, at(who.gap, 1), from))).toBeLessThan(1.5);
  });

  it("it runs from the photo itself to all of it, in small steps", () => {
    for (const name of NAMES) {
      const { mouth, frames } = who[name];
      expect(frames[0]).toEqual({ at: 0, picture: mouth.cut });
      expect(frames.at(-1)!.at).toBe(3);
      frames.slice(1).forEach(({ at, picture }, i) => {
        expect(at).toBeGreaterThan(frames[i].at);
        const off = picture.data.reduce((sum, v, k) => sum + Math.abs(v - frames[i].picture.data[k]), 0);
        if (at <= 2) expect(off / picture.data.length).toBeLessThan(2); // of 255
      });
    }
  });
});

describe("where it can't tell, it doesn't guess", () => {
  it("teeth that fit no jaw stay where they are", async () => {
    const { photo, teeth, mouth } = who.coffee;
    const jumble = teeth.map((t, i) => toTooth(t.outline.map(([x, y]): Point => [x, y + (((i * 7) % 5) - 2) * 3 * mouth.scale])));
    const { change, frames } = (await simulate(photo, jumble))!;
    expect(change).toBeNull();
    expect(frames.map((f) => f.at)).toEqual([0, 1, 2, 3]);
    expect(frames[2].picture).toBe(frames[1].picture);
  });

  it("nothing to try on with a tooth or two in sight", async () => {
    expect(await simulate(who.gap.photo, who.gap.teeth.slice(0, 3))).toBeNull();
  });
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
