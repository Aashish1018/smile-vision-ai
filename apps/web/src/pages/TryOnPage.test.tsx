import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { meet, type Person, type Trouble } from "@/components/tryon/person";
import TryOnPage from "./TryOnPage";

// Finding teeth and moving them takes a real browser and a real picture. Here it's about what a person gets to read.
vi.mock("@/components/tryon/person", () => ({ open: async () => null, meet: vi.fn(), borrow: vi.fn() }));
vi.mock("@/tryon/finder", () => ({ getReady: async () => {} }));
vi.mock("@/teeth", () => ({ getReady: async () => {} }));
/** The part that costs money has tests of its own. Here it only says which prices it gets. */
vi.mock("@/components/paint/Painted", () => ({ Painted: ({ treatments = [] }: { treatments?: { low: number }[] }) => <p>Painted {treatments.map((t) => `₹${t.low}`)}</p> }));

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const treatment = (code: string, name: string, low: number | null, high: number | null, duration: string) => ({
  code, name, low, high, duration, addresses: [], article: code, unit: "visit", requires_exam: false,
});
const TREATMENTS = [
  treatment("CLEAN", "Professional cleaning (scaling)", 1000, 2000, "1 visit"),
  treatment("WHITEN_HOME", "Home whitening", 8000, 12000, "2-4 weeks"),
  treatment("WHITEN_OFFICE", "Office whitening", 12000, 20000, "1-2 visits"),
  treatment("BRACES", "Fixed braces", 30000, 90000, "12-24 months"),
  treatment("ALIGNERS", "Clear aligners", 60000, 140000, "6-18 months"),
];
const GAP = { kind: "gap", upper: true, teeth: [11, 21], by: 2 } as const;
const person = (change: Person["change"] = { steps: [{ ...GAP, teeth: [11, 21] }], unseen: [] }): Person => ({
  photo: document.createElement("canvas"), mouth: { x: 0, y: 0, w: 1, h: 1 }, frames: [], change, lines: [],
});

let scans: unknown[];
let treatments: typeof TREATMENTS;
beforeEach(() => {
  scans = [];
  treatments = TREATMENTS;
  document.body.innerHTML = '<div class="stage-room"></div>'; // where the jaw is, and the photo takes its place
  window.scrollTo = vi.fn();
  window.scrollBy = vi.fn();
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }]);
    if (url.includes("/api/treatments")) return json(treatments);
    if (url.endsWith("/api/scans")) return json(scans);
    if (url.endsWith("/api/knowledge/articles")) return json([]);
    return json({ access_token: "t" });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function open() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <TryOnPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}
/** Somebody's own photo, up to the question that comes first. */
async function choose(found: Person | Trouble) {
  vi.mocked(meet).mockResolvedValue(found);
  await open();
  await userEvent.upload(screen.getByTestId("own-photo"), new File(["x"], "me.jpg", { type: "image/jpeg" }));
}
const answer = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("somebody who needs a dentist gets nothing to try on and no price, only how to get seen", () => {
  const onlyTheWayThere = async () => {
    expect(await screen.findByRole("heading", { level: 1, name: "See a dentist first, looks can wait" })).toBeVisible();
    expect(screen.getByText(/emergency department if swelling/)).toBeVisible();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByTestId("own-photo")).toBeNull();
    expect(document.body.textContent).not.toMatch(/₹|whiter|straight|braces|aligners|cleaned|painted/i);
  };

  it("after a scan that was flagged", async () => {
    scans = [{ id: "s", triage: { level: "see_dentist", reasons: ["Something on the gum should be looked at."] }, findings: { observations: [] } }];
    await open();
    await onlyTheWayThere();
    expect(screen.getByRole("alert")).toHaveTextContent("Something on the gum should be looked at");
    expect(screen.getByRole("link", { name: "See what was noticed" })).toHaveAttribute("href", "/app/scans/s");
  });

  it.each(["retake", "unseen"])("even if a newer photo says nothing (%s)", async (level) => {
    const flagged = { id: "s", triage: { level: "see_dentist", reasons: ["Something on the gum should be looked at."] }, findings: { observations: [] } };
    scans = [{ ...flagged, id: "newer", triage: { level, reasons: ["No answer."] } }, flagged];
    await open();
    await onlyTheWayThere();
  });

  it("even if we can't find out whether a scan was flagged", async () => {
    const works = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/api/scans") ? new Response("", { status: 502 }) : works(url)));
    await open();
    expect(screen.queryByTestId("own-photo")).toBeNull();
    scans = [{ id: "s", triage: { level: "see_dentist", reasons: ["Something should be looked at."] }, findings: { observations: [] } }];
    vi.stubGlobal("fetch", works);
    await answer("Try again");
    await onlyTheWayThere();
  });

  it("with the borrowed smile that needs one", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Dentist first" }));
    await onlyTheWayThere();
  });
});

