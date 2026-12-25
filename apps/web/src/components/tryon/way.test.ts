import { expect, it } from "vitest";
import { heightAt, wayAt } from "./way";

const middles = [100, 600, 1100, 1600];

it("rests on each look, and changes in between", () => {
  expect([0, 100, 240].map((h) => wayAt(middles, h))).toEqual([0, 0, 0]);
  expect(wayAt(middles, 350)).toBeCloseTo(0.5);
  expect([460, 600, 740].map((h) => wayAt(middles, h))).toEqual([1, 1, 1]);
  expect([1600, 5000].map((h) => wayAt(middles, h))).toEqual([3, 3]);
});

it("the slider finds the height that belongs to a look", () => {
  for (const at of [0, 0.2, 0.5, 1, 1.75, 2, 3]) expect(wayAt(middles, heightAt(middles, at))).toBeCloseTo(at);
});
