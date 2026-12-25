import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { comesBack, keyFor, returned, signIn } from "./openrouter";

const at = (address: string) => new URL(address) as unknown as Location;
const pending = () => JSON.parse(sessionStorage.getItem("smileos.openrouter")!) as { verifier: string; state: string };
const base64url = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url");

let sent: { url: string; body: Record<string, string> } | undefined;
beforeEach(() => {
  sessionStorage.clear();
  sent = undefined;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(init.body as string) };
    return new Response(JSON.stringify(sent.body.code === "good" ? { key: "sk-or-mine" } : { error: {} }), { status: sent.body.code === "good" ? 200 : 403 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("connecting OpenRouter", () => {
  it("goes there with the fingerprint of a secret that stays here, and suggests a small limit", async () => {
    const url = await signIn(at("http://localhost:5173/app/scan?x=1"));
    const query = new URL(url).searchParams;
    expect(url).toMatch(/^https:\/\/openrouter\.ai\/auth\?/);
    expect(query.get("callback_url")).toBe("http://localhost:5173/app/scan");
    expect(query.get("code_challenge")).toBe(base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pending().verifier))));
    expect(query.get("code_challenge_method")).toBe("S256");
    expect([query.get("limit"), query.get("expiration")]).toEqual(["5", "90-days"]);
    expect(url).not.toContain(pending().verifier);
  });

  it("asks for a code to copy where nobody could be sent back to", async () => {
    for (const phone of ["https://192.168.0.2:5443/app/scan", "http://192.168.0.2:5173/app/scan"]) {
      expect(comesBack(at(phone))).toBe(false);
      expect(new URL(await signIn(at(phone))).searchParams.has("callback_url")).toBe(false);
    }
    expect(comesBack(at("https://smile.example/app/scan"))).toBe(true);
  });

  it("takes the code out of the address, trades it once, and forgets the secret", async () => {
    await signIn(at("http://localhost:5173/app/scan"));
    const { verifier, state } = pending();
    window.history.replaceState(null, "", `/app/scan?code=good&state=${state}`);
    expect(returned()).toBe("good");
    expect(window.location.href).not.toContain("good");
    await expect(keyFor("good")).resolves.toBe("sk-or-mine");
    expect(sent).toEqual({ url: "https://openrouter.ai/api/v1/auth/keys", body: { code: "good", code_verifier: verifier, code_challenge_method: "S256" } });
    await expect(keyFor("good")).rejects.toThrow("connect once more");
  });

  it("ignores an answer to a question that this browser never asked", async () => {
    window.history.replaceState(null, "", "/app/scan?code=evil&state=x");
    expect(returned()).toBeNull();
    await signIn(at("http://localhost:5173/app/scan"));
    expect(returned()).toBeNull();
    expect(sent).toBeUndefined();
  });

  it("says so when a code has expired", async () => {
    await signIn(at("http://localhost:5173/app/scan"));
    await expect(keyFor("old")).rejects.toThrow("connect once more");
  });
});
