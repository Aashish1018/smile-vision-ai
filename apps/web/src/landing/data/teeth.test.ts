import { describe, expect, it } from "vitest";
import { Arch } from "../jaw/anatomy";
import { introduce, keyOf, numberOf } from "./teeth";

const teeth = [...new Arch("upper").teeth, ...new Arch("lower").teeth].map((t) => t.fdi);

describe("the jaw's teeth", () => {
  it("are 28 different ones: a full set without wisdom teeth", () => {
    expect(new Set(teeth).size).toBe(28);
  });

  it("are numbered within 1 to 32, skipping only the wisdom teeth", () => {
    const numbers = teeth.map(numberOf).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 32 }, (_, i) => i + 1).filter((n) => ![1, 16, 17, 32].includes(n)));
    expect([11, 21, 31, 41].map(numberOf)).toEqual([8, 9, 24, 25]);
  });

  it("each play their own piano key, rising from left to right", () => {
    expect(new Set(teeth.map(keyOf)).size).toBe(28);
    expect([47, 41, 31, 37].map(keyOf)).toEqual([0, 6, 7, 13]);
    expect([17, 11, 21, 27].map(keyOf)).toEqual([14, 20, 21, 27]);
  });

  it("can all introduce themselves", () => {
    for (const fdi of teeth) expect(introduce(fdi).name).toBeTruthy();
  });
});
