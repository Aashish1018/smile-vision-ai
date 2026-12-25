import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useStage } from "@/stage/store";
import ScanDetailPage from "./ScanDetailPage";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const SCAN = {
  id: "s1", clinic: "a", created_at: "2026-11-19T10:00:00Z", preview_available: true, share_token: null, plan: null,
  triage: { level: "routine", reasons: [] },
  scores: { overall: 91, color: 82, alignment: 100, spacing: 100, tooth_integrity: 94, gum_health: 100 },
  deductions: [],
  findings: {
    image_quality: "good", teeth_visible: true, quality_issues: [], summary: "A yellow tint.",
    observations: [{ category: "discoloration", teeth: [11, 21], location: "upper front teeth", severity: "mild", confidence: 0.7, evidence: "A yellow tint." }],
  },
};

let scan: object;
beforeEach(() => {
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }]);
    if (url.includes("/image/")) return new Response(new Blob(["photo"]));
    return json(url.includes("/api/scans/") ? scan : { access_token: "t" });
  });
});
afterEach(() => vi.unstubAllGlobals());

const open = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/app/scans/s1"]}>
        <Routes>
          <Route path="/app/scans/:id" element={<ScanDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
};

describe("ScanDetailPage", () => {
  it("offers a plan and every option for a routine photo", async () => {
    scan = SCAN;
    await open();
    expect(screen.getByRole("heading", { name: "91 out of 100" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Draft my plan" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See every option" })).toHaveAttribute("href", "/app/solutions?scan=s1");
    expect(screen.getByRole("button", { name: "How long does whitening last?" })).toBeInTheDocument();
    expect(useStage.getState().serious).toBe(false);
  });

  it("offers only the visit when a dentist should look first", async () => {
    scan = { ...SCAN, preview_available: false, scores: null, triage: { level: "see_dentist", reasons: ["Possible soft-tissue change (tongue)."] } };
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent("Possible soft-tissue change (tongue)");
    expect(screen.getByText(/looked at in person first/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The visit comes first" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask for an examination" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See every option" })).not.toBeInTheDocument();
    expect(screen.queryByText(/out of 100/)).not.toBeInTheDocument();
    // Not even as something to ask about.
    expect(screen.getByRole("button", { name: "When can't it wait?" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /whitening|bonding|veneers|aligners/i })).not.toBeInTheDocument();
    expect(useStage.getState().serious).toBe(true);
  });
});
