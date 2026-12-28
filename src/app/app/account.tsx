"use client";

import { useEffect, useState } from "react";
import styles from "./account.module.css";
import { leave, usePerson } from "./person";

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
  const { where, note } = usePerson();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const code = takeErrorCode();
    // The address is only readable here, after the page has loaded.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (code) setMessage(sentenceFor(code));
    // The back button can restore this page as it was left, before signing in.
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setMessage(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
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
    if (response?.ok) leave();
    setMessage(response?.ok ? COPY.signedOut : response ? COPY.stillSignedIn : COPY.notReached);
    setBusy(false);
  }

  const said = message ?? note;
  return (
    <div className={styles.account}>
      <p className={styles.message} role="status">
        {said && (
          <span key={said} className={said === COPY.openingGoogle ? styles.atOnce : undefined}>
            {said}
          </span>
        )}
      </p>
      {(where === "in" || where === "out") && (
        // aria-disabled and not disabled, which would drop keyboard focus.
        <button
          type="button"
          className={styles.control}
          aria-disabled={busy}
          onClick={() => {
            if (!busy) void (where === "in" ? signOut() : signIn());
          }}
        >
          <span>{where === "in" ? "Sign out" : "Sign in"}</span>
        </button>
      )}
    </div>
  );
}
