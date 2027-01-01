import { getAuth } from "./auth";
import { headersForToken } from "./token";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
}

/**
 * Who is asking, from the session cookie or the app's token in a request's
 * headers, or null when signed out. Everything that reads or writes a person's entries starts here.
 */
export async function currentUser(headers: Headers, find: typeof getAuth = getAuth): Promise<CurrentUser | null> {
  const auth = find();
  if (typeof auth === "string") return null;
  // No renewal here, since this cannot hand the browser the renewed cookie.
  // The page's own call to /api/auth/get-session does that.
  const asked = (await headersForToken(auth, headers)) ?? headers;
  const session = await auth.api.getSession({ headers: asked, query: { disableRefresh: true } });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}

/**
 * Whether a page on another site sent this request, using the cookie of whoever
 * has that page open. SameSite cookies already stop most of these, but not one
 * from another address under the same domain. A browser says where every write
 * comes from. A request that says nothing is not from a browser, and nobody can
 * be tricked into sending it.
 */
export function isFromAnotherSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) return site !== "same-origin";
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  const host = request.headers.get("host") ?? new URL(request.url).host;
  return !URL.canParse(origin) || new URL(origin).host !== host;
}
