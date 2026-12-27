"use client";

import { useEffect, useState } from "react";
import styles from "./account.module.css";

const COPY = {
  notInvited: "Kairoscope is not open to this account yet.",
  notWorking: "Signing in is not working right now.",
  notReached: "Could not reach Kairoscope. You can try again.",
  notFinished: "Signing in did not finish. You can try again.",
  openingGoogle: "Opening Google.",
  signingOut: "Signing out.",
  signedOut: "Signed out.",
  stillSignedIn: "Signing out did not work. You can try again.",
};

/** What to say about the error code sign-in came back with. Only our own words are ever shown. */
function sentenceFor(code: string | null): string | null {
  // access_denied is a person pressing Cancel at Google. They know.
  if (!code || code === "access_denied") return null;
  if (code === "not_invited" || code === "different_google_account") return COPY.notInvited;
  if (code === "unavailable" || code === "internal_server_error") return COPY.notWorking;
  return COPY.notFinished;
}

/** Reads the error code out of the address, and takes it out so a reload does not say it again. */
function takeErrorCode(): string | null {
  const address = new URL(window.location.href);
  const code = address.searchParams.get("error");
  if (code !== null) {
    address.searchParams.delete("error");
    address.searchParams.delete("error_description");
    window.history.replaceState(window.history.state, "", address);
  }
  return code;
}

/** Longest to wait for an answer, in ms. */
const WAIT = 10_000;

type State = "none" | "out" | "in";

async function whoIsThere(): Promise<State> {
  // Twice, since one dropped request should not tell someone they are signed out.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("/api/auth/get-session", { signal: AbortSignal.timeout(4000) });
      // Previews answer 404: there is no signing in there.
      if (response.status === 404) return "none";
      if (response.ok) return (await response.json()) ? "in" : "out";
    } catch {}
  }
  return "out";
}

/** Null when the request never got an answer. */
function post(path: string, body: object): Promise<Response | null> {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WAIT),
  }).catch(() => null);
}

/**
 * Signing in and out. The page itself never waits for this: it asks who is
 * signed in after the page has loaded, and any failure reads as signed out.
 */
export function Account() {
  const [state, setState] = useState<State | "asking">("asking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    async function arrive() {
      const code = takeErrorCode();
      if (code) setMessage(sentenceFor(code));
      const next = await whoIsThere();
      if (!gone) setState(next);
    }
    void arrive();
    // The back button can restore this page as it was left, before signing in.
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setMessage(null);
      void whoIsThere().then((next) => !gone && setState(next));
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      gone = true;
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  /** Runs one request, and says what is happening if it takes more than a second. */
  async function waitFor(request: Promise<Response | null>, slow: string) {
    setBusy(true);
    setMessage(null);
    const timer = setTimeout(() => setMessage(slow), 1000);
    const response = await request;
    clearTimeout(timer);
    return response;
  }

  async function signIn() {
    const response = await waitFor(
      post("/api/auth/sign-in/social", {
        provider: "google",
        callbackURL: "/app",
        errorCallbackURL: "/app",
      }),
      COPY.openingGoogle,
    );
    const answer = response?.ok ? await response.json().catch(() => null) : null;
    if (answer?.url) {
      // Still busy: Google's page can take a while to come. Safari stops drawing
      // once it leaves, so give the sentence a moment to appear first.
      setMessage(COPY.openingGoogle);
      await new Promise((resolve) => setTimeout(resolve, 50));
      window.location.assign(answer.url);
      return;
    }
    setMessage(response ? COPY.notWorking : COPY.notReached);
    setBusy(false);
  }

  async function signOut() {
    const response = await waitFor(post("/api/auth/sign-out", {}), COPY.signingOut);
    if (response?.ok) setState("out");
    setMessage(response?.ok ? COPY.signedOut : response ? COPY.stillSignedIn : COPY.notReached);
    setBusy(false);
  }

  return (
    <div className={styles.account}>
      <p className={styles.message} role="status">
        {message && (
          <span key={message} className={message === COPY.openingGoogle ? styles.atOnce : undefined}>
            {message}
          </span>
        )}
      </p>
      {(state === "in" || state === "out") && (
        // aria-disabled and not disabled, which would drop keyboard focus.
        <button
          type="button"
          className={styles.control}
          aria-disabled={busy}
          onClick={() => {
            if (!busy) void (state === "in" ? signOut() : signIn());
          }}
        >
          <span>{state === "in" ? "Sign out" : "Sign in"}</span>
        </button>
      )}
    </div>
  );
}
