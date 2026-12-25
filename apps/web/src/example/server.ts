/**
 * Stands in for the API in the online version, so that every page works the way it does with a server.
 *
 * What it says about a mouth was recorded from the real API. What you do with it is kept in this browser: screening a
 * photo, drafting a plan, changing it as the dentist, sharing it. The rules for a dentist's changes are the server's
 * (services/api: `with_sources` and `check_edit`), and server.test.ts holds this file to what the server really answered.
 */
import { costOf, menuFor, MOST, totalOf } from "@/components/review/edit";
import {
  ApiError,
  type Article,
  type Clinic,
  type Evidence,
  type Metrics,
  type Plan,
  type PlanDraft,
  type PlanStep,
  type Scan,
  type SharedScan,
  type Treatment,
} from "@/lib/api";
import { randomId } from "@/lib/session";
import { MOUTHS, photoOf, QUESTIONS } from ".";
import recording from "./recorded.json";

interface Recording {
  clinics: Clinic[];
  /** By clinic, gentlest first, with its prices. */
  treatments: Record<string, Treatment[]>;
  /** The passage that a step cites, by treatment. */
  sources: Record<string, Evidence>;
  articles: Article[];
  checks: Metrics["checks"];
  /** What finds a claim that somebody has a condition, and what's added when one was reworded. */
  wording: { claim: string; unless: string[]; notice: string };
  mouths: Record<string, { scan: Scan; plans: Record<string, Plan> }>;
}
const recorded = recording as unknown as Recording;

/** A photo that somebody handed in. */
interface Visit {
  id: string;
  mouth: string;
  clinic: string;
  at: string;
  /** Yours. The others are other patients, so that there's something on the dentist's desk from the start. */
  mine: boolean;
  share: string | null;
  plan: Plan | null;
}

/** Who's asking, as the token says it. */
interface Who {
  dentist: boolean;
  clinic: string;
}

const notFound = () => new ApiError(404, "not_found", "Not found.");
const badRequest = (message: string) => new ApiError(400, "bad_request", message);

// ---- What's kept in this browser -----------------------------------------------------------------

/** Count up when what's kept changes shape, and everybody starts afresh. */
const KEY = "smileos.example.1";
/** What the browser wouldn't keep. It lasts until the page is closed. */
let unsaved: Visit[] | null = null;

/** The newest first. */
function visits(): Visit[] {
  if (unsaved) return unsaved;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Visit[] | null;
    if (saved) return saved.filter((v) => v.mouth in recorded.mouths);
  } catch {
    /* blocked, or not ours */
  }
  return keep(waiting());
}

function keep(all: Visit[]): Visit[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    unsaved = null;
  } catch {
    unsaved = all; // blocked, or full
  }
  return all;
}

function change(id: string, by: (visit: Visit) => Partial<Visit>): Visit {
  const all = visits().map((v) => (v.id === id ? { ...v, ...by(v) } : v));
  return keep(all).find((v) => v.id === id)!;
}

function visit(mouth: string, clinic: string, { daysAgo = 0, mine = false } = {}): Visit {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  return { id: randomId(), mouth, clinic, at, mine, share: null, plan: null };
}

function waiting(): Visit[] {
  const others = [
    visit("urgent", "demo-andheri", { daysAgo: 1 }),
    visit("gap", "demo-andheri", { daysAgo: 2 }),
    visit("coffee", "demo-bandra", { daysAgo: 3 }),
  ];
  return others.map((v) => ({ ...v, plan: drafted(v) }));
}

// ---- Scans ---------------------------------------------------------------------------------------

const scanOf = (v: Visit): Scan => ({
  ...recorded.mouths[v.mouth].scan,
  id: v.id,
  created_at: v.at,
  clinic: v.clinic,
  share_token: v.share,
  model_meta: { example: v.mouth },
  plan: v.plan,
});

const inSight = (v: Visit, who: Who) => (who.dentist ? v.clinic === who.clinic : v.mine);

function find(id: string, who: Who): Visit {
  const found = visits().find((v) => v.id === id && inSight(v, who));
  if (!found) throw notFound();
  return found;
}

/** Somebody's photo, or the whitened one if there is one. */
function picture(mouth: string, kind: string): Promise<Response> {
  const url = photoOf(kind === "preview" ? `${mouth}-brighter` : mouth);
  if (!url) throw notFound();
  return fetch(url);
}

/** In milliseconds: about as long as it takes with a quick model, so that you see it happen. */
export const PACE = { normalizing: 500, screening: 2600, scoring: 600, preview: 600, saving: 400, plan: 1500, word: 35 };

