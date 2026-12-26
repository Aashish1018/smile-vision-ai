/**
 * Which AI looks at a photo. This browser remembers it, keys included, and nobody else does: a key goes along with each
 * request that needs it, and the server forgets it again (services/api, llm/providers.py).
 */
import { useMemo, useSyncExternalStore } from "react";

export interface AiChoice {
  provider: "local" | "yours" | "google" | "openai" | "anthropic" | "openrouter";
  /** Empty for the one that the server is set up with. */
  model: string;
  key?: string;
  /** Let it think before it answers. */
  think: boolean;
}
export type AiProvider = AiChoice["provider"];

export const AI_NAMES: Record<AiProvider, string> = {
  local: "This computer",
  yours: "Your computer",
  google: "Google",
  openai: "OpenAI",
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
};

/** Going back and forth between two of them shouldn't mean pasting a key again, so each keeps its last pick. */
interface Kept {
  at: AiProvider;
  picks: Partial<Record<AiProvider, AiChoice>>;
}

const STORE = "smileos.ai";
const listeners = new Set<() => void>();
let memory = ""; // where storage is blocked, a choice lasts until the page is closed

const raw = () => {
  try {
    return localStorage.getItem(STORE) ?? "";
  } catch {
    return memory;
  }
};

function read(text: string): Kept {
  try {
    const kept = JSON.parse(text) as Kept;
    if (kept.at in AI_NAMES && kept.picks) return kept;
  } catch {
    /* nothing chosen yet, or it's from another time */
  }
  return { at: "local", picks: {} };
}

function write(kept: Kept) {
  memory = JSON.stringify(kept);
  try {
    localStorage.setItem(STORE, memory);
  } catch {
    /* see `memory` */
  }
  listeners.forEach((tell) => tell());
}

const pickOf = (kept: Kept, provider = kept.at): AiChoice => kept.picks[provider] ?? { provider, model: "", think: false };

/** What was picked. Until somebody picks, that's the server's own AI: "local", without a model. */
export const aiChoice = (): AiChoice => pickOf(read(raw()));

export function saveAiChoice(choice: AiChoice) {
  const { picks } = read(raw());
  write({ at: choice.provider, picks: { ...picks, [choice.provider]: choice } });
}

/** Back to whatever was picked there last. */
export const goToAi = (provider: AiProvider) => saveAiChoice(pickOf(read(raw()), provider));

/** Takes a key out of this browser, and goes back to the server's own AI. */
export function forgetAi(provider: AiProvider) {
  const { picks } = read(raw());
  write({ at: "local", picks: { ...picks, [provider]: undefined } });
}

/** Whether a photo can be sent off like this. A company needs a key and a model first, and your own computer a model. */
export const aiReady = ({ provider, model, key }: AiChoice) => provider === "local" || Boolean(model && (key || provider === "yours"));

/** For every request that ends up at an AI. Empty means the server's own. */
export function aiHeaders(choice = aiChoice()): Record<string, string> {
  if (!choice.model || !aiReady(choice)) return {};
  return {
    "X-AI-Provider": choice.provider,
    "X-AI-Model": choice.model,
    "X-AI-Think": choice.think ? "1" : "0",
    ...(choice.key && { "X-AI-Key": choice.key }),
  };
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  window.addEventListener("storage", tell); // picked in another tab
  return () => {
    listeners.delete(tell);
    window.removeEventListener("storage", tell);
  };
}

/** What's picked now, or what was picked last at one company. Its key stays when somebody goes back to this computer. */
export function useAiChoice(provider?: AiProvider): AiChoice {
  const text = useSyncExternalStore(subscribe, raw);
  return useMemo(() => pickOf(read(text), provider), [text, provider]);
}
