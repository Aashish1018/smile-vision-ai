/**
 * "Connect OpenRouter": somebody signs in there, buys credit and sets a limit, and we get a key that only this browser keeps.
 * It's their sign-in with PKCE (https://openrouter.ai/docs/guides/overview/auth/oauth): whoever else sees the code on its way
 * can't do anything with it.
 */
const SITE = "https://openrouter.ai";
const PENDING = "smileos.openrouter";
/** What we suggest there. Both can be changed before saying yes. */
const LIMIT = { limit: "5", expiration: "90-days" };

const text = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => text(crypto.getRandomValues(new Uint8Array(32)));

/** Browsers only do the maths for this on https and on the computer itself. */
export const canConnect = () => Boolean(globalThis.crypto?.subtle);

/** They send people back to this computer or to a proper https address. For any other, they show a code to copy. */
export const comesBack = ({ protocol, hostname, port }: Location = window.location) => hostname === "localhost" || (protocol === "https:" && !port);

/** Where to go to say yes. */
export async function signIn(here: Location = window.location): Promise<string> {
  const verifier = random();
  const state = random();
  const challenge = text(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  sessionStorage.setItem(PENDING, JSON.stringify({ verifier, state }));
  const query = new URLSearchParams({
    ...(comesBack(here) && { callback_url: here.origin + here.pathname, state }),
    code_challenge: challenge,
    code_challenge_method: "S256",
    key_label: "SmileOS",
    ...LIMIT,
  });
  return `${SITE}/auth?${query}`;
}

/** The key for a code. A code works once and for ten minutes. */
export async function keyFor(code: string): Promise<string> {
  const { verifier } = JSON.parse(sessionStorage.getItem(PENDING) ?? "{}") as { verifier?: string };
  sessionStorage.removeItem(PENDING);
  const res =
    verifier &&
    (await fetch(`${SITE}/api/v1/auth/keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
    }).catch(() => null));
  const key = res && res.ok ? ((await res.json()) as { key?: string }).key : undefined;
  if (!key) throw new Error("That didn't work. A code is good for one try within ten minutes, so please connect once more");
  return key;
}

/** Somebody who has just come back from there: the code in the address, which is taken out of it at once. */
export function returned(): string | null {
  const { search, pathname, hash } = window.location;
  const query = new URLSearchParams(search);
  const code = query.get("code");
  const { state } = JSON.parse(sessionStorage.getItem(PENDING) ?? "{}") as { state?: string };
  if (!code || !state) return null;
  window.history.replaceState(window.history.state, "", pathname + hash);
  return query.get("state") === state ? code : null; // otherwise it's an answer to somebody else's question
}
