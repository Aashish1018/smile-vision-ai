import recorded from "@/example/recorded.json";
import { describe, expect, it } from "vitest";
import type { Scan, Treatment } from "@/lib/api";
import { costFor, lifts, pick, scoreWith } from "./score";

const taken = (dimension: string, points: number, after: Record<string, number>, observation = 0) =>
  ({ dimension, observation, points, after }) as Scan["deductions"][number];
const crooked = taken("alignment", 2.5, { ALIGNERS: 0, BRACES: 0 });
const yellow = taken("color", 1.5, { CLEAN: 0.5, WHITEN_HOME: 0 }, 1);
const plaque = taken("gum_health", 0.5, { CLEAN: 0 }, 2);

describe("the score with treatments", () => {
  it("is today's score without any, by the same rule as the API", () => {
    // What the server answered for two photos (services/api vision/scoring.py).
    const answered: [Scan["deductions"], object][] = [
      [[taken("color", 1.5, {"CLEAN": 0.5, "WHITEN_OFFICE": 0.0, "WHITEN_HOME": 0.0}, 0), taken("tooth_integrity", 0.5, {"BONDING": 0.0}, 1), taken("gum_health", 0.5, {"CLEAN": 0.0}, 2)], {"color": 8.5, "alignment": 10.0, "spacing": 10.0, "tooth_integrity": 9.5, "gum_health": 9.5, "overall": 7.5}],
      [[taken("spacing", 1.5, {"BONDING": 0.0, "VENEER": 0.0, "ALIGNERS": 0.0, "BRACES": 0.0}, 0), taken("alignment", 2.5, {"ALIGNERS": 0.0, "BRACES": 0.0}, 1), taken("alignment", 4.0, {"BRACES": 0.0}, 2)], {"color": 10.0, "alignment": 6.0, "spacing": 8.5, "tooth_integrity": 10.0, "gum_health": 10.0, "overall": 4.5}],
    ];
    for (const [deductions, scores] of answered) expect(scoreWith(deductions)).toEqual(scores);
  });

  it("gives back only what a treatment can change", () => {
    expect(scoreWith([crooked, yellow]).overall).toBe(6);
    expect(scoreWith([crooked, yellow], ["ALIGNERS"])).toMatchObject({ overall: 8.5, alignment: 10, color: 8.5 });
    expect(scoreWith([crooked, yellow], ["CLEAN"]).overall).toBe(7);
    expect(scoreWith([crooked, yellow], ["EXAM"]).overall).toBe(6);
  });

  it("adds treatments up, and never counts the same thing twice", () => {
    expect(scoreWith([crooked, yellow], ["ALIGNERS", "BRACES"]).overall).toBe(8.5);
    expect(scoreWith([crooked, yellow], ["ALIGNERS", "WHITEN_HOME"]).overall).toBe(10);
    // A second, smaller note about the same part shows once the first is gone.
    expect(scoreWith([crooked, taken("alignment", 1, {}, 1)], ["BRACES"]).overall).toBe(9);
  });

  it("never goes below one", () => {
    const parts = ["color", "alignment", "spacing", "tooth_integrity"];
    expect(scoreWith(parts.map((part) => taken(part, 4, {}))).overall).toBe(1);
  });
});

describe("picking treatments", () => {
  const all = [crooked, yellow, plaque];

  it("offers the ones that would change how it looks, the biggest lift first and then the gentlest", () => {
    const menu = recorded.treatments["demo-andheri"] as unknown as Treatment[];
    expect(lifts(all, menu).map((t) => t.code)).toEqual(["ALIGNERS", "BRACES", "CLEAN", "WHITEN_HOME"]);
  });

  it("puts one in the place of another that does the same, because nobody needs aligners and braces", () => {
    expect(pick(all, [], "ALIGNERS")).toEqual(["ALIGNERS"]);
    expect(pick(all, ["ALIGNERS"], "BRACES")).toEqual(["BRACES"]);
    expect(pick(all, ["ALIGNERS"], "ALIGNERS")).toEqual([]);
  });

  it("keeps one that still adds something of its own", () => {
    expect(pick(all, ["CLEAN"], "WHITEN_HOME")).toEqual(["CLEAN", "WHITEN_HOME"]);
    expect(pick([crooked, yellow], ["CLEAN"], "WHITEN_HOME")).toEqual(["WHITEN_HOME"]);
  });
});

describe("what it costs for this mouth", () => {
  const treatment = (code: string, unit: string, low: number | null = 1000) => ({ code, unit, low, high: low && low * 2 }) as Treatment;
  const scan = (code: string, ...teeth: number[][]) =>
    ({
      deductions: teeth.map((_, i) => taken("spacing", 1, { [code]: 0 }, i)),
      findings: { observations: teeth.map((t) => ({ teeth: t })) },
    }) as unknown as Scan;

  it("counts a price per tooth for every tooth in the notes, once", () => {
    expect(costFor(treatment("BONDING", "tooth"), scan("BONDING", [11, 21], [21]))).toEqual({ low: 2000, high: 4000, of: "2 teeth" });
    expect(costFor(treatment("CROWN", "tooth"), scan("CROWN", [36]))).toEqual({ low: 1000, high: 2000, of: "1 tooth" });
  });
  it("puts porcelain and resin only on teeth that show", () => {
    expect(costFor(treatment("VENEER", "tooth"), scan("VENEER", [14, 15, 16, 17, 11]))).toMatchObject({ of: "2 teeth" });
  });
  it("says what it doesn't know instead of guessing", () => {
    expect(costFor(treatment("BONDING", "tooth"), scan("BONDING", []))).toEqual({ low: 1000, high: 2000, of: "a tooth" });
    expect(costFor(treatment("SRP", "quadrant"), scan("SRP", [11]))).toEqual({ low: 1000, high: 8000, of: "1 to 4 quarters of the mouth" });
    expect(costFor(treatment("ALIGNERS", "course", null), scan("ALIGNERS", [11]))).toBeNull();
  });
});
