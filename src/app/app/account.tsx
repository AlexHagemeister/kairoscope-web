"use client";

import { useEffect, useState } from "react";
import styles from "./account.module.css";
import { Deliberate } from "./add/deliberate";
import { leave, SIGNED_OUT, usePerson } from "./person";
import { goSignIn, post, SIGN_IN_COPY } from "./sign-in";

const COPY = {
  notInvited: "Kairoscope is not open to this account yet.",
  ...SIGN_IN_COPY,
  notFinished: "Signing in did not finish. You can try again.",
  signingOut: "Signing out.",
  signedOut: "Signed out.",
  stillSignedIn: "Signing out did not work. You can try again.",
};

/** What happened, and is over. It leaves by itself, and what is still true stays. */
const OVER = [COPY.notInvited, COPY.notFinished, COPY.signedOut, COPY.stillSignedIn, SIGNED_OUT];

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

/**
 * Signing in and out. The page itself never waits for this: it asks who is
 * signed in after the page has loaded, and any failure reads as signed out.
 */
export function useAccount() {
  const { where, note, email } = usePerson();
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
  async function waitFor<T>(request: Promise<T>, slow: string): Promise<T> {
    setBusy(true);
    setMessage(null);
    const timer = setTimeout(() => setMessage(slow), 1000);
    const response = await request;
    clearTimeout(timer);
    return response;
  }

  async function signIn() {
    const problem = await waitFor(goSignIn(setMessage), COPY.openingGoogle);
    if (!problem) return; // Still busy: the page is leaving.
    setMessage(problem);
    setBusy(false);
  }

  async function signOut() {
    const response = await waitFor(post("/api/auth/sign-out", {}), COPY.signingOut);
    if (response?.ok) leave();
    setMessage(response?.ok ? COPY.signedOut : response ? COPY.stillSignedIn : COPY.notReached);
    setBusy(false);
  }

  const said = message ?? note;
  /** The sentence that has left. Said again, it shows again. */
  const [left, setLeft] = useState<string | null>(null);
  if (left !== null && left !== said) setLeft(null);
  return {
    where,
    email,
    busy,
    said: said === left ? null : said,
    onLeft: () => setLeft(said),
    press: () => {
      if (!busy) void (where === "in" ? signOut() : signIn());
    },
  };
}
export type AccountState = ReturnType<typeof useAccount>;

/** What there is to say about signing in, and about entries that do not come. */
export function AccountSays({ said, onLeft }: AccountState) {
  return said && (
    <span
      key={said}
      className={`${styles.said} ${said === COPY.openingGoogle ? styles.atOnce : OVER.includes(said) ? styles.leaves : ""}`}
      onAnimationEnd={({ animationName }) => animationName.includes("leave") && onLeft()}
    >
      {said}
    </span>
  );
}

/**
 * On the line's screen: what there is to say, and the way in for someone whose own life is not there because nobody
 * is signed in. Signed in there is no control. Signing out is on the page behind the wheel.
 */
export function Account({ account }: { account: AccountState }) {
  return (
    <div className={styles.account}>
      <p data-message className={styles.message} role="status">
        <AccountSays {...account} />
      </p>
      {account.where === "out" && (
        // aria-disabled and not disabled, which would drop keyboard focus.
        // An opened photo's "close" stands right over it, and a double-tap there is not about signing in.
        <Deliberate data-account className={styles.control} aria-disabled={account.busy} onClick={account.press}>
          <span>Sign in</span>
        </Deliberate>
      )}
    </div>
  );
}
