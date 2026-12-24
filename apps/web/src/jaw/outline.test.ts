import { describe, expect, it } from "vitest";
import { flatTeeth, groups, MAP, middleOf } from "./outline";

const at = (fdi: number) => flatTeeth.find((t) => t.fdi === fdi)!;

describe("the flat mouth map", () => {
  it("is laid out like a dentist's chart: patient's right on the left, front teeth at the far ends", () => {
    expect(at(16).x).toBeLessThan(0);
    expect(at(26).x).toBeGreaterThan(0);
    expect(at(46).x).toBeLessThan(0);
    expect(at(11).y).toBeLessThan(at(17).y);
    expect(at(17).y).toBeLessThan(at(47).y);
    expect(at(47).y).toBeLessThan(at(41).y);
  });

  it("points out of the mouth, not into it", () => {
    expect(at(11).out[1]).toBeLessThan(-0.9);
    expect(at(41).out[1]).toBeGreaterThan(0.9);
    expect(at(17).out[0]).toBeLessThan(-0.8);
  });

  it("fits its own frame", () => {
    for (const t of flatTeeth) {
      expect(Math.abs(t.x) + t.reach).toBeLessThan(MAP.width / 2);
      expect(Math.abs(t.y) + t.reach).toBeLessThan(MAP.height / 2);
    }
  });

  it("splits a note's teeth by arch and finds the middle ones", () => {
    const [upper, lower] = groups([23, 11, 21, 13, 22, 12, 41, 18]);
    expect(middleOf(upper).map((t) => t.fdi).sort()).toEqual([11, 21]);
    expect(lower.map((t) => t.fdi)).toEqual([41]);
    expect(groups([18])).toEqual([]);
  });
});
