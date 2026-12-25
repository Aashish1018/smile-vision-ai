import { describe, expect, it } from "vitest";
import type { PlanDraft, PlanStep, Scan, Treatment } from "@/lib/api";
import { addStep, amount, changeStep, costOf, isEdited, menuFor, money, removeStep, totalOf } from "./edit";

const treatment = (code: string, phase: number, low: number | null = 1000, high: number | null = 2000) => ({ code, phase, low, high }) as Treatment;
const CATALOG = [
  treatment("EXAM", 0, 500, 1000),
  treatment("CLEAN", 1, 1800, 3300),
  treatment("WHITEN_HOME", 4, 6000, 9000),
  treatment("BONDING", 5, 5000, 8000),
  treatment("VENEER", 5, 9000, 18000),
  treatment("IMPLANT", 5, null, null),
];
const find = (code: string) => CATALOG.find((t) => t.code === code)!;
const step = (code: string, quantity = 1): PlanStep => ({ code, quantity, rationale: `Why ${code}`, citations: [1] });
const draft: PlanDraft = { steps: [step("EXAM"), step("CLEAN"), step("BONDING", 2)], alternatives: [step("VENEER", 2)], patient_summary: "First a cleaning." };
const codes = (d: PlanDraft) => d.steps.map((s) => s.code);

describe("changing a draft", () => {
  it("puts a new step where it belongs, and says who added it", () => {
    const now = addStep(draft, find("WHITEN_HOME"), CATALOG, draft);
    expect(codes(now)).toEqual(["EXAM", "CLEAN", "WHITEN_HOME", "BONDING"]);
    expect(now.steps[2]).toEqual({ code: "WHITEN_HOME", quantity: 1, rationale: "Added by your dentist", citations: [] });
  });

  it("keeps the AI's reason and sources for something it had thought of", () => {
    const now = addStep(draft, find("VENEER"), CATALOG, draft);
    expect(codes(now)).toEqual(["EXAM", "CLEAN", "BONDING", "VENEER"]);
    expect(now.steps[3]).toEqual(step("VENEER", 2));
    expect(now.alternatives).toEqual([]);
    expect(isEdited(removeStep(now, "VENEER", draft), draft)).toBe(false);

    const without = removeStep(draft, "CLEAN", draft);
    expect(codes(without)).toEqual(["EXAM", "BONDING"]);
    expect(isEdited(without, draft)).toBe(true);
    expect(addStep(without, find("CLEAN"), CATALOG, draft)).toEqual(draft);
  });

  it("changes one step and leaves the others alone", () => {
    const now = changeStep(draft, "BONDING", { quantity: 3 });
    expect(now.steps.map((s) => s.quantity)).toEqual([1, 1, 3]);
    expect(draft.steps[2].quantity).toBe(2);
  });
});

describe("what can be added", () => {
  const all = [
    { code: "EXAM", addresses: {} },
    { code: "CLEAN", addresses: { plaque_or_calculus: ["mild", "moderate"] } },
    { code: "WHITEN_HOME", addresses: { discoloration: ["mild", "moderate"] } },
    { code: "IMPLANT", addresses: { missing_tooth: ["moderate"] } },
    { code: "SPECIALIST_REFERRAL", addresses: { soft_tissue_lesion: ["marked"] } },
  ] as unknown as Treatment[];
  const scan = (level: string, ...seen: [string, number, string?][]) =>
    ({ triage: { level, reasons: [] }, findings: { observations: seen.map(([category, confidence, severity = "moderate"]) => ({ category, confidence, severity })) } }) as unknown as Scan;
  const menu = (s: Scan) => menuFor(s, all).map((t) => t.code);

  it("is what a note calls for, next to a check and a cleaning", () => {
    expect(menu(scan("routine", ["discoloration", 0.8]))).toEqual(["EXAM", "CLEAN", "WHITEN_HOME"]);
    expect(menu(scan("routine", ["discoloration", 0.8], ["missing_tooth", 0.4]))).not.toContain("IMPLANT"); // too unsure to act on
    expect(menu(scan("routine", ["discoloration", 0.8, "marked"]))).toEqual(["EXAM", "CLEAN"]); // more than whitening can do
  });

  it("is only the visit when that comes first", () => {
    expect(menu(scan("see_dentist", ["soft_tissue_lesion", 0.8], ["discoloration", 0.9]))).toEqual(["EXAM", "SPECIALIST_REFERRAL"]);
  });
});

describe("what it costs", () => {
  it("adds up the prices of this clinic, times how many", () => {
    expect(costOf(step("BONDING", 3), CATALOG)).toEqual([15000, 24000]);
    expect(totalOf(draft.steps, CATALOG)).toEqual([12300, 20300]);
    expect(money([12300, 145000], "INR")).toBe("₹12,300 to ₹1,45,000");
  });

  it("leaves out what the clinic has no price for, instead of guessing", () => {
    expect(costOf(step("IMPLANT"), CATALOG)).toBeNull();
    expect(totalOf([step("EXAM"), step("IMPLANT")], CATALOG)).toEqual([500, 1000]);
  });

  it("counts in words", () => {
    expect([amount(1, "tooth"), amount(2, "tooth"), amount(4, "quadrant"), amount(1, "visit"), amount(2, "course")]).toEqual(["1 tooth", "2 teeth", "4 quarters", "1 visit", "2 courses"]);
  });
});
