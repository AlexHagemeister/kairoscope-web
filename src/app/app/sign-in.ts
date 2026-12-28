// Starting to sign in, and what the person was about to do, so that they come back to it.

import type { EntryTiming } from "@/core/time";

export const SIGN_IN_COPY = {
  notWorking: "Signing in is not working right now.",
  notReached: "Could not reach Kairoscope. You can try again.",
  openingGoogle: "Opening Google.",
};

/** Longest to wait for an answer, in ms. */
const WAIT = 10_000;

/** Null when the request never got an answer. */
export function post(path: string, body: object): Promise<Response | null> {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WAIT),
  }).catch(() => null);
}

/** Goes to Google, or answers with why it could not. While the answer is null the page is on its way out. */
export async function goSignIn(say: (sentence: string) => void): Promise<string | null> {
  const response = await post("/api/auth/sign-in/social", { provider: "google", callbackURL: "/app", errorCallbackURL: "/app" });
  const answer = response?.ok ? await response.json().catch(() => null) : null;
  if (!answer?.url) return response ? SIGN_IN_COPY.notWorking : SIGN_IN_COPY.notReached;
  // Google's page can take a while to come. Safari stops drawing once it leaves, so give the
  // sentence a moment to appear first.
  say(SIGN_IN_COPY.openingGoogle);
  await new Promise((resolve) => setTimeout(resolve, 50));
  window.location.assign(answer.url);
  return null;
}

/** What someone was about to add when they had to sign in first. It stays in this tab, and not for long. */
export interface Intent {
  timing: EntryTiming;
  /** The time is only where they were, and "now" is whenever they come back. */
  now?: boolean;
  /** They said when themselves. */
  chosen?: boolean;
  /** Typed before it was known that they were signed out. */
  name?: string;
  words?: string;
  /** What they typed for when, while it has no place on the line yet. */
  when?: string;
  /** Kept on the phone already, under this name (entries-client.ts). */
  draft?: string;
}
const KEY = "kairoscope.adding";
const LATER_KEY = "kairoscope.adding-later";
const KEEPS_MS = 15 * 60_000;

export function rememberIntent(intent: Intent) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...intent, at: Date.now() }));
  } catch {
    // Then they start again.
  }
}

export function forgetIntent() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

/** What they were about to do, once. */
export function takeIntent(): Intent | null {
  try {
    const { at, ...intent } = JSON.parse(sessionStorage.getItem(KEY) ?? "null") ?? {};
    forgetIntent();
    return typeof at === "number" && Date.now() - at < KEEPS_MS ? intent : null;
  } catch {
    return null;
  }
}

/** Something typed before it was known whose it is, and closed to go on with later. It lasts as long as the tab. */
export type Later = Pick<Intent, "timing" | "name" | "words" | "when" | "chosen">;

export function notesForLater(): Later[] {
  try {
    const notes: unknown = JSON.parse(sessionStorage.getItem(LATER_KEY) ?? "[]");
    return Array.isArray(notes) ? notes : [];
  } catch {
    return [];
  }
}
export function keepForLater(note: Later) {
  try {
    sessionStorage.setItem(LATER_KEY, JSON.stringify([...notesForLater(), note]));
  } catch {}
}
/** They have an owner now, who keeps them. */
export function forgetLater() {
  try {
    sessionStorage.removeItem(LATER_KEY);
  } catch {}
}
