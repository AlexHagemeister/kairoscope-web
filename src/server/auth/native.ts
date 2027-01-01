// Signing in from the iPhone app. src/app/api/v1/API.md, "Signing in from a
// native app", is the contract: change them together.
//
// The app opens START in the system's sign-in sheet. Google's web sign-in runs as
// it always does, and its callback sends the person back to the app with a code,
// which the app trades for a session of its own. Two things keep that safe:
//   - The code alone is worth nothing. The trade also needs the secret whose
//     hash (the challenge) came with START, and only the app that began has it.
//   - Whoever is signed in to this browser does not count. Every code comes from
//     a fresh trip to Google, where the person picks the account.

import { createHash, randomBytes } from "node:crypto";
import { isAPIError } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { readBody } from "@/server/api";
import { NOT_INVITED, type Auth } from "./auth";
import { signToken } from "./token";

export const START = "/api/auth/native/start";
export const TRADE = "/api/auth/native/token";

/**
 * The only address a code is ever sent to. It is fixed here, and nothing in a
 * request can change it. Better Auth's trustedOrigins does not hold it, so a web
 * sign-in cannot end there.
 */
export const APP_ADDRESS = "dev.alexhagemeister.kairoscope:/signed-in";

/**
 * Where Better Auth believes it sends the person after Google. No such endpoint
 * exists: the callback's answer is caught on its way out (see backToApp).
 */
const RETURN = "/api/auth/native/return";
const CODE_LASTS_MS = 60_000;

const sha256 = (text: string) => createHash("sha256").update(text).digest("base64url");
const identifierOf = (code: string) => `native-code:${sha256(code)}`;
const NO_STORE = { "Cache-Control": "no-store" };
export const answer = (status: number, body: object) => Response.json(body, { status, headers: NO_STORE });

/** What the app sends at the start: the hash of its secret, and a value it gets back unchanged. */
export interface Asked {
  challenge: string;
  state: string;
}

export function readAsked(params: URLSearchParams): Asked | null {
  const challenge = params.get("challenge") ?? "";
  const state = params.get("state") ?? "";
  return /^[\w-]{43}$/.test(challenge) && /^[\w-]{22,128}$/.test(state) ? { challenge, state } : null;
}

export const toApp = (state: string, result: { code: string } | { error: string }) =>
  new Response(null, {
    status: 302,
    headers: { ...NO_STORE, Location: `${APP_ADDRESS}?${new URLSearchParams({ ...result, state })}` },
  });

/** Shows that START began a sign-in. The web's own way to begin one takes any address on this site to return to. */
const proofOf = async (auth: Auth, { challenge, state }: Asked) =>
  makeSignature(`native ${challenge} ${state}`, (await auth.$context).secret);

