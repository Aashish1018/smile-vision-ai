import { describe, expect, it } from "vitest";
import { HIGH, WIDE } from "./finder";
import type { Box } from "./outline";
import { cutsOff, nextView, viewOf, type View } from "./view";

const PHOTO = { width: 1200, height: 900 };
const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const MOUTH = box(200, 400, 1000, 560);

/** The part of the mouth that a view shows, which is all that anybody can find in it. */
const seen = ({ left, top, zoom }: View): Box =>
  box(Math.max(MOUTH.left, left), Math.max(MOUTH.top, top), Math.min(MOUTH.right, left + WIDE * zoom), Math.min(MOUTH.bottom, top + HIGH * zoom));

describe("where the finder looks next", () => {
  it("is nowhere else, once a view shows all teeth and little more", () => {
    const view = viewOf(MOUTH);
    expect(cutsOff(MOUTH, view, PHOTO)).toBe(false);
    expect(nextView(MOUTH, view, PHOTO)).toBeNull();
  });

  it("is closer, when the teeth are small in it", () => {
    const small = box(500, 400, 700, 440);
    const next = nextView(small, viewOf(box(0, 0, PHOTO.width, PHOTO.height), 1), PHOTO)!;
    expect(next.zoom).toBeLessThan(0.5);
    expect(cutsOff(small, next, PHOTO)).toBe(false);
  });

  it.each([
    ["the middle of it", box(520, 440, 680, 520)],
    ["its left end", box(180, 440, 340, 520)],
    ["its right end", box(860, 440, 1020, 520)],
  ])("is far enough to the side that the third view shows a whole mouth, when the first one only shows %s", (_, first) => {
    let view = viewOf(first, 1);
    for (let looks = 1; looks < 3; looks++) {
      const next = nextView(seen(view), view, PHOTO);
      if (next) view = next;
    }
    expect(cutsOff(MOUTH, view, PHOTO)).toBe(false);
    expect(nextView(MOUTH, view, PHOTO)).toBeNull();
  });

  it("isn't beyond the photo, where there's nothing more to see", () => {
    const [half, view] = [box(700, 400, PHOTO.width, 560), viewOf(box(600, 400, PHOTO.width, 560), 1)];
    expect(cutsOff(half, view, PHOTO)).toBe(false);
    expect(nextView(half, view, PHOTO)).toBeNull();
  });
});
