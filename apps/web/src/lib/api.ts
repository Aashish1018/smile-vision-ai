/**
 * Typed client for the SmileOS API. Types are generated from the FastAPI OpenAPI spec
 * (`pnpm gen:api`), so a backend contract change surfaces as a compile error here.
 */
import { aiChoice, aiHeaders, aiReady, type AiChoice } from "./ai";
import { lendYourAi } from "./yours";
import type { components } from "./api-types";
import { chosenClinic, sessionToken, sideOf, type Side } from "./session";
import { parseSSE } from "./sse";

type Schemas = components["schemas"];
export type Scan = Schemas["ScanOut"];
export type Plan = Schemas["PlanOut"];
export type PlanDraft = Schemas["PlanDraft"];
export type PlanStep = Schemas["PlanStep"];
export type Observation = Schemas["Observation"];
export type Scores = Schemas["Scores"];
export type Measured = Schemas["Measured"];
export type Clinic = Schemas["ClinicOut"];
export type Metrics = Schemas["MetricsOut"];
export type SharedScan = Schemas["SharedScanOut"];
export type ChatTurn = Schemas["ChatTurn"];
export type Evidence = Schemas["Evidence"];
export type Treatment = Schemas["TreatmentOut"];
export type Article = Schemas["ArticleOut"];
export type SeeingModel = Schemas["SeeingModel"];
export type PaintedLook = Schemas["Look"];

/**
 * Where the API is. "/" is the page's own address, which works on this computer and on a phone alike: whoever serves the page
 * passes `/api` on (vite.config.ts, nginx.conf.template).
 */
const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? "/").replace(/\/$/, "");

/**
 * A finished build that was never told where the API is, such as the one on Vercel. It works with three people that we made
 * up, and example/server.ts answers in the API's place. `pnpm dev --mode example` shows it while you work on it.
 */
export const EXAMPLE = import.meta.env.MODE === "example" || (import.meta.env.PROD && !import.meta.env.VITE_API_URL);

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** `fetch` that reports an unreachable server as an ApiError (status 0) the pages can explain. */
async function send(path: string, init?: RequestInit): Promise<Response> {
  if (EXAMPLE) return (await import("@/example/server")).answer(path, init);
  let res: Response | undefined;
  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
  }
  // Whoever passes requests on answers with 502 to 504 when nobody is there. From the API itself, those come with its own words.
  const nobody = !res || (res.status >= 502 && res.status <= 504 && !res.headers.get("Content-Type")?.includes("json"));
  if (nobody) throw new ApiError(0, "unreachable", "The SmileOS API isn't running");
  return res!;
}

async function issueToken(visitor: string, side: Side): Promise<string> {
  let clinic: string | null = null;
  if (side === "dentist") {
    const clinics = await request<Clinic[]>("/api/clinics", { auth: false });
    const saved = chosenClinic();
    clinic = clinics.find((c) => c.slug === saved)?.slug ?? clinics[0]?.slug ?? null;
  }
  const { access_token } = await request<Schemas["TokenOut"]>("/api/auth/visitor", {
    method: "POST",
    json: { visitor, role: side, clinic },
    auth: false,
  });
  return access_token;
}

/** Send with this browser's session, renewing it once if it has expired. */
async function sendWithSession(path: string, init: RequestInit = {}): Promise<Response> {
  const side = sideOf(window.location.pathname);
  const attempt = async (fresh: boolean) => {
    const h = new Headers(init.headers);
    h.set("Authorization", `Bearer ${await sessionToken(side, issueToken, { fresh })}`);
    return send(path, { ...init, headers: h });
  };
  const res = await attempt(false);
  return res.status === 401 ? attempt(true) : res;
}

async function toError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    if (body?.error) return new ApiError(res.status, body.error.code, body.error.message);
    if (body?.detail) return new ApiError(res.status, "validation_error", "Some fields are invalid");
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(res.status, "http_error", `Request failed (${res.status})`);
}

