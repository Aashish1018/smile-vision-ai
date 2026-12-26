import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Prose } from "@/components/Prose";
import type { Observation, Scan, Treatment } from "@/lib/api";
import { SHOWS, stepAt, teethFor } from "@/stage/fixes";
import { Kinds } from "./FixGroup";
import { inWords, priceOf, solutionLines, sortOut, type Group } from "./options";

const treatment = (code: string, addresses: Observation["category"][], over: Partial<Treatment> = {}): Treatment => ({
  code, name: code, addresses: Object.fromEntries(addresses.map((c) => [c, ["mild", "moderate", "marked"]])), unit: "tooth", duration: "1 visit", requires_exam: false, first: [], for_good: null, afterwards: null, phase: 1, article: "a", low: 1000, high: 2000, kinds: [], ...over,
});
/** Gentlest first, as the API lists them. */
const CATALOG = [
  treatment("EXAM", []),
  treatment("SPECIALIST_REFERRAL", ["soft_tissue_lesion"]),
  treatment("CLEAN", ["discoloration", "plaque_or_calculus"], { name: "Professional cleaning (scale and polish)" }),
  treatment("WHITEN_HOME", ["discoloration"]),
  treatment("BONDING", ["chipped_or_worn", "discoloration"]),
  treatment("VENEER", ["chipped_or_worn", "discoloration"]),
  treatment("IMPLANT", ["missing_tooth"], { name: "Implant with crown / screw" }),
];

function scanWith(seen: [Observation["category"], number[]?, Observation["severity"]?][], level = "routine"): Scan {
  const observations = seen.map(([category, teeth = [], severity = "moderate"]) => ({ category, teeth, severity, confidence: 0.7 }));
  return { findings: { observations }, triage: { level, reasons: [] } } as unknown as Scan;
}
const shape = (groups: Group[]) => groups.map((g) => [g.title, g.notes, g.options.map((o) => o.treatment.code)]);

describe("sorting the catalog", () => {
  it("only offers what's the right size", () => {
    const all: Treatment[] = [
      treatment("ALIGNERS", [], { addresses: { crowding: ["mild", "moderate"] } }),
      treatment("BRACES", ["crowding"]),
      treatment("VENEER", [], { addresses: { misalignment: ["mild"], crowding: [] } }),
    ];
    const offered = (severity: Observation["severity"]) => sortOut(all, scanWith([["crowding", [], severity]])).groups[0].options.map((o) => o.treatment.code);
    expect(offered("moderate")).toEqual(["ALIGNERS", "BRACES"]);
    expect(offered("marked")).toEqual(["BRACES"]);
    // Several notes of a kind: the most serious one decides.
    const both = sortOut(all, scanWith([["crowding", [], "mild"], ["crowding", [], "marked"]]));
    expect(shape(both.groups)).toEqual([["Crowded teeth", [1, 2], ["BRACES"]]]);
  });

  it("puts what helps under each kind of note, on the teeth that the note is about", () => {
    const { groups, rest } = sortOut(CATALOG, scanWith([["discoloration", [11, 21]], ["chipped_or_worn", [12]], ["discoloration", [31]]]));
    expect(shape(groups)).toEqual([
      ["Discoloration", [1, 3], ["CLEAN", "WHITEN_HOME", "BONDING", "VENEER"]],
      ["Chipped or worn", [2], ["BONDING", "VENEER"]],
    ]);
    const [, chipped] = groups;
    expect(chipped.options[0].fix).toEqual({ key: "chipped_or_worn:BONDING", code: "BONDING", name: "BONDING", teeth: [12] });
    expect(shape(rest)).toEqual([["Everything else", [], ["EXAM", "IMPLANT"]]]);
    expect(solutionLines(scanWith([["discoloration"], ["chipped_or_worn"]]), groups)).toEqual(["Two notes,", "four ways to help"]);
  });

  it("goes by what people come in for when there's no photo, and mentions no specialist", () => {
    const { groups, rest } = sortOut(CATALOG);
    expect(shape(groups)).toEqual([
      ["Checked and clean", [], ["EXAM", "CLEAN"]],
      ["A brighter shade", [], ["WHITEN_HOME"]],
      ["A better shape", [], ["BONDING", "VENEER"]],
      ["A gap filled", [], ["IMPLANT"]],
    ]);
    expect(rest).toEqual([]);
    expect(shape(sortOut(CATALOG, scanWith([])).groups)).toEqual(shape(groups));
  });

  it("only offers the visit when a photo needs a dentist, and holds back the rest", () => {
    const tongue = sortOut(CATALOG, scanWith([["soft_tissue_lesion"], ["discoloration"]], "see_dentist"));
    expect(shape(tongue.groups)).toEqual([["First of all", [], ["EXAM", "SPECIALIST_REFERRAL"]]]);
    expect(tongue.rest.flatMap((g) => g.options.map((o) => o.treatment.code))).toEqual(["CLEAN", "WHITEN_HOME", "BONDING", "VENEER", "IMPLANT"]);
    const decay = sortOut(CATALOG, scanWith([["visible_decay"]], "see_dentist"));
    expect(shape(decay.groups)).toEqual([["First of all", [], ["EXAM"]]]);
  });
});

