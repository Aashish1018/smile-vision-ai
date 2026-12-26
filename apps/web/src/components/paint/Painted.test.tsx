import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { goToAi, saveAiChoice } from "@/lib/ai";
import type { Clinic, Treatment } from "@/lib/api";
import type { Painting } from "./kept";
import { Painted } from "./Painted";

/** jsdom has no canvas and no database, so a real browser checks those (e2e/paint.spec.ts). */
const { examine, kept } = vi.hoisted(() => ({ examine: vi.fn(), kept: [] as unknown[] }));
vi.mock("@/teeth", () => ({ examine }));
vi.mock("./cut", () => ({ printOf: () => new Uint8ClampedArray(1), partOf: async () => ({ photo: new Blob(["the mouth"]), teeth: [{ fdi: 11, line: [] }] }) }));
vi.mock("./kept", () => ({
  paintingsOf: async () => [...kept],
  keep: async (one: Painting) => void kept.push(one),
  forget: async (one: Painting) => void kept.splice(kept.findIndex((k) => (k as Painting).at === one.at), 1),
}));

const photo = document.createElement("canvas");
const clinic = { slug: "a", name: "Clinic A", currency: "INR" } as Clinic;
const treatment = (code: string, name: string, low: number, high: number, unit: string): Treatment => ({
  code, name, low, high, kinds: [], unit, duration: "2-3 visits", addresses: {}, article: code, requires_exam: false, first: [], for_good: null, afterwards: null, phase: 1,
});
const TREATMENTS = [treatment("VENEER", "Porcelain veneers", 8000, 15000, "tooth"), treatment("CLEAN", "Cleaning", 1000, 2000, "visit")];

let sent: { headers: Headers; body: FormData }[];
let answer: () => Response | Promise<Response>;
const painting = () => new Response(new Blob(["teeth"]), { headers: { "content-type": "image/webp" } });
const refusal = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ error: { code, message } }), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  sent = [];
  kept.length = 0;
  answer = painting;
  localStorage.clear();
  saveAiChoice({ provider: "google", model: "gemini-flash-latest", key: "AIza-mine", think: false });
  examine.mockReset().mockResolvedValue({ teeth: [{ fdi: 11, line: [[0.4, 0.4], [0.5, 0.4], [0.5, 0.6]] }], rows: [], facts: [] });
  URL.createObjectURL = () => "blob:picture";
  URL.revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/auth/visitor")) return new Response(JSON.stringify({ access_token: "t" }));
    expect(url).toMatch(/\/api\/paint$/);
    sent.push({ headers: new Headers(init!.headers), body: init!.body as FormData });
    return answer();
  });
});
afterEach(() => vi.unstubAllGlobals());

const open = (own = true) => render(<Painted photo={photo} own={own} treatments={TREATMENTS} clinic={clinic} />, { wrapper: MemoryRouter });
const button = () => screen.findByRole("button", { name: "Paint it for about ₹4" });
const choose = (look: string) => userEvent.click(screen.getByRole("radio", { name: look }));

