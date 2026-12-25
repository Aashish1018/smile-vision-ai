import { describe, expect, it } from "vitest";
import { plaqueLeft, spotAt } from "./brushing";

const TEETH = [1, 2, 3, 4].flatMap((quarter) => [1, 2, 3, 4, 5, 6, 7].map((n) => quarter * 10 + n));

describe("two minutes of brushing", () => {
  it("spends half a minute on each quarter, a third of it on each side", () => {
    expect([0.01, 0.26, 0.51, 0.76].map((t) => spotAt(t).quarter)).toEqual([0, 1, 2, 3]);
    expect([0.01, 0.1, 0.2].map((t) => spotAt(t).side)).toEqual(["outside", "inside", "chewing"]);
  });

  it("never jumps: the brush moves on from where it was, or straight across to the other row", () => {
    let last = spotAt(0);
    for (let t = 0.001; t < 1; t += 0.001) {
      const now = spotAt(t);
      expect(Math.abs(now.tooth - last.tooth)).toBeLessThan(0.2);
      last = now;
    }
  });

  it("cleans every tooth, and none before its turn", () => {
    expect(TEETH.every((fdi) => plaqueLeft(fdi, 0) === 1)).toBe(true);
    expect(TEETH.every((fdi) => plaqueLeft(fdi, 1) === 0)).toBe(true);
    expect(plaqueLeft(17, 0.02)).toBeLessThan(1); // the first pass starts at the back of the upper right
    expect(plaqueLeft(11, 0.02)).toBe(1);
    expect(plaqueLeft(21, 0.25)).toBe(1);
    expect(plaqueLeft(11, 0.25)).toBe(0);
  });
});
