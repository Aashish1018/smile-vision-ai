import { describe, expect, it } from "vitest";
import { keepPace, LEVELS, newPace } from "./pace";

/** Runs a pretend machine for a while: `rate` is its frame rate at a given sharpness and second. */
function run(rate: (share: number, second: number) => number, seconds = 60) {
  const p = newPace();
  const levels: number[] = [];
  for (let s = 0; s < seconds; s++) {
    if (!keepPace(p, rate(LEVELS[p.level], s))) return { levels, gaveUpAfter: s + 1 };
    levels.push(p.level);
  }
  return { levels, gaveUpAfter: null };
}

describe("keepPace", () => {
  it("leaves a fast machine at full sharpness", () => {
    expect(new Set(run(() => 60).levels)).toEqual(new Set([0]));
  });

  it("softens the picture on a weak graphics chip, then stays put", () => {
    const { levels } = run((share) => Math.min(60, 24 / share ** 2));
    expect(LEVELS[levels.at(-1)!]).toBe(0.66); // 55 fps instead of 24
    expect(new Set(levels.slice(10)).size).toBe(1);
  });

  it("stays sharp under a battery saver's 30 fps, where softening can't help", () => {
    const { levels, gaveUpAfter } = run(() => 30);
    expect(levels.at(-1)).toBe(0);
    expect(gaveUpAfter).toBeNull();
  });

  it("sharpens again after a busy moment", () => {
    expect(run((_, s) => (s < 4 ? 25 + s * 4 : 60)).levels.at(-1)).toBe(0);
  });

  it("doesn't keep flipping when the sharper picture is always just too slow", () => {
    const { levels } = run((share) => (share > 0.9 ? 38 : 60), 120);
    const flips = levels.filter((l, i) => i > 0 && l !== levels[i - 1]).length;
    expect(flips).toBeLessThanOrEqual(5);
    expect(levels.at(-1)).toBe(1);
  });

  it("gives up on a machine that crawls", () => {
    expect(run(() => 5).gaveUpAfter).toBeLessThanOrEqual(8);
  });
});
