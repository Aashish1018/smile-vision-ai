import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { MUMBAI, rupees } from "./prices";

interface Catalog {
  clinics: { name: string; currency: string; prices: Record<string, [number, number]> }[];
}
const catalog = load(readFileSync("../../services/api/knowledge/catalog.yaml", "utf8")) as Catalog;

describe("prices on the landing page", () => {
  it("are the lowest and highest in the API's Mumbai price sheets", () => {
    for (const [code, shown] of Object.entries(MUMBAI)) {
      const sheets = catalog.clinics.map((c) => c.prices[code]);
      expect(shown, code).toEqual([Math.min(...sheets.map((s) => s[0])), Math.max(...sheets.map((s) => s[1]))]);
    }
    expect(new Set(catalog.clinics.map((c) => c.currency))).toEqual(new Set(["INR"]));
  });

  it("are written the Indian way", () => {
    expect(rupees(145000)).toBe("₹1,45,000");
  });
});
