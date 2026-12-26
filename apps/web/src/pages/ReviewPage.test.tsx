import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { useStage } from "@/stage/store";
import ReviewPage from "./ReviewPage";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const treatment = (code: string, name: string, phase: number, unit: string, low: number, addresses: string[] = []) => ({
  code, name, phase, unit, addresses: Object.fromEntries(addresses.map((c) => [c, ["mild", "moderate", "marked"]])), low, high: low * 2, article: "a", duration: "1 visit", requires_exam: false, first: [], for_good: null, afterwards: null,
});
const TREATMENTS = [
  treatment("EXAM", "Dental examination", 0, "visit", 500),
  treatment("CLEAN", "Professional cleaning", 1, "visit", 1800, ["discoloration"]),
  treatment("WHITEN_HOME", "Home whitening", 4, "course", 6000, ["discoloration"]),
  treatment("BONDING", "Composite bonding", 5, "tooth", 5000, ["chipped_or_worn"]),
];
const step = (code: string) => ({ code, quantity: 1, rationale: `Why ${code}`, citations: [1] });
const observation = (category: string, teeth: number[]) => ({ category, teeth, location: "upper teeth", severity: "mild", confidence: 0.7, evidence: "Seen in the photo." });
const waiting = (id: string, day: string, level = "routine") => ({
  id, clinic: "a", created_at: `2026-11-${day}T10:00:00Z`, preview_available: false,
  triage: { level, reasons: level === "routine" ? [] : ["Possible decay (lower left) should be checked before cosmetic work."] },
  findings: { image_quality: "good", teeth_visible: true, summary: "", observations: [observation("discoloration", [11, 21]), observation("chipped_or_worn", [21])] },
  plan: {
    id: `plan-${id}`, scan_id: id, status: "pending_review", review_notes: null, edited: false, path: ["gate", "retrieve", "draft", "validate", "estimate"],
    draft: { steps: [step("EXAM"), step("BONDING")], alternatives: [step("WHITEN_HOME")], patient_summary: `Summary ${id}` },
    evidence: [{ n: 1, chunk_id: "c", title: "Bonding", heading: "What it is", text: "…", url: null }],
  },
});

let queue: ReturnType<typeof waiting>[];
let sent: { plan: string; action: string; notes: string | null; draft?: { steps: { code: string; quantity: number }[] } }[];
let refuse: boolean;
beforeEach(() => {
  queue = [waiting("one", "10"), waiting("two", "12")];
  sent = [];
  refuse = false;
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  URL.createObjectURL ??= () => "blob:photo";
  URL.revokeObjectURL ??= () => {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }]);
    if (url.includes("/api/treatments")) return json(TREATMENTS);
    if (url.endsWith("/api/clinic/reviews")) return json(queue);
    if (url.includes("/image/")) return new Response(new Blob(["photo"]));
    const plan = url.match(/plans\/(.+)\/review$/)?.[1];
    if (!plan) return json({ access_token: "t" });
    if (refuse) return json({ error: { code: "conflict", message: "This plan has already been reviewed." } }, 409);
    sent.push({ plan, ...JSON.parse(init!.body as string) });
    queue = queue.filter((s) => s.plan.id !== plan);
    return json({});
  });
});
afterEach(() => vi.unstubAllGlobals());

async function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ReviewPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("article");
  return qc;
}
const onTop = () => screen.getByLabelText<HTMLTextAreaElement>("What the patient reads").value;
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