describe("a picture that costs money", () => {
  it("is only painted when somebody presses the button, which says what it costs, and where the photo goes", async () => {
    open();
    expect(await button()).toBeEnabled();
    expect(screen.getByText(/then goes to the company your key is from/)).toBeVisible();
    for (const look of ["Cleaned", "Gap closed", "Veneers", "Whiter", "Straight"]) await choose(look);
    expect(sent).toHaveLength(0);
    expect(examine).not.toHaveBeenCalled();

    await userEvent.click(await button());
    expect(await screen.findByText(/An example that AI painted, not a prediction/)).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0].headers.get("X-AI-Provider")).toBe("google");
    expect(sent[0].headers.get("X-AI-Key")).toBe("AIza-mine");
    expect(sent[0].body.get("look")).toBe("straight");
    expect(JSON.parse(sent[0].body.get("teeth") as string)).toEqual([{ fdi: 11, line: [] }]);
    expect(kept).toHaveLength(1);
  });

  it("is there the next time, for nothing, and so is the one of another look", async () => {
    const page = open();
    await userEvent.click(await button());
    await screen.findByText(/An example that AI painted/);
    await choose("Whiter");
    await userEvent.click(await button());
    await screen.findByText(/An example that AI painted/);
    await choose("Straight");
    expect(screen.getByText(/An example that AI painted/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /₹4/ })).toBeNull();
    page.unmount();

    open();
    await choose("Straight");
    expect(await screen.findByText(/An example that AI painted/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /₹4/ })).toBeNull();
    expect(sent).toHaveLength(2);
  });

  it("is kept even if somebody leaves while it's being painted", async () => {
    let done = () => {};
    answer = () => new Promise((ready) => (done = () => ready(painting())));
    const page = open();
    await userEvent.click(await button());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(screen.getByRole("status")).toHaveTextContent("AI is painting");
    for (const look of ["Whiter", "Straight"]) {
      await choose(look);
      expect(screen.queryByRole("button", { name: /₹4/ })?.matches(":enabled") ?? false).toBe(false); // one at a time
    }
    page.unmount();
    done();
    await waitFor(() => expect(kept).toHaveLength(1));
  });

  it("can be deleted", async () => {
    open();
    await userEvent.click(await button());
    await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
    expect(await button()).toBeEnabled();
    expect(kept).toHaveLength(0);
    expect(sent).toHaveLength(1);
  });
});

describe("when it doesn't work", () => {
  it.each([
    [400, "ai_key", "Google doesn't accept this key"],
    [402, "ai_credit", "There's no credit left for this key"],
    [502, "other_picture", "More changed in the picture that came back"],
    [503, "model_unavailable", "The AI model is temporarily unavailable"],
  ])("says why, and never tries again by itself (%s %s)", async (status, code, message) => {
    answer = () => refusal(status, code, message);
    open();
    await userEvent.click(await button());
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(sent).toHaveLength(1);
    expect(kept).toHaveLength(0);
    expect(await button()).toBeEnabled();
    expect(Boolean(screen.queryByRole("link", { name: /key/ }))).toBe(code === "ai_key");
  });

  it.each([
    ["there are no teeth", () => examine.mockResolvedValue({ teeth: [], rows: [], facts: [] })],
    ["this phone can't look for them", () => examine.mockRejectedValue(new Error("no available backend found"))],
  ])("sends nothing where %s", async (_, prepare) => {
    prepare();
    open();
    await userEvent.click(await button());
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't find teeth in this photo, so nothing was sent");
    expect(sent).toHaveLength(0);
  });

  it("works with the key from before if this computer looks at the photos now, because that costs nothing", async () => {
    goToAi("local");
    open();
    await userEvent.click(await button());
    await screen.findByText(/An example that AI painted/);
    expect(sent[0].headers.get("X-AI-Key")).toBe("AIza-mine");
  });

  it.each([undefined, "openai"] as const)("has nothing to press without a key that can paint (%s)", async (provider) => {
    localStorage.clear();
    if (provider) saveAiChoice({ provider, model: "gpt", key: "sk-mine", think: false });
    open();
    expect(await screen.findByText(/needs your own AI key/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Add your key" })).toHaveAttribute("href", "/app/scan");
    expect(screen.queryByRole("button", { name: /₹4/ })).toBeNull();
  });
});

describe("the looks", () => {
  it("come with their price, and with what can't be undone", async () => {
    open();
    await choose("Veneers");
    expect((await screen.findByText("Porcelain veneers")).closest("li")).toHaveTextContent("2 to 3 visits₹8,000 to ₹15,000 a tooth");
    expect(screen.getByText(/This can't be undone/)).toBeVisible();
    await choose("Cleaned");
    expect(screen.queryByText(/This can't be undone/)).toBeNull();
    expect(screen.getByText(/doesn't move your teeth/)).toBeVisible();
  });
});