/** GET START: on to Google, exactly as the web's "Sign in" goes there. */
export async function startForApp(auth: Auth, request: Request, asked: Asked): Promise<Response> {
  const back = `${RETURN}?${new URLSearchParams({ ...asked, proof: await proofOf(auth, asked) })}`;
  const headers = new Headers({ "content-type": "application/json" });
  // The address it is reached at, and who to count the attempt against. Never the browser's cookie.
  for (const name of ["host", "x-forwarded-for"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const response = await auth.handler(
    new Request(new URL("/api/auth/sign-in/social", request.url), {
      method: "POST",
      headers,
      body: JSON.stringify({ provider: "google", callbackURL: back, errorCallbackURL: back }),
    }),
  );
  const { url } = response.ok ? ((await response.json()) as { url?: string }) : {};
  if (!url) return toApp(asked.state, { error: "unavailable" });
  const onward = new Response(null, { status: 302, headers: { ...NO_STORE, Location: url } });
  // Ties what follows to this browser. Google's answer is refused in any other.
  for (const cookie of response.headers.getSetCookie()) onward.headers.append("set-cookie", cookie);
  return onward;
}

/** What the app is told of a sign-in that failed. API.md lists these. */
function errorForApp(code: string): string {
  if (code === "access_denied") return "cancelled";
  if (code === NOT_INVITED || code === "different_google_account") return code;
  return code === "internal_server_error" ? "unavailable" : "not_finished";
}

/**
 * Better Auth's answer to Google's callback, turned into the way back to the app.
 * Null when the sign-in was not begun by the app.
 */
export async function backToApp(auth: Auth, request: Request, response: Response): Promise<Response | null> {
  const location = new URL(response.headers.get("location") ?? "/", request.url);
  if (location.pathname !== RETURN) return null;
  const asked = readAsked(location.searchParams);
  if (!asked || location.searchParams.get("proof") !== (await proofOf(auth, asked))) return null;
  const error = location.searchParams.get("error");
  if (error !== null) return toApp(asked.state, { error: errorForApp(error) });

  // Better Auth has opened a session for this browser. Its cookie is not passed
  // on, so the browser stays as it was, and the session goes: the app gets its own.
  const [token] = response.headers.getSetCookie().flatMap((cookie) => /^[^=]*session_token=(\w+)/.exec(cookie)?.[1] ?? []);
  if (!token) return toApp(asked.state, { error: "not_finished" });
  try {
    const { internalAdapter } = await auth.$context;
    // It goes whether or not it could be read, and before anything else can fail.
    const opened = await internalAdapter.findSession(token).finally(() => internalAdapter.deleteSession(token));
    if (!opened) return toApp(asked.state, { error: "not_finished" });
    return await giveCode(auth, opened.user.id, asked);
  } catch (error) {
    logFailure(error);
    return toApp(asked.state, { error: "unavailable" });
  }
}

/** Sends a person who has just shown who they are back to the app, with a code. Only its hash is kept. */
export async function giveCode(auth: Auth, userId: string, { challenge, state }: Asked): Promise<Response> {
  const code = randomBytes(32).toString("base64url");
  await (await auth.$context).internalAdapter.createVerificationValue({
    identifier: identifierOf(code),
    value: JSON.stringify({ userId, challenge }),
    expiresAt: new Date(Date.now() + CODE_LASTS_MS),
  });
  return toApp(state, { code });
}

/** POST TRADE: a code and the secret behind its challenge, for a session. */
export async function tradeCode(auth: Auth, request: Request): Promise<Response> {
  const { code, verifier } = (await readBody(request)) ?? {};
  if (typeof code !== "string" || typeof verifier !== "string" || !/^[\w.~-]{43,128}$/.test(verifier)) {
    return answer(400, { error: "invalid_request" });
  }
  const { internalAdapter, secret } = await auth.$context;
  // One statement deletes the code and hands it over, so of two trades at once
  // only one gets it. It answers null for a code that is too old. A wrong
  // verifier uses the code up too.
  const kept = await internalAdapter.consumeVerificationValue(identifierOf(code));
  const { userId, challenge } = kept ? (JSON.parse(kept.value) as { userId: string; challenge: string }) : {};
  // The same answer whatever was wrong, which tells someone guessing nothing.
  if (!userId || challenge !== sha256(verifier)) return answer(400, { error: "invalid_code" });

  let session;
  try {
    // auth.ts looks at the list again here.
    session = await internalAdapter.createSession(userId, false, { userAgent: request.headers.get("user-agent") ?? "" });
  } catch (error) {
    if (isAPIError(error) && error.body?.code === NOT_INVITED) return answer(403, { error: NOT_INVITED });
    throw error;
  }
  const user = await internalAdapter.findUserById(userId);
  if (!user) throw new Error("the person is gone");
  return answer(200, {
    token: await signToken(session.token, secret),
    user: { id: user.id, name: user.name, email: user.email },
  });
}

export const logFailure = (error: unknown) =>
  console.error("auth request failed:", error instanceof Error ? error.message : "unknown error");
