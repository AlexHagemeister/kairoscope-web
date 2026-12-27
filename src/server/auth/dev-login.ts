// The development test login. Agents cannot sign in to Google, so this opens a
// real Better Auth session for a made-up user (CLAUDE.md, "Behind sign-in, use
// a development-only test session").

import { makeSignature } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { DEV_DATABASE } from "@/server/db/target";
import { devLoginEnv, getAuth } from "./auth";
import { isDevLoginOpen, testUser } from "./dev-gate";

/** Answers GET /api/dev/login?as=<slug>. */
export async function handleDevLogin(request: Request, env = devLoginEnv()): Promise<Response> {
  if (!isDevLoginOpen(env)) return new Response("Not Found", { status: 404 });
  // A typed address or Playwright's page.goto is "none". Anything else could be
  // another site signing this browser in as someone else.
  if (request.headers.get("sec-fetch-site") !== "none") {
    return new Response("Open this address directly.", { status: 403 });
  }
  const user = testUser(new URL(request.url).searchParams.get("as") ?? "");
  if (!user) {
    return new Response("Add ?as=<slug>: 1 to 24 lowercase letters, digits, and inner dashes.", {
      status: 400,
    });
  }
  return new Response(null, {
    status: 303,
    headers: { Location: "/app", "Set-Cookie": await openSession(user) },
  });
}

async function openSession(testUser: { email: string; name: string }): Promise<string> {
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

  // The cookie Better Auth sets on a real sign-in: the token and its signature.
  const session = await context.internalAdapter.createSession(user.id);
  const { name, attributes } = context.authCookies.sessionToken;
  const value = `${session.token}.${await makeSignature(session.token, context.secret)}`;
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${attributes.path ?? "/"}`,
    `Max-Age=${context.sessionConfig.expiresIn}`,
    "HttpOnly",
    "SameSite=Lax",
  ].join("; ");
}
