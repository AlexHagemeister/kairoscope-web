// The iPhone app's token: a session like the web's, sent as
// "Authorization: Bearer" where a browser sends its cookie.

import { makeSignature } from "better-auth/crypto";
import type { Auth } from "./auth";

/** A session's token as it leaves the server, in the cookie and to the app. What the database holds does not work without the signature. */
export const signToken = async (token: string, secret: string) => `${token}.${await makeSignature(token, secret)}`;

/**
 * The headers to ask Better Auth with when a request carries a token, or null
 * when it does not. The token takes the cookie's place, signature and all, so
 * everything after this is the same for both. A cookie sent along with a token
 * is never read, not even when the token is no good.
 *
 * Better Auth's bearer plugin does nearly this. But it falls back to the cookie
 * when the token is bad, and it puts the web's own token in a response header
 * that scripts can read.
 */
export async function headersForToken(auth: Auth, headers: Headers): Promise<Headers | null> {
  const sent = headers.get("authorization") ?? "";
  if (!/^bearer(\s|$)/i.test(sent)) return null;
  const { name } = (await auth.$context).authCookies.sessionToken;
  const asked = new Headers(headers);
  asked.delete("authorization");
  asked.set("cookie", `${name}=${encodeURIComponent(sent.slice("bearer".length).trim())}`);
  return asked;
}
