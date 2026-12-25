import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { saveAiChoice } from "@/lib/ai";
import { live, useStage } from "@/stage/store";
import NewScanPage from "./NewScanPage";

/** jsdom can't draw, so a real browser checks the drawing itself (e2e/camera.spec.ts). */
const { redraw, examine } = vi.hoisted(() => ({ redraw: vi.fn(), examine: vi.fn() }));
vi.mock("@/lib/photo", () => ({ redraw, upright: async () => "a picture" }));
/** Nor can it run the network that finds teeth (src/teeth). */
vi.mock("@/teeth", () => ({ examine, getReady: async () => {} }));
const tooth = (fdi: number | null) => ({ fdi, line: [[0.4, 0.4], [0.5, 0.4], [0.5, 0.6]] });
const MEASURED = {
  teeth: [13, 12, 11, 21, 22, 23].map(tooth),
  rows: [{ row: "upper", uneven: 5.1, off: [13] }],
  facts: [{ row: "upper", kind: "higher", tooth: 13, beside: 12, mm: 1.9 }],
};

const photo = new File(["x"], "smile.jpg", { type: "image/jpeg" });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const MODELS = { models: [{ id: "flash", name: "Flash", thinks: false, inr: 0.92, inr_thinking: null }], start_with: null, here: true, prices_from: null };

let sent: FormData | undefined;
let headers: Headers | undefined;
let signal: AbortSignal | null | undefined;
/** How the API takes the photo in this test. */
let answer: () => Promise<Response>;

beforeEach(() => {
  sent = signal = headers = undefined;
  localStorage.clear();
  examine.mockReset().mockResolvedValue(MEASURED);
  redraw.mockReset().mockImplementation(async (file: File) => new File([file], "redrawn.jpg", { type: "image/jpeg" }));
  vi.stubGlobal("scrollTo", () => {});
  URL.createObjectURL = () => "blob:smile";
  URL.revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/clinics")) return json([{ slug: "a", name: "Clinic A", currency: "INR" }, { slug: "b", name: "Clinic B", currency: "INR" }]);
    if (url.includes("/api/treatments")) return json([{ code: "EXAM", low: url.endsWith("=a") ? 500 : 1000 }]);
    if (url.endsWith("/api/auth/dev-login")) return json({ access_token: "t" });
    if (url.endsWith("/api/models")) return json(MODELS);
    headers = new Headers(init!.headers);
    sent = init!.body as FormData;
    signal = init!.signal;
    return answer();
  });
});
afterEach(() => vi.unstubAllGlobals());

async function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/app/scan"]}>
        <Routes>
          <Route path="/app/scan" element={<NewScanPage />} />
          <Route path="/app/scans/:id" element={<p>The result</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("Check-up from ₹500");
}
const send = async () => {
  await userEvent.upload(screen.getByTestId("file-input"), photo);
  await userEvent.click(screen.getByRole("button", { name: "Screen my photo" }));
};

describe("NewScanPage", () => {
  it("sends the photo to the clinic you pick, blows gum while it waits, and opens the result", async () => {
    const stream = new TransformStream<Uint8Array, Uint8Array>();
    const writer = stream.writable.getWriter();
    const say = (event: string, data: unknown) => writer.write(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    answer = async () => new Response(stream.readable, { headers: { "content-type": "text/event-stream" } });

    await open();
    expect(useStage.getState().act).toBe("pose");
    expect(screen.getByRole("button", { name: "Screen my photo" })).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: /Clinic B/ }));
    await send();
    expect(sent!.get("clinic")).toBe("b");
    expect((sent!.get("image") as File).name).toBe("redrawn.jpg"); // never the file as the camera wrote it
    expect(useStage.getState().act).toBe("blow");
    expect(live.photo).toBe("blob:smile");

    void say("stage", { stage: "screening" });
    await waitFor(() => expect(screen.getByText("A vision model looks at your teeth")).toHaveAttribute("aria-current", "step"));
    const small = live.gum;
    void say("stage", { stage: "saving" });
    await waitFor(() => expect(live.gum).toBeGreaterThan(small));

    void say("scan", { id: "s1" });
    void writer.close();
    expect(await screen.findByText("The result", {}, { timeout: 2000 })).toBeInTheDocument();
    await waitFor(() => expect(live.gum).toBe(0));
    expect(useStage.getState().act).toBe("hello");
  });

  it("sends it to the AI that was picked, says where that is, and waits for a key first", async () => {
    answer = async () => json({ error: { code: "ai_credit", message: "There's no credit left for this key." } }, 402);
    saveAiChoice({ provider: "google", model: "flash", think: false });
    await open();
    await userEvent.upload(screen.getByTestId("file-input"), photo);
    expect(screen.getByRole("button", { name: "Screen my photo" })).toBeDisabled();
    act(() => saveAiChoice({ provider: "google", model: "flash", key: "AQ.mine", think: false }));
    expect(await screen.findByText("Your photo then goes to Google, for about ₹0.90")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Screen my photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("There's no credit left for this key.");
    expect([headers!.get("X-AI-Provider"), headers!.get("X-AI-Model"), headers!.get("X-AI-Key")]).toEqual(["google", "flash", "AQ.mine"]);
  });

  it("finds the teeth on the device, says how many, and sends only what it measured", async () => {
    answer = async () => json({ error: { code: "x", message: "Later." } }, 503);
    await open();
    await userEvent.upload(screen.getByTestId("file-input"), photo);
    expect(await screen.findByText("6 teeth found and measured")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Screen my photo" }));
    await screen.findByRole("alert");
    expect(JSON.parse(sent!.get("teeth") as string)).toEqual(MEASURED);
  });

  it("waits for the measurements if somebody is quicker than their phone, and does without them if it can't", async () => {
    let done: (found: unknown) => void = () => {};
    examine.mockReturnValue(new Promise((ready) => (done = ready)));
    answer = async () => json({ error: { code: "x", message: "Later." } }, 503);
    await open();
    await send();
    expect(screen.getByText("Finding and measuring your teeth, on this device")).toHaveAttribute("aria-current", "step");
    expect(sent).toBeUndefined();
    done(null);
    await screen.findByRole("alert");
    expect(sent!.has("image")).toBe(true);
    expect(sent!.has("teeth")).toBe(false);
  });

  it("asks for another photo when one doesn't open", async () => {
    redraw.mockRejectedValue(new DOMException("The source image could not be decoded.", "InvalidStateError"));
    await open();
    await userEvent.upload(screen.getByTestId("file-input"), photo);
    expect(screen.queryByRole("img", { name: "The photo you chose" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Screen my photo" })).toBeDisabled();
    expect(sent).toBeUndefined();
  });

  it("keeps the photo when the screening fails", async () => {
    answer = async () => json({ error: { code: "llm_unavailable", message: "The AI service is busy." } }, 503);
    await open();
    await send();
    expect(await screen.findByRole("alert")).toHaveTextContent("The AI service is busy.");
    expect(screen.getByRole("img", { name: "The photo you chose" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Screen my photo" })).toBeEnabled();
  });

  it("stops when you ask, without calling it a mistake", async () => {
    answer = () => new Promise((_, fail) => signal!.addEventListener("abort", () => fail(new DOMException("Aborted", "AbortError"))));
    await open();
    await send();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByRole("img", { name: "The photo you chose" })).toBeInTheDocument();
    expect(signal!.aborted).toBe(true);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
