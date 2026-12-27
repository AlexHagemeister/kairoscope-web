import { getAuth } from "./auth";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
}

/**
 * Who is asking, from the session cookie in a request's headers, or null when
 * signed out. Everything that reads or writes a person's entries starts here.
 */
export async function currentUser(headers: Headers): Promise<CurrentUser | null> {
  const auth = getAuth();
  if (typeof auth === "string") return null;
  // No renewal here, since this cannot hand the browser the renewed cookie.
  // The page's own call to /api/auth/get-session does that.
  const session = await auth.api.getSession({ headers, query: { disableRefresh: true } });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}
