import { afterEach, describe, expect, it, vi } from "vitest";
import { lendYourAi, yourModels } from "./yours";

const json = (said: unknown) => new Response(JSON.stringify(said));
afterEach(() => vi.unstubAllGlobals());

describe("the AI on your own computer", () => {
  it("offers the models that can see", async () => {
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      url.endsWith("/api/tags")
        ? json({ models: [{ name: "llama" }, { name: "qwen3-vl:4b" }] })
        : json({ capabilities: String(init!.body).includes("qwen") ? ["completion", "vision"] : ["completion"] }),
    );
    expect(await yourModels()).toMatchObject({ models: [{ id: "qwen3-vl:4b", inr: 0, thinks: false }], start_with: "qwen3-vl:4b", here: true });
  });

  it("takes the server's question to Ollama, brings the answer back, and hangs up", async () => {
    const ollama = vi.fn(async () => json({ choices: [] }));
    vi.stubGlobal("fetch", ollama);
    let brought: (init: RequestInit) => void;
    const answered = new Promise<RequestInit>((done) => (brought = done));
    let line = "";
    let hungUp: AbortSignal;
    const send = async (path: string, init: RequestInit = {}) => {
      const { "X-AI-Key": key } = init.headers as Record<string, string>;
      if (path === "/api/relay") {
        line = key;
        hungUp = init.signal!;
        return new Response('event: ask\ndata: {"id":"q1","request":"{\\"model\\":\\"m\\"}"}\n\n');
      }
      expect([path, key]).toEqual(["/api/relay/q1", line]);
      brought(init);
      return new Response(null, { status: 204 });
    };
    const done = await lendYourAi(send, { "X-AI-Provider": "yours" }, async (headers) => {
      expect(headers).toEqual({ "X-AI-Provider": "yours", "X-AI-Key": line });
      expect(JSON.parse((await answered).body as string)).toEqual({ status: 200, body: '{"choices":[]}' });
      return "a plan";
    });
    expect(done).toBe("a plan");
    expect(line.length).toBeGreaterThanOrEqual(32);
    expect(ollama).toHaveBeenCalledWith("http://localhost:11434/v1/chat/completions", expect.objectContaining({ body: '{"model":"m"}' }));
    expect(hungUp!.aborted).toBe(true);
  });

  it("says that nobody's there when Ollama isn't running", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(yourModels()).rejects.toThrow();
  });
});
