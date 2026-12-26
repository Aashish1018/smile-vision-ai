/**
 * The AI on the computer in front of you, when our server is somewhere else. The server can't reach your Ollama, but this page
 * can: it keeps a line open, takes the server's question to Ollama and brings the answer back (services/api, llm/relay.py).
 */
import type { components } from "./api-types";
import { randomId } from "./session";
import { parseSSE } from "./sse";

type SeeingModels = components["schemas"]["SeeingModels"];
type Send = (path: string, init?: RequestInit) => Promise<Response>;

const OLLAMA = "http://localhost:11434";

/** Ollama only answers pages that it was told about. */
export const START_OLLAMA = `OLLAMA_ORIGINS=${window.location.origin} ollama serve`;

/** The models there that can look at a photo. Throws if Ollama isn't running, or doesn't know this page. */
export async function yourModels(): Promise<SeeingModels> {
  const ask = async (path: string, body?: object) => {
    const res = await fetch(OLLAMA + path, body && { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Ollama said ${res.status}`);
    return res.json();
  };
  const { models } = (await ask("/api/tags")) as { models: { name: string }[] };
  const can = await Promise.all(models.map(({ name }) => ask("/api/show", { model: name }).then(
    (r) => (r.capabilities ?? []) as string[],
    (): string[] => [],
  )));
  const seeing = models.flatMap(({ name }, i) =>
    can[i].includes("vision") ? [{ id: name, name, thinks: can[i].includes("thinking"), inr: 0, inr_thinking: 0 }] : [],
  );
  return { models: seeing, start_with: seeing[0]?.id ?? null, here: true, prices_from: null };
}

/** Does something that needs your AI, and answers the server's questions until it's done. `work` gets the headers that say so. */
export async function lendYourAi<T>(send: Send, headers: Record<string, string>, work: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  const line = { "X-AI-Key": randomId() };
  const hangUp = new AbortController();
  const open = await send("/api/relay", { headers: line, signal: hangUp.signal });
  const answering = async () => {
    for await (const { event, data } of parseSSE(open.body!)) {
      if (event !== "ask") continue;
      const { id, request } = JSON.parse(data) as { id: string; request: string };
      void answer(id, request);
    }
  };
  const answer = async (id: string, request: string) => {
    const said = await fetch(`${OLLAMA}/v1/chat/completions`, { method: "POST", body: request, headers: { "Content-Type": "application/json" }, signal: hangUp.signal })
      .then(async (res) => ({ status: res.status, body: await res.text() }))
      .catch(() => ({ status: 0, body: "" }));
    if (!hangUp.signal.aborted)
      await send(`/api/relay/${id}`, { method: "POST", headers: { ...line, "Content-Type": "application/json" }, body: JSON.stringify(said) }).catch(() => {});
  };
  if (open.ok && open.body) answering().catch(() => {}); // the server says what went wrong if this line breaks
  try {
    return await work({ ...headers, ...line });
  } finally {
    hangUp.abort();
  }
}
