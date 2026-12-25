import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Metrics, Plan, PlanDraft, Scan, SharedScan } from "@/lib/api";
import { parseSSE } from "@/lib/sse";
import { MOUTHS, photoOf, QUESTIONS } from ".";
import edits from "./edits.json";
import recorded from "./recorded.json";
import { answer, PACE } from "./server";

const patient = "patient:";
const dentist = (clinic = "demo-andheri") => `dentist:${clinic}`;

async function ask<T>(who: string, method: string, path: string, body?: unknown): Promise<{ status: number; said: T }> {
  const res = await answer(path, { method, headers: { Authorization: `Bearer ${who}` }, body: body instanceof FormData ? body : JSON.stringify(body) });
  return { status: res.status, said: (res.status === 204 ? undefined : await res.json()) as T };
}

async function events(path: string, body: FormData | object, signal?: AbortSignal) {
  const res = await answer(path, { method: "POST", headers: { Authorization: `Bearer ${patient}` }, body: body instanceof FormData ? body : JSON.stringify(body), signal });
  const all: [string, unknown][] = [];
  for await (const { event, data } of parseSSE(res.body!)) all.push([event, JSON.parse(data)]);
  return all;
}

const photo = (name: string, clinic = "demo-andheri") => {
  const form = new FormData();
  form.append("image", new File([], `${name}.webp`));
  form.append("clinic", clinic);
  return form;
};
const screen = async (mouth: string, clinic?: string) => (await events("/api/scans", photo(mouth, clinic))).at(-1)![1] as Scan;
const withPlan = async (mouth: string, clinic?: string) => {
  const scan = await screen(mouth, clinic);
  return { scan, plan: (await ask<Plan>(patient, "POST", `/api/scans/${scan.id}/plan`)).said };
};
const review = (plan: Plan, body: object, clinic?: string) => ask<Plan>(dentist(clinic), "POST", `/api/clinic/plans/${plan.id}/review`, body);

beforeEach(() => {
  localStorage.clear();
  for (const step of Object.keys(PACE) as (keyof typeof PACE)[]) PACE[step] = 0;
});