describe("the looks", () => {
  it("come with what they cost, how long they take and what they can't do", async () => {
    await choose(person());
      expect(await screen.findByRole("heading", { level: 1, name: "This is you, today" })).toBeVisible();
    expect(await screen.findByText(/Painted ₹1000/)).toBeVisible();
    const row = async (name: string) => (await screen.findByText(name)).closest("li")!;
    expect(await row("Professional cleaning")).toHaveTextContent("1 visit₹1,000 to ₹2,000");
    expect(await row("Fixed braces")).toHaveTextContent("12 to 24 months₹30,000 to ₹90,000");
    expect(await row("Whitening in the clinic")).toHaveTextContent("1 to 2 visits₹12,000 to ₹20,000");
    expect(screen.getByText("The gap of about 2 mm between the two upper front teeth (11 and 21) closes")).toBeVisible();
    for (const limit of [/doesn't move your teeth, or change the colour/, /doesn't change their colour or mend a chip/, /crowns, veneers and fillings keep/])
      expect(screen.getByText(limit)).toBeVisible();
    // One way of each kind, from the cheapest of them to the dearest. And nobody has to do any of it.
    expect(screen.getByText(/₹39,000 to ₹1,62,000 for all three at Clinic A.*waiting is fine too/)).toBeVisible();
    // A test has no layout, so the page counts as scrolled to its end. The picture there says what it is, and so does the text.
    expect(screen.getByRole("img", { name: "Your photo, with your teeth cleaned, straight and whiter" })).toBeVisible();
    expect(screen.getByRole("slider", { name: "From today to ideal" })).toHaveAttribute("aria-valuetext", "Whiter");
    expect(screen.getAllByText(/An example, not a prediction/)).toHaveLength(2);
  });

  it("don't add up prices that a clinic hasn't named", async () => {
    treatments = TREATMENTS.map((t) => (t.code === "CLEAN" ? { ...t, low: null, high: null } : t));
    await choose(person());
      expect((await screen.findByText("Professional cleaning")).closest("li")).toHaveTextContent("Price not listed");
    expect(screen.queryByText(/for all three/)).toBeNull();
  });

  it("never show one clinic's prices under another one's name", async () => {
    const works = globalThis.fetch;
    let answerB = () => {};
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }, { slug: "b", name: "Clinic B", currency: "INR" }]);
      if (url.endsWith("=b")) return new Promise((done) => (answerB = () => done(json(TREATMENTS.map((t) => ({ ...t, low: 5000, high: 6000 }))))));
      return works(url);
    });
    await choose(person());
      await screen.findByText(/for all three at Clinic A/);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Prices at" }), "Clinic B");
    expect(document.body.textContent).not.toMatch(/₹|Price not listed/);
    answerB();
    expect(await screen.findByText(/₹15,000 to ₹18,000 for all three at Clinic B/)).toBeVisible();
  });

  it("work without prices, and say that they're missing", async () => {
    const works = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/api/clinics") ? new Response("", { status: 502 }) : works(url)));
    await choose(person());
      expect(await screen.findByRole("alert")).toHaveTextContent("The prices didn't load");
    expect(screen.getAllByText("The price didn't load")).toHaveLength(3);
    vi.stubGlobal("fetch", works);
    await answer("Try again");
    expect(await screen.findByText(/for all three at Clinic A/)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["straight", { steps: [], unseen: [] }, /already look straight/],
    ["partly out of sight", { steps: [], unseen: [23] }, /Not seen clearly in this photo, so nothing happens to the upper left canine \(23\)/],
    ["seen from the side", null, /can't tell where each tooth would go, so we don't guess/],
  ])("don't promise a change that isn't there: teeth that are %s", async (_, change, says) => {
    await choose(person(change));
      expect(await screen.findByText(says)).toBeVisible();
    expect(screen.queryByText(/gap/)).toBeNull();
  });
});

it.each([
  ["offline", "Check your connection"],
  ["broken", "Another one may"],
  ["failed", "Try once more"],
  ["no-teeth", "A wide smile"],
] as const)("says what to do about a photo that doesn't work: %s", async (trouble, advice) => {
  await choose(trouble);
  expect(await screen.findByRole("alert")).toHaveTextContent(advice);
  expect(screen.getByTestId("own-photo")).toBeInTheDocument();
});
