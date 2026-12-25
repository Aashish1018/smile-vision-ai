import { describe, expect, it } from "vitest";
import { advice, checkPixels } from "./photoCheck";

const SIDE = 192;

/** Light and dark squares, with edges as soft as you like. */
function squares({ soft = 0, bright = 200, dark = 60 } = {}) {
  const wave = (t: number) => Math.max(-1, Math.min(1, Math.sin((t / 24) * Math.PI) / Math.max(0.02, soft)));
  const data = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const v = dark + ((bright - dark) * (1 + wave(x) * wave(y))) / 2;
      data.set([v, v, v, 255], (y * SIDE + x) * 4);
    }
  return checkPixels(data, SIDE, SIDE);
}

describe("checkPixels", () => {
  it("passes a crisp, well-lit picture", () => {
    expect(squares()).toEqual({ light: "good", sharp: true });
  });

  it("spots soft edges", () => {
    expect(squares({ soft: 1 }).sharp).toBe(false);
  });

  it("spots a dark picture without calling it blurred", () => {
    expect(squares({ bright: 70, dark: 20 })).toEqual({ light: "dark", sharp: true });
  });

  it("spots a picture that's burnt out", () => {
    expect(squares({ bright: 255, dark: 180 }).light).toBe("washed out");
  });
});

describe("advice", () => {
  it("says one thing at a time, and nothing when all is well", () => {
    expect(advice({ light: "dark", sharp: false, big: false })).toMatch(/dark/);
    expect(advice({ light: "good", sharp: false, big: true })).toMatch(/blurry/);
    expect(advice({ light: "good", sharp: true, big: true })).toBeNull();
  });
});
