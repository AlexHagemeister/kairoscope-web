// The development test login. Agents cannot sign in to Google, so this opens a
// real Better Auth session for a made-up user (CLAUDE.md, "Behind sign-in, use
// a development-only test session").

import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { DEV_DATABASE } from "@/server/db/target";
import { devLoginEnv, getAuth, type Auth } from "./auth";
import { isDevLoginOpen, testUser } from "./dev-gate";
import { giveCode, readAsked } from "./native";
import { signToken } from "./token";

/**
 * Answers GET /api/dev/login?as=<slug>. With the `challenge` and `state` the
 * iPhone app starts with, it stands in for Google there: the browser is not
 * signed in, and the app gets a code to trade, as from the real way.
 */
export async function handleDevLogin(request: Request, env = devLoginEnv()): Promise<Response> {
  if (!isDevLoginOpen(env)) return new Response("Not Found", { status: 404 });
  // A typed address or Playwright's page.goto is "none". Anything else could be
  // another site signing this browser in as someone else.
  if (request.headers.get("sec-fetch-site") !== "none") {
    return new Response("Open this address directly.", { status: 403 });
  }
  const { searchParams } = new URL(request.url);
  const user = testUser(searchParams.get("as") ?? "");
  if (!user) {
    return new Response("Add ?as=<slug>: 1 to 24 lowercase letters, digits, and inner dashes.", {
      status: 400,
    });
  }
  const forApp = searchParams.has("challenge") || searchParams.has("state");
  const asked = readAsked(searchParams);
  if (forApp && !asked) return new Response("The challenge or the state is not right.", { status: 400 });
  const { auth, id } = await findOrMake(user);
  if (asked) return giveCode(auth, id, asked);
  return new Response(null, {
    status: 303,
    headers: { Location: "/app", "Set-Cookie": await openSession(auth, id) },
  });
}

async function findOrMake(testUser: { email: string; name: string }): Promise<{ auth: Auth; id: string }> {
  // The URL named the right database. Ask the database itself too.
  const { rows } = await getDb().execute<{ name: string }>(sql`select current_database() as name`);
  if (rows[0]?.name !== DEV_DATABASE) throw new Error("Dev login refused: not the dev database");

  const auth = getAuth();
  if (typeof auth === "string") throw new Error("Dev login refused: BETTER_AUTH_SECRET is not set");
  const context = await auth.$context;
  const find = async () =>
    (await context.internalAdapter.findUserByEmail(testUser.email))?.user ?? null;
  const user =
    (await find()) ??
    (await context.internalAdapter
      .createUser({ ...testUser, emailVerified: true }, { method: "dev-login" })
      // Two requests at once: the other one made the user.
      .catch(async (error) => {
        const other = await find();
        if (!other) throw error;
        return other;
      }));
  return { auth, id: user.id };
}

async function openSession(auth: Auth, userId: string): Promise<string> {
  const context = await auth.$context;
  // The cookie Better Auth sets on a real sign-in: the token and its signature.
  const session = await context.internalAdapter.createSession(userId);
  const { name, attributes } = context.authCookies.sessionToken;
  const value = await signToken(session.token, context.secret);
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${attributes.path ?? "/"}`,
    `Max-Age=${context.sessionConfig.expiresIn}`,
    "HttpOnly",
    "SameSite=Lax",
  ].join("; ");
}