/** Ends early, with an error, when the page stops waiting. */
const wait = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((done, stop) => {
    if (signal?.aborted) return stop(signal.reason);
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), stop(signal.reason)), { once: true });
  });

type Event = [name: string, data: unknown];

async function* screen(form: FormData, signal?: AbortSignal | null): AsyncGenerator<Event> {
  const mouth = (form.get("image") as File).name.split(".")[0];
  // The page only offers our own photos. If another one gets here after all, nobody looks at it and it goes nowhere.
  if (!MOUTHS.some((m) => m.name === mouth)) {
    yield ["error", { code: "bad_request", message: "The online version only knows the three people we made up" }];
    return;
  }
  const calm = recorded.mouths[mouth].scan.triage.level === "routine";
  for (const stage of ["normalizing", "screening", "scoring", "preview", "saving"] as const) {
    if (stage === "preview" && !calm) continue;
    yield ["stage", { stage }];
    await wait(PACE[stage], signal);
  }
  const mine = visit(mouth, String(form.get("clinic")), { mine: true });
  keep([mine, ...visits()]);
  yield ["scan", scanOf(mine)];
}

function share(id: string, { enabled, consent }: { enabled: boolean; consent: boolean }, who: Who): Scan {
  const scan = scanOf(find(id, who));
  if (enabled && !consent) throw badRequest("Sharing requires your explicit consent.");
  if (enabled && !scan.preview_available) throw badRequest("This scan has no preview to share.");
  return scanOf(change(id, () => ({ share: enabled ? randomId() : null })));
}

function shared(token: string): Visit {
  const found = visits().find((v) => v.share === token);
  if (!found) throw notFound();
  return found;
}

function sharedScan(token: string): SharedScan {
  const v = shared(token);
  const clinic = recorded.clinics.find((c) => c.slug === v.clinic)!;
  return { clinic_name: clinic.name, created_at: v.at, scores: scanOf(v).scores };
}

// ---- Plans ---------------------------------------------------------------------------------------

const now = () => new Date().toISOString();

const drafted = (v: Visit): Plan => ({
  ...recorded.mouths[v.mouth].plans[v.clinic],
  id: randomId(),
  scan_id: v.id,
  updated_at: now(),
});

async function plan(id: string, who: Who): Promise<Plan> {
  const { plan: known } = find(id, who);
  if (known) return known;
  await wait(PACE.plan);
  return change(id, (v) => ({ plan: v.plan ?? drafted(v) })).plan!;
}

const isWaiting = (v: Visit) => v.plan?.status === "pending_review" || v.plan?.status === "escalated";

/** Nobody is told that they have something, whoever wrote it. The same as `screening_text` on the server. */
function screened(text: string, limit: number, addNotice = false): string {
  const { claim, unless, notice } = recorded.wording;
  const asked = new RegExp(`(${unless.join("|")})\\s$`, "i");
  const reworded = text.replace(new RegExp(claim, "gi"), (said: string, condition: string, at: number) =>
    asked.test(text.slice(0, at)) ? said : `there may be signs worth checking for ${condition}`,
  );
  if (reworded === text) return text;
  const tail = addNotice ? `\n\n${notice}` : "";
  let body = reworded.trimEnd();
  if (body.endsWith(notice)) body = body.slice(0, -notice.length).trimEnd();
  if (body.length + tail.length > limit) body = `${body.slice(0, limit - tail.length - 1).trimEnd()}…`;
  return body + tail;
}