async function request<T>(
  path: string,
  { json, auth = true, ...init }: RequestInit & { json?: unknown; auth?: boolean } = {},
): Promise<T> {
  if (json !== undefined) {
    init.headers = { ...init.headers, "Content-Type": "application/json" };
    init.body = JSON.stringify(json);
  }
  const res = await (auth ? sendWithSession(path, init) : send(path, init));
  if (!res.ok) throw await toError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Does something with the AI that was picked. If that's the one on this computer, the page asks it for the server. */
const withAi = <T,>(work: (headers: Record<string, string>) => Promise<T>): Promise<T> =>
  aiChoice().provider === "yours" && aiReady(aiChoice()) ? lendYourAi(sendWithSession, aiHeaders(), work) : work(aiHeaders());

export const api = {
  clinics: () => request<Clinic[]>("/api/clinics", { auth: false }),
  /** With a clinic, its own prices come along. */
  treatments: (clinic?: string) =>
    request<Treatment[]>(`/api/treatments${clinic ? `?clinic=${encodeURIComponent(clinic)}` : ""}`, { auth: false }),
  articles: () => request<Article[]>("/api/knowledge/articles", { auth: false }),
  scans: () => request<Scan[]>("/api/scans"),
  scan: (id: string) => request<Scan>(`/api/scans/${id}`),
  deleteScan: (id: string) => request<void>(`/api/scans/${id}`, { method: "DELETE" }),
  share: (id: string, enabled: boolean, consent: boolean) =>
    request<Scan>(`/api/scans/${id}/share`, { method: "PUT", json: { enabled, consent } }),
  createPlan: (id: string) => withAi((headers) => request<Plan>(`/api/scans/${id}/plan`, { method: "POST", headers })),
  /** The models that can look at a photo: on the computer the API runs on, or at a company with this key. */
  models: ({ provider, key }: Pick<AiChoice, "provider" | "key">) =>
    request<Schemas["SeeingModels"]>("/api/models", { headers: { "X-AI-Provider": provider, ...(key && { "X-AI-Key": key }) } }),
  reviewQueue: () => request<Scan[]>("/api/clinic/reviews"),
  /** `draft` is what the dentist made of the plan. Leave it out to approve the draft as it is. */
  review: (planId: string, answer: { action: "approve" | "reject"; notes: string | null; draft?: PlanDraft }) =>
    request<Plan>(`/api/clinic/plans/${planId}/review`, { method: "POST", json: answer }),
  metrics: () => request<Metrics>("/api/clinic/metrics"),
  /** The teeth in this look, see-through all around. It costs money, so nothing here may ever ask twice by itself. */
  paint: async (photo: Blob, teeth: Measured["teeth"], look: PaintedLook, ai: Record<string, string>): Promise<Blob> => {
    const body = new FormData();
    body.set("photo", photo, "mouth.jpg");
    body.set("teeth", JSON.stringify(teeth));
    body.set("look", look);
    const res = await sendWithSession("/api/paint", { method: "POST", body, headers: ai });
    if (!res.ok) throw await toError(res);
    return res.blob();
  },
  shared: (token: string) => request<SharedScan>(`/api/public/share/${token}`, { auth: false }),
};

/** An image that needs auth. */
export async function fetchPhoto(path: string, { auth = true } = {}): Promise<Blob> {
  const res = await (auth ? sendWithSession(path) : send(path));
  if (!res.ok) throw await toError(res);
  return res.blob();
}

/** The same as an object URL, because an <img> tag can't send headers. */
export const fetchImage = async (path: string, options?: { auth?: boolean }) => URL.createObjectURL(await fetchPhoto(path, options));

/** POST to the AI that was picked and consume a server-sent event stream; `onEvent` receives parsed JSON payloads. */
export async function streamPost(
  path: string,
  body: FormData | object,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  return withAi((ai) => streamWith(ai, path, body, onEvent, signal));
}

async function streamWith(
  ai: Record<string, string>,
  path: string,
  body: FormData | object,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const isForm = body instanceof FormData;
  const res = await sendWithSession(path, {
    method: "POST",
    headers: { ...ai, ...(!isForm && { "Content-Type": "application/json" }) },
    body: isForm ? body : JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw await toError(res);
  for await (const msg of parseSSE(res.body)) {
    const data = msg.data ? JSON.parse(msg.data) : null;
    if (msg.event === "error") {
      const err = data as { code: string; message: string };
      throw new ApiError(res.status, err.code, err.message);
    }
    onEvent(msg.event, data);
  }
}
