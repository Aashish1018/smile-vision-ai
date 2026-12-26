import { describe, expect, it } from "vitest";
import { freed, plain } from "./chair";

describe("the clinic's sums", () => {
  it("go from visits to hours to rupees", () => {
    // 30% of 120 visits is 36. At 20 minutes that's 12 hours, and at ₹3,000 an hour ₹36,000 a month.
    expect(freed(120, 30, 20, 3000)).toEqual({ sorted: 36, hours: 12, month: 36000, year: 432000 });
  });

  it("are nothing when nothing is small", () => {
    expect(freed(120, 0, 20, 3000).year).toBe(0);
  });

  it("are written without a tail of decimals", () => {
    expect([plain(12), plain(4.1666), plain(0.98)]).toEqual(["12", "4.2", "1"]);
  });
});
