import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { live, setStage, useStage } from "@/stage/store";
import NotFound from "./NotFound";
import SharePage from "./SharePage";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const SHARED = {
  clinic_name: "Clinic A",
  created_at: "2026-11-19T10:00:00Z",
  scores: { overall: 91, color: 82, alignment: 100, spacing: 100, tooth_integrity: 94, gum_health: 100 },
};

let asked: { url: string; auth: string | null }[];
beforeEach(() => {
  asked = [];
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    asked.push({ url, auth: new Headers(init?.headers).get("authorization") });
    if (!url.includes("/share/good")) return json({ error: { code: "not_found", message: "Not found" } }, 404);
    return url.includes("/image/") ? new Response(new Blob(["photo"])) : json(SHARED);
  });
});
afterEach(() => vi.unstubAllGlobals());

const open = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/share/:token" element={<SharePage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const heading = () => screen.getByRole("heading", { level: 1 });

describe("SharePage", () => {
  it("shows the photos and the score to somebody without a session, and keeps search engines out", async () => {
    const page = open("/share/good");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveAccessibleName("Someone sent you a smile");
    expect(screen.getByText(/Nov 19, 2026 at Clinic A/)).toBeVisible();
    expect(await screen.findByAltText("Their photo")).toHaveAttribute("src", "blob:photo");
    expect(await screen.findByAltText("Whitening preview")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "91 out of 100" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Try a screening" })).toHaveAttribute("href", "/app/scan");
    expect(asked.every((a) => a.url.includes("/api/public/share/good") && a.auth === null)).toBe(true);

    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    page.unmount();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("has the jaw hand out the photo until you take the line", async () => {
    open("/share/good");
    const photo = await screen.findByAltText("Their photo");
    await screen.findByAltText("Whitening preview");
    expect(useStage.getState().act).toBe("print");
    expect(live.photo).toBe("blob:photo");
    fireEvent.pointerDown(photo);
    await waitFor(() => expect(useStage.getState().act).toBe("smile"));
  });

  it("says so when the link was switched off", async () => {
    open("/share/gone");
    await waitFor(() => expect(heading()).toHaveAccessibleName("This link is switched off"));
    expect(screen.getByRole("link", { name: "Try a screening" })).toBeVisible();
  });
});

describe("NotFound", () => {
  it("loses a tooth, which can be put back and knocked out again", async () => {
    open("/nowhere");
    expect(heading()).toHaveAccessibleName("This page fell out");
    expect(useStage.getState().act).toBe("lost");
    expect(screen.getByRole("link", { name: "Take me home" })).toHaveAttribute("href", "/");

    await userEvent.click(screen.getByRole("button", { name: "Put the tooth back" }));
    expect(heading()).toHaveAccessibleName("The tooth is back, the page isn't");
    expect(useStage.getState().act).toBe("smile");
    await userEvent.click(screen.getByRole("button", { name: "Knock it out again" }));
    expect(useStage.getState().act).toBe("lost");
  });

  it("notices when the tooth itself was clicked, on the stage", () => {
    open("/nowhere");
    act(() => setStage({ found: true }));
    expect(heading()).toHaveAccessibleName("The tooth is back, the page isn't");
  });
});
