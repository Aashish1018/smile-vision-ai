import { describe, expect, it } from "vitest";
import { shares } from "./shares";

describe("shares", () => {
  it("adds up to the points the score lost, even where plain rounding wouldn't", () => {
    expect(shares([12.76, 5.5], 18)).toEqual([13, 5]);
    expect(shares([18.04], 18)).toEqual([18]);
  });

  it("splits the hundred points when notes would take more than there are", () => {
    expect(shares([90, 60], 100)).toEqual([60, 40]);
  });
});
