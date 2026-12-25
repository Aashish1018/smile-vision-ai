import { describe, expect, it } from "vitest";
import { frameOf, samePhoto, within } from "./cut";

const tooth = (left: number, top: number, right: number, bottom: number) => ({
  fdi: 11,
  line: [[left, top], [right, top], [right, bottom], [left, bottom]] as [number, number][],
});

describe("what leaves the phone", () => {
  it("is the part around the mouth, and no more of the face", () => {
    const photo = { width: 1000, height: 1500 };
    const frame = frameOf([tooth(0.4, 0.6, 0.5, 0.62), tooth(0.5, 0.6, 0.58, 0.63)], photo);
    // The teeth are 180 wide here, and take 60% of the part.
    expect(frame).toEqual({ x: 340, y: 810, width: 300, height: 225 });
    expect(frame.height / photo.height).toBeLessThan(0.2);
  });

  it("never reaches beyond the photo, also when that shows nothing but teeth", () => {
    expect(frameOf([tooth(0.02, 0.1, 0.98, 0.9)], { width: 640, height: 480 })).toEqual({ x: 0, y: 0, width: 640, height: 480 });
    expect(frameOf([tooth(0.7, 0.8, 0.98, 0.98)], { width: 1000, height: 1000 })).toMatchObject({ x: 533, width: 467, y: 650, height: 350 });
  });

  it("says where the teeth are in that part", () => {
    const photo = { width: 1000, height: 1500 };
    const teeth = [tooth(0.4, 0.6, 0.58, 0.63)];
    expect(within(teeth, frameOf(teeth, photo), photo)).toEqual([tooth(0.2, 0.4, 0.8, 0.6)]);
  });
});

describe("the same photo", () => {
  const print = (change = 0) => Uint8ClampedArray.from({ length: 3072 }, (_, i) => (i % 200) + (i === 77 ? change : 0));

  it("is known again, even if another version of the browser draws it a little differently", () => {
    expect(samePhoto(print(), print(2))).toBe(true);
  });
  it("isn't another one of the same face", () => {
    expect(samePhoto(print(), print(9))).toBe(false);
    expect(samePhoto(print(), new Uint8ClampedArray(12))).toBe(false);
  });
});
