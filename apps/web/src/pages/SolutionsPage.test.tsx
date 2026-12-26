import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { live, setStage, useStage } from "@/stage/store";
import SolutionsPage from "./SolutionsPage";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const treatment = (code: string, name: string, addresses: string[], article: string) => ({
  code, name, addresses: Object.fromEntries(addresses.map((c) => [c, ["mild", "moderate", "marked"]])), article, unit: "visit", duration: "1 visit", requires_exam: false, first: [], for_good: null, afterwards: null,
});
const TREATMENTS = [
  treatment("EXAM", "Dental examination", [], "prevention-and-aftercare"),
  treatment("CLEAN", "Professional cleaning", ["discoloration"], "cleaning"),
  { ...treatment("WHITEN_HOME", "Home whitening", ["discoloration"], "whitening"), first: [{ text: "Gums come first.", article: "gums" }] },
];
const article = (slug: string, sections: [string, string][]) => ({
  slug, title: slug, sections: sections.map(([heading, text]) => ({ heading, text })), sources: [{ label: `NHS on ${slug}`, url: "https://www.nhs.uk/" }],
});
const ARTICLES = [
  article("prevention-and-aftercare", [["Daily habits", "Brush twice a day."], ["Check-ups", "Go when they say."]]),
  article("cleaning", [["What it is", "Tartar comes off."], ["Risks and side effects", "Sore for a day."]]),
  article("whitening", [["What it is", "A gel lightens."], ["Cost factors", "Trays cost extra."]]),
];
const scan = (id: string, categories: string[], level = "routine", reasons: string[] = []) => ({
  id, clinic: "a", created_at: "2026-11-19T10:00:00Z", plan: null, triage: { level, reasons },
  findings: { observations: categories.map((category) => ({ category, teeth: [11], severity: "moderate", confidence: 0.7 })) },
});

let scans: ReturnType<typeof scan>[];
beforeEach(() => {
  scans = [];
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }, { slug: "b", name: "Clinic B", currency: "INR" }]);
    if (url.includes("/api/treatments")) return json(TREATMENTS.map((t) => ({ ...t, low: url.endsWith("=a") ? 500 : 900, high: 10000 })));
    if (url.endsWith("/api/knowledge/articles")) return json(ARTICLES);
    if (url.endsWith("/api/scans")) return json(scans);
    return json({ access_token: "t" });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(path = "/app/solutions") {
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <SolutionsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return view;
}
const row = (name: RegExp) => screen.getByRole("button", { name });

describe("SolutionsPage", () => {
  it("opens a treatment, has the jaw act it out, and marks the step that's on", async () => {
    scans = [scan("s1", ["discoloration"])];
    await open();
    expect(screen.getByRole("heading", { level: 1, name: "One note, two ways to help" })).toBeInTheDocument();
    const whitening = row(/Home whitening/);
    expect(whitening).toHaveTextContent("₹500 to ₹10,000a visit");

    await userEvent.click(whitening);
    expect(whitening).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(useStage.getState()).toMatchObject({ act: "fix", fix: { key: "discoloration:WHITEN_HOME" } }));
    expect(screen.getByText("A gel lightens.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What comes first" })).toBeInTheDocument();
    expect(screen.getByText("Gums come first.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "NHS on whitening" })).toHaveAttribute("href", "https://www.nhs.uk/");
    act(() => setStage({ step: 1 }));
    expect(screen.getByText("Worn every day for 2 to 4 weeks")).toHaveAttribute("aria-current", "step");

    await userEvent.click(whitening);
    expect(screen.queryByText("A gel lightens.")).not.toBeInTheDocument();
  });

  it("follows a pointer, but not rows that slide under it while the page scrolls", async () => {
    await open();
    act(() => setStage({ act: "brush" }));
    const cleaning = row(/Professional cleaning/);
    fireEvent.pointerOver(cleaning, { pointerType: "mouse" });
    await new Promise((done) => setTimeout(done, 200));
    expect(useStage.getState().act).toBe("brush");
    await userEvent.hover(cleaning);
    await waitFor(() => expect(useStage.getState()).toMatchObject({ act: "fix", fix: { code: "CLEAN" } }));
  });

  it("holds everything but the visit when a photo needs a dentist", async () => {
    scans = [scan("s1", ["discoloration"]), scan("s2", ["visible_decay"], "see_dentist", ["Possible decay (lower left) should be checked before cosmetic work."])];
    const { unmount } = await open("/app/solutions?scan=s2");
    expect(screen.getByRole("alert")).toHaveTextContent("Possible decay (lower left) should be checked before cosmetic work");
    expect(useStage.getState().serious).toBe(true);
    expect(row(/Dental examination/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Home whitening/ })).not.toBeInTheDocument();
    await userEvent.click(row(/See the other treatments/));
    expect(row(/Home whitening/)).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument(); // prices wait for the dentist too
    expect(screen.queryByLabelText("Prices at")).not.toBeInTheDocument();
    unmount();
    expect(useStage.getState().serious).toBe(false);
  });

  it("shows another clinic's prices, and never the old ones under its name", async () => {
    const works = globalThis.fetch;
    let arrive = () => {};
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("=b")) await new Promise<void>((done) => (arrive = done));
      return works(url);
    });
    await open();
    expect(row(/Dental examination/)).toHaveTextContent("₹500 to ₹10,000");
    await userEvent.selectOptions(screen.getByLabelText("Prices at"), "Clinic B");
    expect(row(/Dental examination/)).not.toHaveTextContent("₹");
    arrive();
    await waitFor(() => expect(row(/Dental examination/)).toHaveTextContent("₹900 to ₹10,000"));
  });

  it("brushes for two minutes, corner by corner", async () => {
    const { unmount } = await open();
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const dirt = (jaw: "upper" | "lower") =>
      [...document.querySelectorAll<HTMLElement>(`.teeth[data-jaw="${jaw}"] span`)].map((tooth) => Number(tooth.style.getPropertyValue("--dirt")));

    fireEvent.click(screen.getByRole("button", { name: "Brush with me, 2:00" }));
    expect(screen.getByRole("timer")).toHaveTextContent("2:00");
    expect(live.brushEnd).toBe(Date.now() + 120_000);
    act(() => vi.advanceTimersByTime(45_000));
    expect(screen.getByRole("timer")).toHaveTextContent("1:15");
    expect(screen.getByText("Upper left")).toBeInTheDocument();
    expect(dirt("upper").slice(0, 8)).toEqual(Array(8).fill(0)); // the upper right is done
    expect(dirt("lower")).toEqual(Array(16).fill(1));

    act(() => vi.advanceTimersByTime(75_000));
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.getByText("Spit, don't rinse")).toBeInTheDocument();
    expect([...dirt("upper"), ...dirt("lower")]).toEqual(Array(32).fill(0));
    unmount();
    expect(live.brushEnd).toBeNull();
  });
});
