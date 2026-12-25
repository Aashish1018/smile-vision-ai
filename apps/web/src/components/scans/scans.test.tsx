import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Scan } from "@/lib/api";
import ScansPage from "@/pages/ScansPage";
import { actOf, notesOf, useStage } from "@/stage/store";
import { inShort, summary } from "./trend";

const day = (n: number) => new Date(new Date().getFullYear(), 5, n, 12).toISOString();
const score = (overall: number, color = overall) => ({ color, alignment: 9, spacing: 9, tooth_integrity: 9, gum_health: 9, overall });

function scan(id: string, over: Partial<Scan> = {}): Scan {
  return {
    id, clinic: "a", created_at: day(1), preview_available: false, plan: null, share_token: null, deductions: [], model_meta: {},
    findings: {
      image_quality: "good", teeth_visible: true, quality_issues: [], summary: "",
      observations: [{ category: "spacing", severity: "mild", confidence: 0.7, location: "upper front teeth", evidence: "Gap.", teeth: [11, 21] }],
    },
    triage: { level: "routine", reasons: [] }, scores: score(8), ...over,
  } as Scan;
}
const dentist = { triage: { level: "see_dentist", reasons: ["Possible decay."] } } as Partial<Scan>;
const retake = { triage: { level: "retake", reasons: ["Too dark"] }, scores: null } as Partial<Scan>;
const unseen = { triage: { level: "unseen", reasons: ["Nobody has looked."] }, scores: null } as Partial<Scan>;

describe("summary", () => {
  it("compares the last two scans that have a score", () => {
    const { lines, lead } = summary([scan("c", { created_at: day(20), scores: score(8.5, 9.5) }), scan("b", retake), scan("a", { created_at: day(3), scores: score(6, 6.5) })]);
    expect(lines).toEqual(["2.5 points up"]);
    expect(lead).toMatch(/^Since .*3.*, colour moving the most\./);
  });
  it("doesn't make a story out of half a point", () => {
    expect(summary([scan("b", { scores: score(7.5) }), scan("a")]).lines).toEqual(["About the same"]);
    expect(summary([scan("b", { scores: score(6) }), scan("a")]).lines).toEqual(["Two points down"]);
  });
  it("puts a dentist before any numbers", () => {
    expect(summary([scan("b", dentist), scan("a")]).lines).toEqual(["See a dentist first"]);
  });
  it.each([retake, unseen])("isn't talked out of it by a newer photo that says nothing", (newer) => {
    expect(summary([scan("c", newer), scan("b", dentist), scan("a")]).lines).toEqual(["See a dentist first"]);
  });
  it("has something to say with one scan, or none that could be scored", () => {
    expect(summary([scan("a")]).lines).toEqual(["One scan so far"]);
    expect(summary([scan("a", retake)]).lines).toEqual(["Let's try", "another photo"]);
    expect(summary([scan("a", unseen)]).lines).toEqual(["Nobody has looked", "at it yet"]);
  });
  it("doesn't compare two people whose smiles were borrowed", () => {
    const of = (example: string, overall: number) => scan("a", { model_meta: { example }, scores: score(overall) });
    expect(summary([of("gap", 4.5), of("coffee", 7.5)])).toEqual({ lines: ["Two scans so far"], lead: expect.stringContaining("different people") });
    expect(summary([of("gap", 4.5), of("coffee", 7.5), of("gap", 4.5)]).lines).toEqual(["About the same"]);
  });
  it("names a scan in a few words", () => {
    const all = [scan("a"), scan("a", dentist), scan("a", retake), scan("a", unseen)];
    expect(all.map(inShort)).toEqual(["One note", "See a dentist first", "Photo wasn't clear", "Not looked at yet"]);
  });
});

describe("ScansPage", () => {
  afterEach(() => vi.unstubAllGlobals());
  const open = (scans: Scan[]) => {
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/image/")) return new Response("", { status: 404 });
      const body = url.endsWith("/dev-login") ? { access_token: "t" } : url.endsWith("/clinics") ? [{ slug: "a", name: "Clinic A", currency: "INR" }] : scans;
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    });
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ScansPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it("leads to the scan that a dentist should see, even when a newer photo says nothing", async () => {
    open([scan("asleep", unseen), scan("urgent", dentist)]);
    expect(await screen.findByRole("link", { name: "See why" })).toHaveAttribute("href", "/app/scans/urgent");
    expect(useStage.getState().serious).toBe(true);
  });

  it("leads back to the photo that nobody has looked at yet", async () => {
    open([scan("asleep", unseen), scan("old")]);
    expect(await screen.findByRole("link", { name: "Open the scan" })).toHaveAttribute("href", "/app/scans/asleep");
  });

  it("makes a column of every scored scan, oldest first, and shows a scan's notes while you point at it", async () => {
    open([scan("new", { created_at: day(20), scores: score(8.5) }), scan("dark", retake), scan("old", { created_at: day(3) })]);
    const list = await screen.findByRole("list");
    expect(within(list).getAllByRole("link")).toHaveLength(3);
    fireEvent.focus(within(list).getAllByRole("link")[2]);
    expect(actOf(useStage.getState())).toBe("map");
    expect(notesOf(useStage.getState())[0]).toMatchObject({ title: "A gap", teeth: [11, 21] });
    fireEvent.pointerLeave(list);
    expect(actOf(useStage.getState())).toBe("chart");

    const table = screen.getByRole("table");
    expect(within(table).getByRole("row", { name: /Colour 8 8.5 \+0.5/ })).toBeInTheDocument();
  });

  it("starts from nothing", async () => {
    open([]);
    expect(await screen.findByRole("heading", { name: "No scans yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Take the first photo" })).toHaveAttribute("href", "/app/scan");
  });
});
