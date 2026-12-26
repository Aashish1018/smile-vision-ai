/**
 * Stands in for the API in a build that was given no server (`EXAMPLE` in lib/api.ts), so that the site isn't dead without one.
 * Treatments, prices, articles and answers were recorded from the real server (services/api/examples/record.py). The try-on
 * needs no server anyway. Scans do, so there are none here.
 */
import { ApiError, type Article, type Clinic, type Evidence, type Metrics, type Treatment } from "@/lib/api";
import { QUESTIONS } from ".";
import recording from "./recorded.json";

interface Recording {
  clinics: Clinic[];
  /** By clinic, gentlest first, with its prices. */
  treatments: Record<string, Treatment[]>;
  articles: Article[];
  checks: Metrics["checks"];
}
const recorded = recording as unknown as Recording;

/** In milliseconds, between two words of an answer. */
export const PACE = { word: 35 };

/** A passage of our library, word for word, because there's nobody here who could put it differently. */
async function* reply(question: string, signal?: AbortSignal | null): AsyncGenerator<[name: string, data: unknown]> {
  const known = QUESTIONS.find((q) => q.ask === question);
  if (!known) {
    yield ["token", "There's no AI connected that could read a question of your own"];
    return;
  }
  yield ["citations", [known.passage as Evidence]];
  for (const word of `${known.passage.text.replaceAll("*", "")} [1]`.match(/\S+\s*/g)!) {
    signal?.throwIfAborted();
    yield ["token", word];
    await new Promise((done) => setTimeout(done, PACE.word));
  }
}

/** Server-sent events, like the API's. */
function stream(events: AsyncGenerator<[name: string, data: unknown]>): Response {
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

const json = (said: unknown, status = 200) => new Response(JSON.stringify(said), { status, headers: { "Content-Type": "application/json" } });

const NOTHING: Omit<Metrics, "checks"> = { window_days: 30, llm: [], triage: {}, plans: {}, plans_edited: 0, preview_rate: 0 };

/** Takes what a page would have sent to the API, and answers the way the API would. */
export async function answer(path: string, { method = "GET", body, signal }: RequestInit = {}): Promise<Response> {
  const { pathname, searchParams } = new URL(path, "http://example");
  const clinic = searchParams.get("clinic");
  switch (`${method} ${pathname}`) {
    case "POST /api/auth/dev-login":
      return json({ access_token: "nobody" });
    case "GET /api/clinics":
      return json(recorded.clinics);
    case "GET /api/treatments":
      if (clinic && clinic in recorded.treatments) return json(recorded.treatments[clinic]);
      if (!clinic) return json(Object.values(recorded.treatments)[0].map((t) => ({ ...t, low: null, high: null })));
      break;
    case "GET /api/knowledge/articles":
      return json(recorded.articles);
    case "GET /api/scans":
    case "GET /api/clinic/reviews":
      return json([]);
    case "GET /api/clinic/metrics":
      return json({ ...NOTHING, checks: recorded.checks });
    case "POST /api/chat":
      return stream(reply((JSON.parse(body as string) as { question: string }).question, signal));
  }
  const { code, message } = new ApiError(404, "not_found", "Not found.");
  return json({ error: { code, message } }, 404);
}
