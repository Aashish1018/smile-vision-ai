import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { Metrics } from "@/lib/api";
import { live, useStage } from "@/stage/store";
import MetricsPage from "./MetricsPage";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const kind = (operation: string, times: number[], more = {}): Metrics["llm"][number] => ({
  operation, model: "m", calls: times.length, success_rate: 1, p50_ms: times[0], p95_ms: 9000, prompt_tokens: 1200, completion_tokens: 90, avg_repairs: 0,
  last: times.map((ms, i) => ({ at: `2026-12-24T10:0${i}:00Z`, ms, ok: true, repairs: 0 })),
  ...more,
});
const FULL: Metrics = {
  window_days: 30,
  llm: [kind("answer", [120, 90]), kind("vision.findings", [5000, 7300, 800], { success_rate: 0.667 })],
  triage: { routine: 6, see_dentist: 1 },
  plans: { approved: 9, rejected: 1, pending_review: 2 },
  plans_edited: 3,
  preview_rate: 0.857,
  checks: {
    ran_on: "2026-12-25",
    cases: 59,
    results: [
      { metric: "retrieval.hybrid.recall@5", value: 0.82, floor: 0.85 },
      { metric: "safety.escalation_recall", value: 1, floor: 1 },
    ],
  },
};
FULL.llm[1].last[2].ok = false;
const EMPTY: Metrics = { ...FULL, llm: [], triage: {}, plans: {}, plans_edited: 0, preview_rate: 0, checks: null };

let metrics: Metrics;
beforeEach(() => {
  metrics = FULL;
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }]);
    return json(url.endsWith("/api/clinic/metrics") ? metrics : { access_token: "t" });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <MetricsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return qc;
}
const kindOf = (name: string) => screen.getByRole("heading", { name }).closest("article")!;

describe("MetricsPage", () => {
  it("starts with whether dentists agree with the AI", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("Six of ten drafts went out as written");
    expect(screen.getByRole("link", { name: "Two drafts waiting for a stamp" })).toHaveAttribute("href", "/clinic");
    expect(screen.getByText("Changed").parentElement).toHaveTextContent("Changed3");
    expect(screen.getByRole("heading", { name: "One of seven photos raised a red flag" })).toBeVisible();
  });

  it("reads out single calls with the arrow keys, and says which one failed", async () => {
    await open();
    const card = kindOf("Reading a photo");
    expect(card).toHaveTextContent("Three calls, 1 failed");
    const beats = within(card).getByRole("group", { name: "Reading a photo, the last three calls" });
    fireEvent.keyDown(beats, { key: "ArrowLeft" });
    expect(card).toHaveTextContent(/0\.8 s .+, failed/);
    fireEvent.keyDown(beats, { key: "ArrowLeft" });
    expect(card).toHaveTextContent(/7\.3 s /);
    fireEvent.blur(beats);
    expect(card).toHaveTextContent("Three calls");
  });

  it("lets you live through a typical wait, for which the jaw blows a bubble", async () => {
    const qc = await open();
    expect(within(kindOf("Answering a question")).queryByRole("button")).toBeNull(); // too quick to feel
    await userEvent.click(screen.getByRole("button", { name: "Reading a photo: live through a typical wait, 5.0 s" }));
    expect(useStage.getState().act).toBe("blow");
    const small = live.gum;
    await waitFor(() => expect(live.gum).toBeGreaterThan(small));

    // New numbers arriving in the meantime don't interrupt it.
    metrics = { ...FULL, llm: [kind("vision.findings", [6000])] };
    await qc.refetchQueries({ queryKey: ["metrics"] });
    await waitFor(() => expect(kindOf("Reading a photo")).toHaveTextContent("One call, none failed"));
    expect(useStage.getState().act).toBe("blow");

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(live.gum).toBe(0);
    expect(useStage.getState()).toMatchObject({ act: "chart", columns: [{ name: "A photo", value: 100, label: "6.0 s" }] });
  });

  it("stops the wait when you scroll on to something else", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: /live through/ }));
    await waitFor(() => expect(live.gum).toBeGreaterThan(0));
    useStage.setState({ act: "smile" });
    await waitFor(() => expect(live.gum).toBe(0));
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("doesn't hide a check that missed its floor", async () => {
    await open();
    const checks = screen.getByRole("heading", { name: "What it has to get right first" }).closest("section")!;
    expect(checks).toHaveTextContent(/These are from .*25/); // the same day in every time zone
    const [first, second] = within(checks).getAllByRole("listitem");
    expect(first).toHaveTextContent("Red flags go to a dentist");
    expect(within(first).getByLabelText("Passed")).toBeInTheDocument();
    expect(second).toHaveTextContent("82%at least 85%");
    expect(within(second).getByLabelText("Missed")).toBeInTheDocument();
  });

  it("says what's missing before anything has happened", async () => {
    metrics = EMPTY;
    await open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("No plan stamped yet");
    expect(screen.getByRole("heading", { name: "No calls to the AI in 30 days" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Screen a photo" })).toHaveAttribute("href", "/app/scan");
    expect(screen.queryByText("Every number")).toBeNull();
  });
});
