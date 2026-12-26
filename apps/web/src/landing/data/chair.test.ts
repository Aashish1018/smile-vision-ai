import { describe, expect, it } from "vitest";
import { growth } from "./chair";

describe("the clinic's sums", () => {
  it("go from people who ask to money in a year", () => {
    // 30% of 30 people is 9. At ₹15,000 each that's ₹1,35,000, and 12 hours at ₹3,000 are ₹36,000 more.
    expect(growth(30, 30, 15000, 12)).toEqual({ patients: 9, year: 2052000 });
  });

  it("are only the saved hours when nobody comes", () => {
    expect(growth(30, 0, 15000, 12)).toEqual({ patients: 0, year: 432000 });
  });
});
