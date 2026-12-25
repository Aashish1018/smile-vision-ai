import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { aiChoice, aiHeaders, saveAiChoice } from "@/lib/ai";
import { AiSettings, WhereTo } from "./AiSettings";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const model = (id: string, inr: number | null, inr_thinking: number | null = null) => ({ id, name: id, thinks: inr_thinking !== null, inr, inr_thinking });
const HERE = { models: [model("gemma", 0, 0), model("qwen", 0)], start_with: null, here: true, prices_from: null };
const GOOGLE = { models: [model("flash", 0.92, 2.31), model("lite", 0.02), model("new", null)], start_with: "flash", here: false, prices_from: "2026-12-25" };

let here: object;
/** What was asked with a key, and what the companies say to it. */
let asked: Headers[];
let answer: () => Response;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  here = HERE;
  asked = [];
  answer = () => json(GOOGLE);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/auth/dev-login")) return json({ access_token: "t" });
    if (url === "https://openrouter.ai/api/v1/auth/keys") return json({ key: "sk-or-mine" });
    const headers = new Headers(init?.headers);
    if (headers.get("X-AI-Provider") === "local") return json(here);
    asked.push(headers);
    return answer();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const open = () =>
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <AiSettings />
        <WhereTo />
      </QueryClientProvider>
    </StrictMode>,
  );
const pasteKey = async (key: string) => {
  await userEvent.type(screen.getByLabelText("Your Google key"), key);
  await userEvent.click(screen.getByRole("button", { name: "Check" }));
};

describe("picking an AI", () => {
  it("starts with this computer, for free, and picks nothing on its own", async () => {
    open();
    expect(await screen.findByRole("combobox", { name: "Model" })).toHaveValue("gemma");
    expect(screen.getByRole("radio", { name: /This computer/ })).toBeChecked();
    expect(screen.getByText("Your photo stays on the computer that this app runs on")).toBeInTheDocument();
    expect(aiHeaders()).toEqual({}); // the server's own settings, as ever
    await userEvent.selectOptions(screen.getByRole("combobox"), "qwen");
    expect(aiHeaders()).toMatchObject({ "X-AI-Provider": "local", "X-AI-Model": "qwen" });
  });

  it("doesn't call it this computer when the server asks somebody else", async () => {
    here = { ...HERE, here: false };
    open();
    expect(await screen.findByRole("radio", { name: /As it comes/ })).toBeChecked();
    expect(screen.getByText("Your photo goes to the company that this app was set up with")).toBeInTheDocument();
    expect(screen.queryByText(/photo stays/)).not.toBeInTheDocument();
  });

  it("checks a key, and says what a photo costs before anybody sends one", async () => {
    open();
    await userEvent.click(screen.getByRole("radio", { name: /Your own key/ }));
    expect(screen.getByText("First check your key, or let this computer look")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a key from Google" })).toHaveAttribute("href", "https://aistudio.google.com/api-keys");
    await pasteKey(" AQ.mine ");

    expect(await screen.findByRole("combobox", { name: "Model" })).toHaveValue("flash");
    expect(asked[0].get("X-AI-Key")).toBe("AQ.mine");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["flash, about ₹0.90", "lite, under ₹0.10", "new, price not known"]);
    expect(screen.getByText(/A photo costs about ₹0.90 before tax, going by the prices of .*2026/)).toBeInTheDocument();
    expect(screen.getByText("Your photo then goes to Google, for about ₹0.90")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Let it think first/ }));
    expect(screen.getByText("Your photo then goes to Google, for about ₹2.30")).toBeInTheDocument();
    expect(aiChoice()).toEqual({ provider: "google", model: "flash", key: "AQ.mine", think: true });

    await userEvent.selectOptions(screen.getByRole("combobox"), "new");
    expect(screen.getByText(/We don't know what this one costs/)).toBeInTheDocument();
    expect(aiChoice().think).toBe(false); // this one can't

    await userEvent.click(screen.getByRole("button", { name: "Forget it" }));
    expect(screen.getByRole("radio", { name: /This computer/ })).toBeChecked();
    expect(JSON.stringify(localStorage)).not.toContain("AQ.mine");
  });

  it("doesn't keep a key that they refuse, and says so", async () => {
    answer = () => json({ error: { code: "ai_key", message: "Google doesn't accept this key." } }, 400);
    open();
    await userEvent.click(screen.getByRole("radio", { name: /Your own key/ }));
    await pasteKey("wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent("Google doesn't accept this key.");
    expect(JSON.stringify(localStorage)).not.toContain("wrong");
  });

  it("moves on when the model that was picked is gone", async () => {
    saveAiChoice({ provider: "google", model: "retired", key: "AQ.mine", think: true });
    open();
    await waitFor(() => expect(aiChoice().model).toBe("flash"));
  });

  it("takes the key of somebody who comes back from OpenRouter", async () => {
    saveAiChoice({ provider: "openrouter", model: "", think: false });
    sessionStorage.setItem("smileos.openrouter", JSON.stringify({ verifier: "v", state: "s" }));
    window.history.replaceState(null, "", "/app/scan?code=c&state=s");
    open();
    await waitFor(() => expect(aiChoice()).toEqual({ provider: "openrouter", model: "flash", key: "sk-or-mine", think: false }));
    expect(window.location.href).not.toContain("code");
    expect(await screen.findByRole("link", { name: "Add credit" })).toBeInTheDocument();
  });
});
