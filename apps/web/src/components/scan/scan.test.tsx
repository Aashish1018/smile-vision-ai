import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { Plan } from "@/lib/api";
import { CarePlanCard } from "./CarePlanCard";
import { ChatPanel } from "./ChatPanel";

function sseResponse(events: [string, unknown][]) {
  const body = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/** Answers the client's anonymous session request, then everything else with `response`. */
function mockApi(response: Response) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) =>
      String(url).endsWith("/api/auth/visitor") ? Response.json({ access_token: "t", token_type: "bearer" }) : response,
    );
}

afterEach(() => vi.restoreAllMocks());

describe("ChatPanel", () => {
  it("streams tokens, shows only cited sources, and applies guardrail replacements", async () => {
    mockApi(
      sseResponse([
        ["citations", [
          { n: 1, title: "Teeth whitening", heading: "Timeline", url: "https://example.org/w" },
          { n: 2, title: "Veneers", heading: "Cost", url: null },
        ]],
        ["token", "You have "],
        ["token", "gingivitis [1]."],
        ["replace", "There may be signs worth checking for gingivitis [1]."],
        ["done", { grounded: true }],
      ]),
    );
    render(<ChatPanel scanId="s1" />);
    await userEvent.type(screen.getByLabelText("Your question"), "what is this?");
    await userEvent.click(screen.getByLabelText("Send"));

    await waitFor(() => expect(screen.getByText(/may be signs worth checking/)).toBeInTheDocument());
    expect(screen.queryByText(/You have gingivitis/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Teeth whitening › Timeline" })).toHaveAttribute("href", "https://example.org/w");
    expect(screen.queryByText(/Veneers › Cost/)).not.toBeInTheDocument();

    const [, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    expect(JSON.parse(init!.body as string)).toMatchObject({ question: "what is this?", scan_id: "s1", history: [] });
  });

  it("shows the server's error message", async () => {
    mockApi(sseResponse([["error", { code: "rate_limited", message: "Too many requests." }]]));
    render(<ChatPanel />);
    await userEvent.type(screen.getByLabelText("Your question"), "hello there");
    await userEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(screen.getByText("Too many requests.")).toBeInTheDocument());
  });
});

const plan: Plan = {
  id: "p1",
  scan_id: "s1",
  status: "pending_review",
  draft: {
    steps: [
      { code: "EXAM", quantity: 1, rationale: "Confirm in person.", citations: [1] },
      { code: "BONDING", quantity: 2, rationale: "Small chips.", citations: [2] },
    ],
    alternatives: [{ code: "VENEER", quantity: 2, rationale: "Longer lasting.", citations: [2] }],
    patient_summary: "Draft pending your dentist's review.",
  },
  estimate: {
    clinic: "Andheri demo clinic",
    currency: "INR",
    lines: [
      { code: "EXAM", name: "Comprehensive dental examination", quantity: 1, unit: "visit", low: 500, high: 1000 },
      { code: "BONDING", name: "Composite bonding", quantity: 2, unit: "tooth", low: 10000, high: 16000 },
    ],
    total_low: 10500,
    total_high: 17000,
    note: "Indicative only.",
  },
  evidence: [
    { n: 1, chunk_id: "a#1", title: "Prevention", heading: "Check-ups", text: "…", url: null },
    { n: 2, chunk_id: "b#1", title: "Composite bonding", heading: "What it is", text: "…", url: "https://example.org/b" },
    { n: 3, chunk_id: "c#1", title: "Crowns", heading: "Who it suits", text: "…", url: null },
  ],
  path: ["gate", "retrieve", "draft", "validate", "estimate"],
  review_notes: null,
  edited: false,
  updated_at: "2026-11-01T00:00:00Z",
};

describe("CarePlanCard", () => {
  it("renders ordered steps with citation anchors, alternatives and the cost range", async () => {
    mockApi(
      Response.json([
        { code: "EXAM", name: "Comprehensive dental examination", unit: "visit", duration: "1 visit" },
        { code: "BONDING", name: "Composite bonding", unit: "tooth", duration: "1 visit" },
        { code: "VENEER", name: "Porcelain veneer", unit: "tooth", duration: "2-3 visits", for_good: { text: "It is not reversible.", article: "porcelain-veneers" } },
      ]),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CarePlanCard plan={plan} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Porcelain veneer")).toBeInTheDocument(); // alternatives aren't priced but are named
    expect(screen.getByText("It is not reversible.")).toBeInTheDocument();
    expect(screen.getByText("Awaiting dentist review")).toBeInTheDocument();
    expect(screen.getByText("Composite bonding", { selector: "p" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "[2]" })[0]).toHaveAttribute("href", "#evidence-2");
    expect(screen.getByText("Alternatives to discuss")).toBeInTheDocument();
    expect(screen.getByText("Where this comes from (2)")).toBeInTheDocument(); // crowns were looked up, but nothing cites them
    expect(screen.queryByText(/Crowns/)).not.toBeInTheDocument();
    expect(screen.getByText(/₹10,500\s–\s₹17,000/)).toBeInTheDocument();
  });

  it("lists a treatment without a price instead of hiding it from the total", () => {
    mockApi(Response.json([]));
    const estimate = { ...plan.estimate!, unpriced: [{ code: "VENEER", name: "Porcelain veneer", quantity: 8 }] };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CarePlanCard plan={{ ...plan, estimate }} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("row", { name: /Porcelain veneer × 8 Price not listed/ })).toBeInTheDocument();
    expect(screen.getByText("Total without unlisted prices")).toBeInTheDocument();
    expect(screen.getByText(/real total will be higher/)).toBeInTheDocument();
  });
});
