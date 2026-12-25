import { describe, expect, it } from "vitest";
import { intoLine, inWords, nameOf } from "./steps";

it("names teeth the way the patient would, not the picture", () => {
  expect([13, 21, 32, 43].map(nameOf)).toEqual(["upper right canine (13)", "upper left front tooth (21)", "lower left second tooth (32)", "lower right canine (43)"]);
});

it.each([
  [{ kind: "down", upper: true, teeth: [13], by: 2 }, "The upper right canine (13) comes down about 2 mm"],
  [{ kind: "up", upper: false, teeth: [32], by: 1.5 }, "The lower left second tooth (32) goes up about 1.5 mm"],
  [{ kind: "out", upper: true, teeth: [22], by: 1 }, "The upper left second tooth (22) comes out from behind its neighbour, by about 1 mm"],
  [{ kind: "upright", upper: true, teeth: [11], by: 10 }, "The upper right front tooth (11) straightens up by about 10 degrees"],
  [{ kind: "gap", upper: true, teeth: [11, 21], by: 2 }, "The gap of about 2 mm between the two upper front teeth (11 and 21) closes"],
  [{ kind: "gap", upper: true, teeth: [13, 12], by: 1.5 }, "The gap of about 1.5 mm between the upper right second tooth (12) and the canine (13) closes"],
  // Where it isn't clear which tooth is which, it doesn't name one.
  [{ kind: "down", upper: true, teeth: null, by: 2 }, "A tooth in the upper row comes down about 2 mm"],
  [{ kind: "gap", upper: false, teeth: null, by: 1 }, "A gap of about 1 mm in the lower row closes"],
] as const)("puts a step into plain words", (step, words) => {
  expect(inWords({ ...step, teeth: step.teeth && [...step.teeth] })).toBe(words);
});

describe("on the way into line", () => {
  const step = { kind: "down", upper: true, teeth: [13], by: 2 } as const;

  it("doesn't promise a change that isn't there", () => {
    expect(intoLine({ steps: [], unseen: [] })).toEqual({ lead: expect.stringContaining("already look straight"), steps: [], stays: undefined });
    expect(intoLine(null)).toEqual({ lead: expect.stringContaining("so we don't guess"), steps: [] });
  });

  it("names the teeth that it didn't see, instead of letting them pass as fine", () => {
    expect(intoLine({ steps: [], unseen: [23] }).stays).toBe("Not seen clearly in this photo, so nothing happens to the upper left canine (23)");
    expect(intoLine({ steps: [], unseen: [23, 42, 41] }).stays).toMatch(/^Not seen clearly in this photo, so nothing happens to the upper left canine \(23\), the lower right second tooth \(42\) or the lower right front tooth \(41\)$/);
  });

  it("doesn't go on forever", () => {
    expect(intoLine({ steps: Array.from({ length: 7 }, () => ({ ...step, teeth: [13] })), unseen: [] }).steps).toHaveLength(6);
    expect(intoLine({ steps: Array.from({ length: 7 }, () => ({ ...step, teeth: [13] })), unseen: [] }).steps.at(-1)).toBe("And 2 smaller moves");
  });
});
