import { getAuth, type Auth } from "./auth";
import {
  answer, backToApp, logFailure, readAsked, START, startForApp, toApp, TRADE, tradeCode,
} from "./native";
import { headersForToken } from "./token";

const SESSION = "/api/auth/get-session";
const CALLBACK = "/api/auth/callback/google";
const SIGN_OUT = "/api/auth/sign-out";

// The parts of Better Auth the app uses, and the two of our own for the iPhone
// app. The rest of Better Auth's endpoints (changing an email, listing sessions,
// and so on) do not exist here until something needs them.
const ENDPOINTS = new Set([
  `GET ${SESSION}`,
  "POST /api/auth/sign-in/social",
  `GET ${CALLBACK}`,
  `POST ${SIGN_OUT}`,
  `GET ${START}`,
  `POST ${TRADE}`,
]);

export async function handleAuthRequest(
  request: Request,
  auth: () => Auth | "off" | "unconfigured" = getAuth,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  let response: Response;
  try {
    const instance = auth();
    if (instance === "off" || !ENDPOINTS.has(`${request.method} ${pathname}`)) {
      return answer(404, { error: "not_found" });
    }
    response = instance === "unconfigured" ? answer(503, { error: "unavailable" }) : await respond(instance, request, pathname);
  } catch (error) {
    logFailure(error);
    response = answer(503, { error: "unavailable" });
  }
  // A person is looking at the answers to these two, so send them back to where
  // they came from and not to a page of JSON.
  if (pathname === CALLBACK && response.status >= 400) {
    return new Response(null, { status: 303, headers: { Location: "/app?error=unavailable" } });
  }
  if (pathname === START && response.status >= 500) {
    const asked = readAsked(new URL(request.url).searchParams);
    if (asked) return toApp(asked.state, { error: "unavailable" });
  }
  return response;
}

async function respond(auth: Auth, request: Request, pathname: string): Promise<Response> {
  if (pathname === TRADE) return tradeCode(auth, request);
  if (pathname === START) {
    // The app's sheet opens this address directly. A page that sends someone here
    // could otherwise upset a sign-in on the web that is under way. As in dev-login.ts,
    // but a browser too old to say is let through.
    if ((request.headers.get("sec-fetch-site") ?? "none") !== "none") return answer(403, { error: "another_site" });
    const asked = readAsked(new URL(request.url).searchParams);
    return asked ? startForApp(auth, request, asked) : answer(400, { error: "invalid_request" });
  }
  if (pathname === CALLBACK) {
    const response = await auth.handler(request);
    return (await backToApp(auth, request, response)) ?? response;
  }

  const forToken = pathname === SESSION || pathname === SIGN_OUT ? await headersForToken(auth, request.headers) : null;
  const response = await auth.handler(forToken ? asBrowser(request, forToken) : request);
  // Better Auth says a sign-out worked even when the session was not
  // deleted. Look, and if it is still there keep the cookie and say so.
  if (pathname === SIGN_OUT && response.ok) {
    const headers = forToken ?? request.headers;
    const left = await auth.api.getSession({ headers, query: { disableRefresh: true } });
    if (left) return answer(500, { error: "still_signed_in" });
  }
  if (!forToken) return response;
  // An app that has a token gets no cookie, or it would send both from then on.
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  return new Response(response.body, { status: response.status, headers });
}

/** A request with a token, as Better Auth wants one with a cookie. */
function asBrowser({ url, method }: Request, headers: Headers): Request {
  // These requests say nothing in their body that matters.
  for (const name of ["content-type", "content-length", "transfer-encoding"]) headers.delete(name);
  // With a cookie, Better Auth wants to hear which site a write comes from. An
  // app is no site and says nothing. What a browser does say stays as it is.
  if (!["origin", "referer", "sec-fetch-site"].some((name) => headers.has(name))) {
    headers.set("origin", new URL(process.env.BETTER_AUTH_URL || url).origin);
  }
  return new Request(url, { method, headers });
}
