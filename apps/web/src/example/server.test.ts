import { beforeEach, describe, expect, it } from "vitest";
import type { Clinic, Treatment } from "@/lib/api";
import { parseSSE } from "@/lib/sse";
import { answer, PACE } from "./server";

const get = async <T>(path: string) => (await (await answer(path)).json()) as T;

beforeEach(() => {
  PACE.word = 0;
});

describe("without a server", () => {
  it("has every clinic's prices, and none where no clinic is meant", async () => {
    const [clinic] = await get<Clinic[]>("/api/clinics");
    expect((await get<Treatment[]>(`/api/treatments?clinic=${clinic.slug}`)).find((t) => t.code === "CLEAN")!.low).toBeGreaterThan(0);
    expect((await get<Treatment[]>("/api/treatments")).every((t) => t.low === null && t.high === null)).toBe(true);
  });

  it("has no scans, and takes no photo", async () => {
    expect(await get("/api/scans")).toEqual([]);
    expect((await answer("/api/scans", { method: "POST", body: new FormData() })).status).toBe(404);
  });
});

describe("a question", () => {
  const ask = async (question: string) => {
    const res = await answer("/api/chat", { method: "POST", body: JSON.stringify({ question, history: [] }) });
    const all: [string, unknown][] = [];
    for await (const { event, data } of parseSSE(res.body!)) all.push([event, JSON.parse(data)]);
    return all;
  };

  it("is answered with a passage of the library and its source", async () => {
    const all = await ask("Is bonding reversible?");
    expect(all[0]).toEqual(["citations", [expect.objectContaining({ n: 1, chunk_id: "dental-bonding#who-it-suits" })]]);
    const text = all.slice(1).map(([, word]) => word).join("");
    expect(text).toContain("usually reversible option");
    expect(text).toMatch(/\[1\]$/);
  });

  it("of your own isn't guessed at", async () => {
    expect(await ask("Do I have caries?")).toEqual([["token", expect.stringContaining("no AI")]]);
  });
});