/** A dentist's changes, once they've been held to the same menu, sources, order and wording as a draft. */
function checked(draft: PlanDraft, before: Plan, scan: Scan): Pick<Plan, "draft" | "evidence" | "estimate"> {
  const treatments = recorded.treatments[scan.clinic];
  const serious = scan.triage.level === "see_dentist";
  const evidence = [...before.evidence];

  /** A step that the dentist added comes without a source, so it gets our library's passage on that treatment. */
  const cite = (step: PlanStep): PlanStep => {
    const source = recorded.sources[step.code];
    if (step.citations.length || !source) return step;
    if (!evidence.some((e) => e.chunk_id === source.chunk_id)) {
      evidence.push({ ...source, n: Math.max(0, ...evidence.map((e) => e.n)) + 1 });
    }
    return { ...step, citations: [evidence.find((e) => e.chunk_id === source.chunk_id)!.n] };
  };
  let steps = draft.steps.map(cite);
  let alternatives = (draft.alternatives ?? []).map(cite);

  const menu = menuFor(scan, treatments).map((t) => t.code);
  const numbers = evidence.map((e) => e.n);
  const why = serious ? "until the patient has been examined" : "because nothing noted in the photo calls for it";
  const seen = new Set<string>();
  const broken = [...steps, ...alternatives].flatMap(({ code, citations }) => {
    const twice = seen.has(code);
    seen.add(code);
    return [
      ...(menu.includes(code) ? [] : [`${code} can't be in this plan ${why}.`]),
      ...(twice ? [`${code} is listed twice.`] : []),
      ...(citations.length && citations.every((n) => numbers.includes(n)) ? [] : [`${code} needs a source from this plan's list.`]),
    ];
  });
  if (broken.length) throw badRequest(broken.join(" "));

  if (!steps.some((s) => s.code === "EXAM")) {
    const exam = { code: "EXAM", quantity: 1, rationale: "Confirm screening findings in person.", citations: [Math.min(...numbers)] };
    steps = [exam, ...steps];
    alternatives = alternatives.filter((s) => s.code !== "EXAM");
  }
  const phase = ({ code }: PlanStep) => treatments.find((t) => t.code === code)?.phase ?? 9;
  steps.sort((a, b) => phase(a) - phase(b));

  const reworded = (s: PlanStep) => ({ ...s, rationale: screened(s.rationale, MOST.words) });
  return {
    evidence,
    estimate: serious ? null : priced(steps, treatments, before.estimate!),
    draft: {
      steps: steps.map(reworded),
      alternatives: alternatives.map(reworded),
      patient_summary: screened(draft.patient_summary, MOST.summary, true),
    },
  };
}

function priced(steps: PlanStep[], treatments: Treatment[], before: NonNullable<Plan["estimate"]>): Plan["estimate"] {
  const [total_low, total_high] = totalOf(steps, treatments);
  const estimate = { ...before, lines: [] as typeof before.lines, unpriced: [] as typeof before.unpriced, total_low, total_high };
  for (const step of steps) {
    const { code, quantity } = step;
    const { name, unit } = treatments.find((t) => t.code === code)!;
    const cost = costOf(step, treatments);
    if (cost) estimate.lines.push({ code, name, quantity, unit, low: cost[0], high: cost[1] });
    else estimate.unpriced!.push({ code, name, quantity });
  }
  return estimate;
}

interface Answer {
  action: "approve" | "reject";
  notes?: string | null;
  draft?: PlanDraft | null;
}

function review(planId: string, { action, notes = null, draft }: Answer, who: Who): Plan {
  const v = visits().find((one) => one.plan?.id === planId);
  if (!v || !who.dentist || v.clinic !== who.clinic) throw notFound();
  if (!isWaiting(v)) throw new ApiError(409, "conflict", "This plan has already been reviewed.");
  const before = v.plan!;
  const approved = action === "approve";
  const after: Plan = {
    ...before,
    ...(approved && draft && checked(draft, before, scanOf(v))),
    status: approved ? "approved" : "rejected",
    edited: approved && Boolean(draft) && JSON.stringify(draft) !== JSON.stringify(before.draft),
    review_notes: notes,
    path: [...before.path, "review"],
    updated_at: now(),
  };
  change(v.id, () => ({ plan: after }));
  return after;
}

function metrics({ clinic }: Who): Metrics {
  const scans = visits()
    .filter((v) => v.clinic === clinic)
    .map(scanOf);
  const plans = scans.flatMap((s) => s.plan ?? []);
  const count = (names: string[]) => Object.fromEntries([...new Set(names)].map((n) => [n, names.filter((m) => m === n).length]));
  return {
    window_days: 30,
    llm: [], // there's no AI here to time
    triage: count(scans.map((s) => s.triage.level)),
    plans: count(plans.map((p) => p.status)),
    plans_edited: plans.filter((p) => p.edited).length,
    preview_rate: scans.length && scans.filter((s) => s.preview_available).length / scans.length,
    checks: recorded.checks,
  };
}

// ---- Questions -----------------------------------------------------------------------------------

/** A passage of our library, word for word, because there's nobody here who could put it differently. */
async function* reply(question: string, signal?: AbortSignal | null): AsyncGenerator<Event> {
  const known = QUESTIONS.find((q) => q.ask === question);
  if (!known) {
    yield ["token", "There's no AI in the online version to read a question of your own"];
    return;
  }
  yield ["citations", [known.passage]];
  for (const word of `${known.passage.text.replaceAll("*", "")} [1]`.match(/\S+\s*/g)!) {
    yield ["token", word];
    await wait(PACE.word, signal);
  }
}

