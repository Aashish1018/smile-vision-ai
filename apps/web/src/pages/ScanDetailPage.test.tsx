import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { saveAiChoice } from "@/lib/ai";
import { useStage } from "@/stage/store";
import ScanDetailPage from "./ScanDetailPage";

/** jsdom can't run the network that finds teeth (src/teeth), nor draw a photo for it. */
const { examine } = vi.hoisted(() => ({ examine: vi.fn() }));
vi.mock("@/teeth", () => ({ examine }));
vi.mock("@/lib/photo", () => ({ upright: async () => "a picture" }));
const TEETH = { teeth: [13, 12, 11, 21, 22, 23].map((fdi) => ({ fdi, line: [[0, 0], [1, 0], [1, 1]] })), rows: [{ row: "upper", uneven: 5, off: [] }], facts: [] };

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const SCAN = {
  id: "s1", clinic: "a", created_at: "2026-11-19T10:00:00Z", preview_available: true, share_token: null, plan: null,
  model_meta: { looked: { provider: "google", model: "gemini-3.8-flash" } },
  triage: { level: "routine", reasons: [] },
  scores: { overall: 8, color: 8.5, alignment: 10, spacing: 10, tooth_integrity: 9.5, gum_health: 10 },
  deductions: [],
  findings: {
    image_quality: "good", teeth_visible: true, quality_issues: [], summary: "A yellow tint.",
    observations: [{ category: "discoloration", teeth: [11, 21], location: "upper front teeth", severity: "mild", confidence: 0.7, evidence: "A yellow tint." }],
  },
};

let scan: object;
/** What the server says when it's asked to look again. */
let second: (init: RequestInit) => Response | Promise<Response>;
const events = (...all: [string, unknown][]) =>
  new Response(all.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  examine.mockReset().mockResolvedValue(TEETH);
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/s1/look")) return second(init);
    if (url.endsWith("/api/models")) return json({ models: ["gemma", "terra"].map((id) => ({ id, name: id, thinks: true, inr: 0, inr_thinking: 0 })), start_with: null, here: true, prices_from: null });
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
    expect(screen.getByRole("heading", { name: "8 out of 10" })).toBeInTheDocument();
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
    expect(screen.queryByText(/out of 10/)).not.toBeInTheDocument();
    // Not even as something to ask about.
    expect(screen.getByRole("button", { name: "When can't it wait?" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /whitening|bonding|veneers|aligners/i })).not.toBeInTheDocument();
    expect(useStage.getState().serious).toBe(true);
  });
});

describe("a photo that was looked at before", () => {
  it("can be looked at again, and is measured on this device if it never was", async () => {
    scan = SCAN;
    let sent: unknown;
    second = ({ body }) => {
      sent = JSON.parse(body as string);
      return events(["scan", { ...SCAN, teeth: TEETH }]);
    };
    await open();
    expect(screen.queryByRole("heading", { name: /teeth in sight/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByRole("heading", { name: "6 teeth in sight" }, { timeout: 2000 })).toBeInTheDocument();
    expect(sent).toEqual({ teeth: TEETH });

    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByRole("heading", { name: "6 teeth in sight" }, { timeout: 2000 })).toBeInTheDocument();
    expect(sent).toEqual({});
    expect(examine).toHaveBeenCalledTimes(1);
  });

  it("says which AI that was, and lets another one look", async () => {
    scan = { ...SCAN, teeth: TEETH };
    let headers: Headers | undefined;
    second = (init) => {
      headers = new Headers(init.headers);
      return events(["scan", scan]);
    };
    await open();
    expect(screen.getByText(/looked at by gemini-3.8-flash$/)).toBeInTheDocument();
    act(() => saveAiChoice({ provider: "openai", model: "terra", think: true }));
    expect(screen.getByRole("button", { name: "Look again" })).toBeDisabled(); // no key yet
    act(() => saveAiChoice({ provider: "openai", model: "terra", key: "sk-mine", think: true }));
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    await waitFor(() => expect(headers?.get("X-AI-Model")).toBe("terra"));
    expect([headers!.get("X-AI-Key"), headers!.get("X-AI-Think")]).toEqual(["sk-mine", "1"]);
  });

  it("says why when that didn't work, and keeps what it had", async () => {
    scan = { ...SCAN, teeth: TEETH };
    second = () => events(["error", { code: "rate_limited", message: "Too many requests. Please wait a minute." }]);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Please wait a minute");
    expect(screen.getByRole("heading", { name: "8 out of 10" })).toBeInTheDocument();
  });

  it("stays as it is once there's a plan, or when a dentist should look first", async () => {
    const plan = { id: "p1", status: "pending_review", draft: { summary: "One step.", steps: [] }, evidence: [], reviews: [] };
    for (scan of [{ ...SCAN, teeth: TEETH, plan }, { ...SCAN, triage: { level: "see_dentist", reasons: ["A patch."] } }]) {
      await open();
      expect(screen.getByRole("button", { name: /Print/ })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Look again" })).not.toBeInTheDocument();
      cleanup();
    }
  });
});

describe("a photo that nobody has looked at", () => {
  const canine = { category: "misalignment", teeth: [13], location: "upper right canine (13)", severity: "moderate", confidence: 0.9, evidence: "It stands about 2 mm higher.", measured: true };
  const UNSEEN = {
    ...SCAN, preview_available: false, scores: null, findings: { ...SCAN.findings, summary: "One tooth is out of line.", observations: [canine] },
    triage: { level: "unseen", reasons: ["Nobody has looked at the gums, the colour or for spots yet."] },
  };

  it("shows what was measured, and no score, plan or treatment", async () => {
    scan = UNSEEN;
    await open();
    expect(screen.getByRole("heading", { level: 1, name: "The AI didn't answer" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What we measured without it" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Crooked teeth/ })).toHaveTextContent("It stands about 2 mm higher");
    expect(screen.queryByRole("button", { name: "Draft my plan" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See every option" })).not.toBeInTheDocument();
    expect(screen.queryByText(/out of 10/)).not.toBeInTheDocument();
  });

  it("can be looked at again without sending it again", async () => {
    scan = UNSEEN;
    second = () => events(["stage", { stage: "screening" }], ["scan", SCAN]);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByRole("heading", { name: "8 out of 10" }, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByText(/no need for a new one/)).not.toBeInTheDocument();
  });

  it("stays as it was when that doesn't work either, or when you'd rather not wait", async () => {
    scan = UNSEEN;
    second = () => events(["error", { code: "rate_limited", message: "Too many requests. Please wait a minute." }]);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByText(/Please wait a minute/)).toBeInTheDocument();

    second = ({ signal }) => new Promise((_, fail) => signal!.addEventListener("abort", () => fail(new DOMException("Aborted", "AbortError"))));
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await screen.findByRole("heading", { level: 1, name: "The AI didn't answer" })).toBeInTheDocument();
    expect(screen.queryByText(/Please wait a minute/)).not.toBeInTheDocument();
  });
});
