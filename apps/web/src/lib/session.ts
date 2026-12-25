/**
 * There are no accounts. Each browser keeps one random visitor id, and the API trades it for a
 * short-lived token per side of the app. Nobody signs in, but the API can still tell whose photos
 * are whose.
 */
import type { components } from "./api-types";

export type Side = components["schemas"]["MeOut"]["role"];

const VISITOR_KEY = "smileos.visitor";
const CLINIC_KEY = "smileos.clinic";

let memoryVisitor: string | null = null;
const tokens = new Map<string, Promise<string>>();

export function randomId(): string {
  // randomUUID only exists on https and localhost; the dev server is also opened over a LAN address.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

function visitorId(): string {
  try {
    const saved = localStorage.getItem(VISITOR_KEY);
    if (saved) return saved;
    const id = randomId();
    localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    return (memoryVisitor ??= randomId());
  }
}

/** The side of the app a path belongs to: `/clinic` is the dentist's, everything else the patient's. */
export function sideOf(pathname: string): Side {
  return pathname.startsWith("/clinic") ? "dentist" : "patient";
}

export function chosenClinic(): string | null {
  try {
    return localStorage.getItem(CLINIC_KEY);
  } catch {
    return null;
  }
}

export function chooseClinic(slug: string) {
  try {
    localStorage.setItem(CLINIC_KEY, slug);
  } catch {
    /* storage is blocked: the choice lasts until the page is closed */
  }
  tokens.clear();
}

/** A cached token for this side. `issue` calls the API; a failed request isn't cached. */
export function sessionToken(
  side: Side,
  issue: (email: string, side: Side) => Promise<string>,
  { fresh = false } = {},
): Promise<string> {
  if (fresh) tokens.delete(side);
  let token = tokens.get(side);
  if (!token) {
    token = issue(`${side}-${visitorId()}@example.com`, side);
    tokens.set(side, token);
    token.catch(() => tokens.delete(side));
  }
  return token;
}