// ---- As an API -----------------------------------------------------------------------------------

/** Server-sent events, like the API's. */
function stream(events: AsyncGenerator<Event>): Response {
  const text = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(page) {
      const { value, done } = await events.next();
      if (done) page.close();
      else page.enqueue(text.encode(`event: ${value[0]}\ndata: ${JSON.stringify(value[1])}\n\n`));
    },
  });
  return new Response(body);
}

interface Asked {
  /** What the brackets in the path caught. */
  at: string[];
  query: URLSearchParams;
  who: Who;
  body: BodyInit | null | undefined;
  signal?: AbortSignal | null;
}
const read = <T>({ body }: Asked) => JSON.parse(body as string) as T;

const ROUTES: [method: string, path: RegExp, answer: (asked: Asked) => unknown][] = [
  ["POST", /^\/api\/auth\/dev-login$/, (asked) => {
    const { role, clinic } = read<{ role: string; clinic: string | null }>(asked);
    return { access_token: `${role}:${clinic ?? ""}` };
  }],
  ["GET", /^\/api\/clinics$/, () => recorded.clinics],
  ["GET", /^\/api\/treatments$/, ({ query }) => {
    const [clinic, any] = [query.get("clinic"), Object.values(recorded.treatments)[0]];
    if (!clinic) return any.map((t) => ({ ...t, low: null, high: null }));
    if (!(clinic in recorded.treatments)) throw notFound();
    return recorded.treatments[clinic];
  }],
  ["GET", /^\/api\/knowledge\/articles$/, () => recorded.articles],
  ["GET", /^\/api\/scans$/, ({ who }) => visits().filter((v) => inSight(v, who)).map(scanOf)],
  ["POST", /^\/api\/scans$/, ({ body, signal }) => stream(screen(body as FormData, signal))],
  ["GET", /^\/api\/scans\/([^/]+)$/, ({ at, who }) => scanOf(find(at[0], who))],
  ["DELETE", /^\/api\/scans\/([^/]+)$/, ({ at, who }) => {
    const { id } = find(at[0], who);
    keep(visits().filter((v) => v.id !== id));
    return new Response(null, { status: 204 });
  }],
  ["GET", /^\/api\/scans\/([^/]+)\/image\/(original|preview)$/, ({ at, who }) => picture(find(at[0], who).mouth, at[1])],
  ["PUT", /^\/api\/scans\/([^/]+)\/share$/, (asked) => share(asked.at[0], read(asked), asked.who)],
  ["POST", /^\/api\/scans\/([^/]+)\/plan$/, ({ at, who }) => plan(at[0], who)],
  ["GET", /^\/api\/clinic\/reviews$/, ({ who }) => visits().filter((v) => who.dentist && isWaiting(v) && inSight(v, who)).map(scanOf).reverse()],
  ["POST", /^\/api\/clinic\/plans\/([^/]+)\/review$/, (asked) => review(asked.at[0], read(asked), asked.who)],
  ["GET", /^\/api\/clinic\/metrics$/, ({ who }) => metrics(who)],
  ["GET", /^\/api\/public\/share\/([^/]+)$/, ({ at }) => sharedScan(at[0])],
  ["GET", /^\/api\/public\/share\/([^/]+)\/image\/(original|preview)$/, ({ at }) => picture(shared(at[0]).mouth, at[1])],
  ["POST", /^\/api\/chat$/, (asked) => stream(reply(read<{ question: string }>(asked).question, asked.signal))],
];

const json = (said: unknown, status = 200) => new Response(JSON.stringify(said), { status, headers: { "Content-Type": "application/json" } });

/** Takes what a page would have sent to the API, and answers the way the API would. */
export async function answer(path: string, { method = "GET", headers, body, signal }: RequestInit = {}): Promise<Response> {
  const { pathname, searchParams: query } = new URL(path, "http://example");
  const [role, clinic = ""] = (new Headers(headers).get("Authorization") ?? "").replace("Bearer ", "").split(":");
  try {
    for (const [verb, pattern, say] of ROUTES) {
      const found = verb === method && pattern.exec(pathname);
      if (!found) continue;
      const said = await say({ at: found.slice(1), query, who: { dentist: role === "dentist", clinic }, body, signal });
      return said instanceof Response ? said : json(said);
    }
    throw notFound();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return json({ error: { code: e.code, message: e.message } }, e.status);
  }
}