describe("the stand-in follows the server's rules for a dentist's changes", () => {
  it.each(edits)("$about", async ({ mouth, clinic, draft, plan: expected, cites, refused }) => {
    const { plan } = await withPlan(mouth, clinic);
    const { status, said } = await review(plan, { action: "approve", notes: null, draft: draft as PlanDraft }, clinic);
    if (refused) {
      expect(status).toBe(400);
      expect(said).toEqual({ error: { code: "bad_request", message: refused } });
      // A refused change leaves the plan open for another try.
      expect((await review(plan, { action: "approve", notes: null }, clinic)).status).toBe(200);
      return;
    }
    expect(said).toMatchObject(expected!);
    expect(said.edited).toBe(true);
    const cited = new Set([...said.draft!.steps, ...said.draft!.alternatives!].flatMap((s) => s.citations));
    expect(Object.fromEntries(said.evidence.filter((e) => cited.has(e.n)).map((e) => [e.n, e.chunk_id]))).toEqual(cites);
  });

  it("knows what a claim is in Safari before 16.4 too, which can't read a lookbehind", () => {
    expect(recorded.wording.claim).not.toMatch(/\(\?<[=!]/);
  });

  it("knows every mouth, question and photo that the page offers", () => {
    expect(MOUTHS.map((m) => m.name).sort()).toEqual(Object.keys(recorded.mouths).sort());
    for (const { name } of MOUTHS) {
      expect(photoOf(name)).toBeTruthy();
      expect(Boolean(photoOf(`${name}-brighter`))).toBe(recorded.mouths[name as "coffee"].scan.preview_available);
    }
    expect(QUESTIONS.filter((q) => q.serious).length).toBeGreaterThan(1);
  });
});

describe("a visit", () => {
  it("goes through the same steps as on the server, and skips the preview when a dentist comes first", async () => {
    const stages = async (mouth: string) => (await events("/api/scans", photo(mouth))).flatMap(([event, data]) => (event === "stage" ? (data as { stage: string }).stage : []));
    expect(await stages("coffee")).toEqual(["normalizing", "screening", "scoring", "preview", "saving"]);
    expect(await stages("urgent")).toEqual(["normalizing", "screening", "scoring", "saving"]);
  });

  it("is only yours, and lands on the desk of the clinic you chose", async () => {
    const { scan, plan } = await withPlan("coffee", "demo-bandra");
    expect((await ask<Scan[]>(patient, "GET", "/api/scans")).said.map((s) => s.id)).toEqual([scan.id]);
    const desk = async (clinic: string) => (await ask<Scan[]>(dentist(clinic), "GET", "/api/clinic/reviews")).said.map((s) => s.id);
    expect((await desk("demo-bandra")).at(-1)).toBe(scan.id); // after those that have waited longer
    expect(await desk("demo-andheri")).not.toContain(scan.id);
    expect((await review(plan, { action: "approve" }, "demo-andheri")).status).toBe(404);
    expect((await ask(patient, "POST", `/api/clinic/plans/${plan.id}/review`, { action: "approve" })).status).toBe(404);
  });

  it("starts with other people's plans on the desk, which aren't among your scans", async () => {
    expect((await ask<Scan[]>(patient, "GET", "/api/scans")).said).toEqual([]);
    const { said: waiting } = await ask<Scan[]>(dentist(), "GET", "/api/clinic/reviews");
    expect(waiting.map((s) => s.triage.level).sort()).toEqual(["routine", "see_dentist"]);
    expect((await ask(patient, "GET", `/api/scans/${waiting[0].id}`)).status).toBe(404);
    // They don't come back once they're stamped.
    for (const { plan } of waiting) expect((await review(plan!, { action: "approve" })).status).toBe(200);
    expect((await ask<Scan[]>(dentist(), "GET", "/api/clinic/reviews")).said).toEqual([]);
  });

  it("can be stamped once, and counts in the clinic's numbers", async () => {
    const { plan } = await withPlan("gap");
    expect((await review(plan, { action: "reject", notes: "Come in first, please" })).said).toMatchObject({ status: "rejected", edited: false, review_notes: "Come in first, please" });
    expect((await review(plan, { action: "approve" })).status).toBe(409);
    const { said } = await ask<Metrics>(dentist(), "GET", "/api/clinic/metrics");
    expect(said).toMatchObject({ llm: [], triage: { routine: 2, see_dentist: 1 }, plans: { rejected: 1, pending_review: 1, escalated: 1 }, plans_edited: 0 });
    expect(said.preview_rate).toBeCloseTo(2 / 3);
  });

  it("is shared with a yes only, without the notes, until it's switched off", async () => {
    const { id } = await screen("coffee");
    const put = (enabled: boolean, consent: boolean) => ask<Scan>(patient, "PUT", `/api/scans/${id}/share`, { enabled, consent });
    expect((await put(true, false)).status).toBe(400);
    const token = (await put(true, true)).said.share_token!;
    const { said } = await ask<SharedScan>("", "GET", `/api/public/share/${token}`);
    expect(Object.keys(said).sort()).toEqual(["clinic_name", "created_at", "scores"]);
    await put(false, false);
    expect((await ask("", "GET", `/api/public/share/${token}`)).status).toBe(404);
  });

  it("has nothing to share, no score and no prices when a dentist comes first", async () => {
    const { scan, plan } = await withPlan("urgent");
    expect(scan).toMatchObject({ scores: null, preview_available: false });
    expect(plan).toMatchObject({ status: "escalated", estimate: null });
    expect((await ask(patient, "PUT", `/api/scans/${scan.id}/share`, { enabled: true, consent: true })).status).toBe(400);
    expect((await ask(patient, "GET", `/api/scans/${scan.id}/image/preview`)).status).toBe(404);
  });

  it("is gone when you delete it", async () => {
    const { id } = await screen("coffee");
    expect((await ask(patient, "DELETE", `/api/scans/${id}`)).status).toBe(204);
    expect((await ask(patient, "GET", `/api/scans/${id}`)).status).toBe(404);
  });

  it("still works in a browser that keeps nothing", async () => {
    const blocked = (["getItem", "setItem"] as const).map((what) =>
      vi.spyOn(Storage.prototype, what).mockImplementation(() => {
        throw new DOMException("Blocked", "SecurityError");
      }),
    );
    const { id } = await screen("coffee");
    expect((await ask<Scan>(patient, "GET", `/api/scans/${id}`)).said.id).toBe(id);
    blocked.forEach((b) => b.mockRestore());
    // Once it does keep things, that's where they are.
    await ask(patient, "DELETE", `/api/scans/${id}`);
    expect(localStorage.getItem("smileos.example.1")).not.toContain(id);
  });

  it("never looks at a photo that isn't one of ours", async () => {
    expect(await events("/api/scans", photo("IMG_4021"))).toEqual([["error", expect.objectContaining({ code: "bad_request" })]]);
    expect((await ask<Scan[]>(patient, "GET", "/api/scans")).said).toEqual([]);
  });

  it("stops the moment you do", async () => {
    PACE.screening = 60_000;
    const stop = new AbortController();
    const running = events("/api/scans", photo("coffee"), stop.signal);
    setTimeout(() => stop.abort(), 20);
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
    expect((await ask<Scan[]>(patient, "GET", "/api/scans")).said).toEqual([]);
  });
});

describe("a question", () => {
  it("is answered with a passage of the library and its source", async () => {
    const all = await events("/api/chat", { question: "Is bonding reversible?", history: [] });
    expect(all[0]).toEqual(["citations", [expect.objectContaining({ n: 1, chunk_id: "dental-bonding#who-it-suits" })]]);
    const text = all.slice(1).map(([, word]) => word).join("");
    expect(text).toContain("usually reversible option");
    expect(text).toMatch(/\[1\]$/);
    expect(text).not.toContain("*");
  });

  it("of your own isn't guessed at", async () => {
    const all = await events("/api/chat", { question: "Do I have caries?", history: [] });
    expect(all).toEqual([["token", expect.stringContaining("no AI")]]);
  });
});
