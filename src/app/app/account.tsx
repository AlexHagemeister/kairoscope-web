"use client";

import { useEffect, useState } from "react";
import styles from "./account.module.css";

const COPY = {
  notInvited: "Kairoscope is not open to this account yet.",
  notWorking: "Signing in is not working right now.",
  notFinished: "Signing in did not finish. You can try again.",
  stillSignedIn: "Signing out did not work. You can try again.",
};

/** What to say about the error code sign-in came back with. Only our own words are ever shown. */
function sentenceFor(code: string | null): string | null {
  // access_denied is a person pressing Cancel at Google. They know.
  if (!code || code === "access_denied") return null;
  if (code === "not_invited") return COPY.notInvited;
  if (code === "unavailable" || code === "internal_server_error") return COPY.notWorking;
  return COPY.notFinished;
}

function post(path: string, body: object) {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Signing in and out. The page itself never waits for this: it asks who is
 * signed in after the page has loaded, and any failure reads as signed out.
 */
export function Account() {
  const [state, setState] = useState<"asking" | "none" | "out" | "in">("asking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    async function ask() {
      const response = await fetch("/api/auth/get-session").catch(() => null);
      // Previews answer 404: there is no signing in there.
      const next =
        response?.status === 404
          ? "none"
          : response?.ok && (await response.json().catch(() => null))
            ? "in"
            : "out";
      if (gone) return;
      const address = new URL(window.location.href);
      setMessage(sentenceFor(address.searchParams.get("error")));
      if (address.searchParams.has("error")) {
        // So a reload does not say it again.
        address.searchParams.delete("error");
        address.searchParams.delete("error_description");
        window.history.replaceState(window.history.state, "", address);
      }
      setState(next);
    }
    void ask();
    // Coming back from Google with the back button can restore this page as it was left.
    const onShow = (event: PageTransitionEvent) => event.persisted && setBusy(false);
    window.addEventListener("pageshow", onShow);
    return () => {
      gone = true;
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  async function signIn() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await post("/api/auth/sign-in/social", {
        provider: "google",
        callbackURL: "/app",
        errorCallbackURL: "/app",
      });
      const { url } = (await response.json()) as { url?: string };
      if (!response.ok || !url) throw new Error();
      window.location.assign(url);
    } catch {
      setMessage(COPY.notWorking);
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setMessage(null);
    const response = await post("/api/auth/sign-out", {}).catch(() => null);
    if (response?.ok) setState("out");
    else setMessage(COPY.stillSignedIn);
    setBusy(false);
  }

  return (
    <div className={styles.account}>
      <p className={styles.message} role="status">
        {message}
      </p>
      {(state === "in" || state === "out") && (
        <button
          type="button"
          className={styles.control}
          disabled={busy}
          onClick={state === "in" ? signOut : signIn}
        >
          {state === "in" ? "Sign out" : "Sign in"}
        </button>
      )}
    </div>
  );
}
