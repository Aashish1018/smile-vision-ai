import { describe, expect, it } from "vitest";
import { glide, settled, type Glider } from "./glide";

function run(fps: number, seconds: number) {
  const g: Glider = { at: 0, speed: 0 };
  const path = [];
  for (let i = 0; i < fps * seconds; i++) {
    glide(g, 1, 6, 1 / fps);
    path.push(g.at);
  }
  return { g, path };
}

describe("glide", () => {
  it("arrives without overshooting, and then counts as settled", () => {
    const { g, path } = run(60, 2.5);
    expect(Math.max(...path)).toBeLessThanOrEqual(1);
    expect(settled(g, 1)).toBe(true);
  });

  it("takes the same path at any frame rate", () => {
    expect(run(30, 0.5).g.at).toBeCloseTo(run(120, 0.5).g.at, 6);
  });
});
