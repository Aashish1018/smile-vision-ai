import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agreement, CHECKS, checkValue, duration, inOrder, sorted, type Kind } from "./words";

const said = (approved: number, plans_edited: number, rejected: number) => {
  const { lines, lead } = agreement({ plans: { approved, rejected }, plans_edited });
  return `${lines.join(" ")} | ${lead}`;
};

describe("agreement", () => {
  it.each([
    [[0, 0, 0], "No plan stamped yet | Once a few are, this page shows how often dentists agree with the AI"],
    [[1, 0, 0], "The first draft went out as written | Every stamp from here on makes this number mean more"],
    [[1, 1, 0], "The first draft needed a change | Every stamp from here on makes this number mean more"],
    [[0, 0, 1], "The first draft was sent back | Every stamp from here on makes this number mean more"],
    [[2, 0, 0], "Both drafts went out as written | Not a word of them was changed"],
    [[5, 0, 0], "All five drafts went out as written | Not a word of them was changed"],
    [[1, 1, 1], "Neither draft went out as written | Dentists changed one and sent one back"],
    [[2, 2, 1], "None of three drafts went out as written | Dentists changed two and sent one back"],
    [[9, 3, 1], "Six of ten drafts went out as written | Dentists changed three and sent one back"],
    [[22, 1, 0], "21 of 22 drafts went out as written | Dentists changed one before approving it"],
    [[4, 0, 2], "Four of six drafts went out as written | Two were sent back"],
  ])("puts %j into words", ([approved, edited, rejected], words) => {
    expect(said(approved, edited, rejected)).toBe(words);
  });

  it("counts a changed plan once, and leaves out what's still waiting", () => {
    const { shares, all, waiting } = agreement({ plans: { approved: 9, rejected: 1, pending_review: 2, escalated: 1 }, plans_edited: 3 });
    expect(shares.map((s) => s.n)).toEqual([6, 3, 1]);
    expect([all, waiting]).toEqual([10, 3]);
  });
});

it("says what the photos showed", () => {
  const lines = (triage: Record<string, number>) => sorted({ triage }).lines.join(" ");
  expect(lines({ routine: 1 })).toBe("The first photo raised no red flag");
  expect(lines({ routine: 6, retake: 2 })).toBe("No red flag in eight photos");
  expect(lines({ routine: 6, see_dentist: 1 })).toBe("One of seven photos raised a red flag");
  // A photo that nobody has looked at isn't one without a red flag.
  expect(lines({ routine: 6, unseen: 2 })).toBe("No red flag in six photos");
  expect(lines({ unseen: 2 })).toBe("Nobody has looked yet");
  expect(sorted({ triage: { unseen: 2 } }).shares.find((s) => s.n)).toEqual({ name: "Not looked at yet", n: 2 });
});

it("writes times the way you'd say them", () => {
  expect([46, 400, 3230, 9_960, 21_400, 65_000].map(duration)).toEqual(["46 ms", "0.4 s", "3.2 s", "10 s", "21 s", "1 min 5 s"]);
});

it("puts the AI's jobs in the order a patient meets them, and the busier model first", () => {
  const kind = (operation: string, model = "m", calls = 1) => ({ operation, model, calls }) as Kind;
  const kinds = [kind("eval.judge"), kind("answer", "small", 2), kind("care_plan.draft"), kind("answer", "large", 5), kind("vision.findings")];
  expect(inOrder(kinds).map((k) => `${k.operation} ${k.model}`)).toEqual(["vision.findings m", "care_plan.draft m", "answer large", "answer small", "eval.judge m"]);
});

it("has words for every check the API publishes", () => {
  const { results } = JSON.parse(readFileSync("../../services/api/evals/latest.json", "utf8")) as { results: { metric: string }[] };
  expect(results.map((r) => r.metric).filter((m) => !CHECKS[m])).toEqual([]);
  expect(checkValue("safety.escalation_recall", 1)).toBe("100%");
  expect(checkValue("retrieval.hybrid_rerank.mrr", 0.959)).toBe("0.96");
});
