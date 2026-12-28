// Starting to sign in.

import { rememberPerson } from "./typed-early";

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
  // Whoever comes back may be someone else.
  rememberPerson(null);
  await new Promise((resolve) => setTimeout(resolve, 50));
  window.location.assign(answer.url);
  return null;
}
