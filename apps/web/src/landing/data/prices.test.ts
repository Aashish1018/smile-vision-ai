import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { MUMBAI, rupees } from "./prices";

interface Catalog {
  clinics: { name: string; currency: string; prices: Record<string, [name: string, low: number, high: number][]> }[];
}
const catalog = load(readFileSync("../../services/api/knowledge/catalog.yaml", "utf8")) as Catalog;

describe("prices on the landing page", () => {
  it("are the least expensive kind on the API's first price sheet", () => {
    for (const [code, shown] of Object.entries(MUMBAI)) {
      const [, ...cheapest] = [...catalog.clinics[0].prices[code]].sort((a, b) => a[1] - b[1])[0];
      expect(shown, code).toEqual(cheapest);
    }
    expect(new Set(catalog.clinics.map((c) => c.currency))).toEqual(new Set(["INR"]));
  });

  it("are written the Indian way", () => {
    expect(rupees(145000)).toBe("₹1,45,000");
  });
});