describe("the words in a row", () => {
  it("keeps names to one line, and says durations and prices the way people do", () => {
    const names = sortOut(CATALOG).groups.flatMap((g) => g.options.map((o) => o.fix.name));
    expect(names).toContain("Professional cleaning");
    expect(names).toContain("Implant with crown");
    expect(inWords("2-3 visits over 2-4 weeks")).toBe("2 to 3 visits over 2 to 4 weeks");
    expect(inWords("as soon as possible")).toBe("As soon as possible");
    expect(priceOf(treatment("SRP", [], { unit: "quadrant", low: 60000, high: 145000 }), "INR")).toEqual({
      range: "₹60,000 to ₹1,45,000", per: "a quarter of the mouth",
    });
    const kinds = [{ name: "Porcelain on metal", low: 6000, high: 7000 }, { name: "Metal", low: 3300, high: 3900 }];
    expect(priceOf(treatment("CROWN", [], { low: 6000, high: 7000, kinds }), "INR")).toEqual({ range: "₹6,000 to ₹7,000", per: "a tooth", kind: "Porcelain on metal" });
    render(<Kinds treatment={treatment("CROWN", [], { kinds })} currency="INR" />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Metal₹3,300 to ₹3,900", "Porcelain on metal₹6,000 to ₹7,000"]);
    expect(priceOf(treatment("SRP", [], { low: null, high: null }), "INR")).toBeNull();
  });

  it("shows an article's list as a list, even right after its first line", () => {
    render(<Prose text={"If any of these last **2 weeks**:\n- a sore\n- a lump\n\nMost turn out\nto be harmless."} />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["a sore", "a lump"]);
    expect(screen.getByText("Most turn out to be harmless.")).toBeInTheDocument();
    expect(screen.getByText("2 weeks").tagName).toBe("STRONG");
  });
});

describe("acting a treatment out", () => {
  it("picks teeth that suit it: the ones that show, one in the middle, or a gap with a tooth on either side", () => {
    expect(teethFor("VENEER", [16, 12, 11])).toEqual([12, 11]);
    expect(teethFor("BONDING", [16])).toEqual(SHOWS.BONDING.teeth);
    expect(teethFor("CROWN", [35, 36, 37])).toEqual([36]);
    expect(teethFor("BRIDGE", [27])).toEqual(SHOWS.BRIDGE.teeth);
    expect(teethFor("CLEAN", [32])).toHaveLength(6);
    expect(teethFor("CLEAN", [32]).every((fdi) => fdi > 30)).toBe(true);
    expect(teethFor("SOMETHING_NEW", [11])).toEqual([]);
  });

  it("has steps in order, inside the loop, and is done before it starts over", () => {
    for (const show of Object.values(SHOWS)) {
      const starts = show.steps.map(([at]) => at);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(starts[0]).toBe(0);
      expect(stepAt(show, show.done)).toBe(show.steps.length - 1);
      expect(show.done).toBeLessThan(show.length);
    }
  });
});
