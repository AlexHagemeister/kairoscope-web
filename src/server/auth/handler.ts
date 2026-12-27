import { getAuth, type Auth } from "./auth";

// The parts of Better Auth the app uses. The rest of its endpoints (changing an
// email, listing sessions, and so on) do not exist here until something needs them.
const ENDPOINTS = new Set([
  "GET /api/auth/get-session",
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/google",
  "POST /api/auth/sign-out",
]);
const CALLBACK = "/api/auth/callback/google";

const answer = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function handleAuthRequest(
  request: Request,
  auth: () => Auth | "off" | "unconfigured" = getAuth,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  let response: Response;
  try {
    const instance = auth();
    if (instance === "off" || !ENDPOINTS.has(`${request.method} ${pathname}`)) {
      return answer(404, "not_found");
    }
    response =
      instance === "unconfigured" ? answer(503, "unavailable") : await instance.handler(request);
  } catch (error) {
    console.error("auth request failed:", error instanceof Error ? error.message : "unknown error");
    response = answer(503, "unavailable");
  }
  // A person is looking at the callback's answer, so send them back to the app
  // and not to a page of JSON.
  if (pathname === CALLBACK && response.status >= 400) {
    return new Response(null, { status: 303, headers: { Location: "/app?error=unavailable" } });
  }
  return response;
}
