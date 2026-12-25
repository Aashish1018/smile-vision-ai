import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";
import { chooseClinic, sideOf } from "./session";

const calls: { path: string; auth: string | null; body: unknown }[] = [];

function mockApi(handler: (path: string) => Response) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push({
      path,
      auth: new Headers(init?.headers).get("Authorization"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    return handler(path);
  });
}

const clinics = [
  { slug: "andheri", name: "Andheri", currency: "INR" },
  { slug: "bandra", name: "Bandra", currency: "INR" },
];

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
  chooseClinic("andheri"); // also clears cached tokens
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.pushState({}, "", "/");
});

describe("anonymous session", () => {
  it("knows which side a path belongs to", () => {
    expect(sideOf("/app/scans/1")).toBe("patient");
    expect(sideOf("/clinic/metrics")).toBe("dentist");
  });

  it("gets one token without asking anyone to sign in, and reuses it", async () => {
    mockApi((p) => (p === "/api/auth/dev-login" ? Response.json({ access_token: "tok" }) : Response.json([])));
    await api.scans();
    await api.scans();
    expect(calls.map((c) => c.path)).toEqual(["/api/auth/dev-login", "/api/scans", "/api/scans"]);
    expect(calls[1].auth).toBe("Bearer tok");
    expect(calls[0].body).toMatchObject({ role: "patient", clinic: null });
  });

  it("uses a separate identity on the dentist's side, tied to the chosen clinic", async () => {
    window.history.pushState({}, "", "/clinic");
    chooseClinic("bandra");
    mockApi((p) =>
      p === "/api/clinics" ? Response.json(clinics) : p === "/api/auth/dev-login" ? Response.json({ access_token: "d" }) : Response.json([]),
    );
    await api.reviewQueue();
    const login = calls.find((c) => c.path === "/api/auth/dev-login")!;
    expect(login.body).toMatchObject({ role: "dentist", clinic: "bandra" });
    expect((login.body as { email: string }).email).toMatch(/^dentist-/);
  });

  it("renews an expired token once", async () => {
    let expired = true;
    mockApi((p) => {
      if (p === "/api/auth/dev-login") return Response.json({ access_token: "tok" });
      if (expired) {
        expired = false;
        return Response.json({ error: { code: "unauthorized", message: "Expired" } }, { status: 401 });
      }
      return Response.json([]);
    });
    await expect(api.scans()).resolves.toEqual([]);
    expect(calls.filter((c) => c.path === "/api/auth/dev-login")).toHaveLength(2);
  });

  it("says when the API isn't running", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(api.clinics()).rejects.toMatchObject({ code: "unreachable" } satisfies Partial<ApiError>);
  });
});
