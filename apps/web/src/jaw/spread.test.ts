import { describe, expect, it } from "vitest";
import { spread } from "./spread";

const closest = (spots: { x: number; y: number }[]) =>
  Math.min(...spots.flatMap((a, i) => spots.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));

describe("spread", () => {
  it("leaves spots with room alone", () => {
    expect(spread([{ x: 0, y: 0 }, { x: 40, y: 0 }], 30)).toEqual([{ x: 0, y: 0 }, { x: 40, y: 0 }]);
  });

  it("separates spots that overlap, even ones in the very same place", () => {
    expect(closest(spread([{ x: 5, y: 5 }, { x: 5, y: 5 }], 30))).toBeCloseTo(30, 0);
    expect(closest(spread([{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 20, y: 6 }], 30))).toBeGreaterThan(27);
  });
});