describe("ReviewPage", () => {
  it("puts whoever needs a visit on top, and explains why", async () => {
    queue.push(waiting("three", "14", "see_dentist"));
    await open();
    expect(screen.getByRole("heading", { level: 1, name: "Three plans to sign off" })).toBeInTheDocument();
    expect(onTop()).toBe("Summary three");
    expect(screen.getByRole("alert")).toHaveTextContent("Possible decay (lower left) should be checked before cosmetic work");
    expect(useStage.getState()).toMatchObject({ act: "map", serious: true });
    expect(screen.getByText("No prices before the visit")).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("queue-one"));
    expect(onTop()).toBe("Summary one");
    expect(useStage.getState().serious).toBe(false);
  });

  it("sends what the dentist made of the draft, then shows the next case", async () => {
    await open();
    const total = () => document.querySelector(".case-bar strong")!.textContent;
    expect(total()).toBe("₹5,500 to ₹11,000");
    await press("More: Composite bonding");
    await press(/Add Home whitening/);
    await userEvent.selectOptions(screen.getByLabelText("Add a step"), "Professional cleaning");
    await press("Remove Dental examination");
    expect(total()).toBe("₹17,800 to ₹35,600");
    expect(screen.getByText("3 steps, changed by you")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("And a line from you"), "See you soon");
    await press("Approve");
    await waitFor(() => expect(onTop()).toBe("Summary two"), { timeout: 3000 });
    expect(sent).toMatchObject([{ plan: "plan-one", action: "approve", notes: "See you soon" }]);
    expect(sent[0].draft!.steps.map((s) => [s.code, s.quantity])).toEqual([["CLEAN", 1], ["WHITEN_HOME", 1], ["BONDING", 2]]);
    expect(screen.getByRole("heading", { level: 1, name: "One plan to sign off" })).toBeInTheDocument();
  });

  it("doesn't call an untouched draft changed, and can undo", async () => {
    await open();
    await press("More: Composite bonding");
    await press("Undo your changes");
    expect(screen.getByText("2 steps")).toBeInTheDocument();
    await press("Approve");
    await waitFor(() => expect(sent).toEqual([{ plan: "plan-one", action: "approve", notes: null }]));
  });

  it("asks for a reason before it sends a plan back", async () => {
    await open();
    await press("Send back");
    expect(sent).toEqual([]);
    expect(screen.getByLabelText("And a line from you")).toHaveFocus();
    await userEvent.keyboard("Please come in first");
    await press("Send back");
    await waitFor(() => expect(sent).toEqual([{ plan: "plan-one", action: "reject", notes: "Please come in first" }]));
  });

  it("stamps while A is held, but not on a tap or while you type", async () => {
    await open();
    fireEvent.keyDown(document.body, { key: "a" });
    expect(document.querySelector(".stamp")).toBeInTheDocument();
    fireEvent.keyUp(document.body, { key: "a" });
    expect(document.querySelector(".stamp")).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText("And a line from you"), { key: "a" });
    fireEvent.keyDown(document.body, { key: "a" });
    fireEvent.blur(window);
    await new Promise((done) => setTimeout(done, 750));
    expect(sent).toEqual([]);
    fireEvent.keyDown(document.body, { key: "a" });
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it("moves through the pile with J and K, and to a note with its number", async () => {
    await open();
    fireEvent.keyDown(document.body, { key: "j" });
    expect(onTop()).toBe("Summary two");
    fireEvent.keyDown(document.body, { key: "j" });
    expect(onTop()).toBe("Summary one");
    fireEvent.keyDown(document.body, { key: "2" });
    expect(useStage.getState().picked).toBe(2);
    expect(screen.getByRole("button", { name: /Chipped or worn/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("points at the teeth that a step is for", async () => {
    await open();
    const bonding = screen.getAllByRole("listitem").find((li) => within(li).queryByRole("heading", { name: "Composite bonding" }))!;
    await userEvent.hover(bonding);
    expect(useStage.getState().hinted).toBe(2);
  });

  it("takes the stamp off again when the answer didn't arrive", async () => {
    await open();
    refuse = true;
    await press("Approve");
    await waitFor(() => expect(document.querySelector(".stamp")).not.toBeInTheDocument());
    expect(onTop()).toBe("Summary one");
    expect(useStage.getState().act).toBe("map");
  });

  it("keeps the case you're working on when something urgent comes in", async () => {
    const qc = await open();
    await userEvent.type(screen.getByLabelText("And a line from you"), "Half a");
    queue = [waiting("urgent", "15", "see_dentist"), ...queue];
    await qc.invalidateQueries({ queryKey: ["reviews"] });
    await screen.findByTestId("queue-urgent");
    expect(onTop()).toBe("Summary one");
    expect(screen.getByLabelText("And a line from you")).toHaveValue("Half a");
  });

  it("says so when there's nothing left", async () => {
    queue = [waiting("one", "10")];
    await open();
    await press("Approve");
    expect(await screen.findByRole("heading", { name: "All caught up" }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Send one in as a patient" })).toHaveAttribute("href", "/app/scan");
    expect(useStage.getState().act).toBe("smile");
  });
});
