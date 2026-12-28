// The Better Auth instance. Users, sessions, and Google accounts live in our
// own Postgres. Built on first use, so the build needs no secret or database.

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { getDb, type Db } from "@/server/db/client";
import { withoutValues } from "@/server/db/errors";
import { accounts, sessions, users, verifications } from "@/server/db/schema";
import { mayUseKairoscope } from "./allowlist";
import type { DevLoginEnv } from "./dev-gate";

const DAY = 60 * 60 * 24;

/** The error code in the address a person returns to when their email is not on the list. */
export const NOT_INVITED = "not_invited";

export function devLoginEnv(): DevLoginEnv {
  return {
    // Keep this exact text. See DevLoginEnv.
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    databaseUrl: process.env.DATABASE_URL,
  };
}

const isAllowed = (email: string) =>
  mayUseKairoscope(email, { ...devLoginEnv(), allowedEmails: process.env.ALLOWED_EMAILS });

// The message reaches the address bar, so it never holds the email.
const notInvited = () =>
  new APIError("FORBIDDEN", { code: NOT_INVITED, message: "This account is not on the list" });

/**
 * Better Auth has no hook for reading a session, so this sits under it: a
 * session whose user is not on the list reads as no session at all. Signing in,
 * signing out, and every "who is asking" look a session up this way. Listing
 * all of a person's sessions does not (findMany), so gate that before exposing it.
 */
function gatedAdapter(db: Db): ReturnType<typeof drizzleAdapter> {
  const open = drizzleAdapter(db, {
    provider: "pg",
    schema: { user: users, session: sessions, account: accounts, verification: verifications },
  });
  return (options) => {
    const adapter = open(options);
    // Better Auth logs a failed query's error whole, so none may hold a person's data.
    const quiet = Object.fromEntries(
      Object.entries(adapter).map(([name, value]) => [
        name,
        typeof value === "function" && name !== "transaction"
          ? (...args: unknown[]) => withoutValues(async () => (value as (...args: unknown[]) => unknown)(...args))
          : value,
      ]),
    ) as typeof adapter;
    const gated: typeof adapter = {
      ...quiet,
      // Better Auth creates a user and account through this. Its own version
      // would hand over the adapter underneath, without the two guards here.
      transaction: (run) => run(gated),
      async findOne<T>(query: Parameters<typeof adapter.findOne>[0]): Promise<T | null> {
        const row = await quiet.findOne<T>(query);
        if (query.model !== "session" || !row) return row;
        const { user } = row as { user?: { email?: string } | null };
        return user?.email && isAllowed(user.email) ? row : null;
      },
    };
    return gated;
  };
}

export function createAuth(db: Db, secret: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  return betterAuth({
    secret,
    // Google sends people back to <origin>/api/auth/callback/google. Agents run
    // dev servers on many ports, so in development the origin is whichever
    // localhost port was asked.
    baseURL: process.env.BETTER_AUTH_URL || { allowedHosts: ["localhost:*"], protocol: "http" },
    basePath: "/api/auth",
    database: gatedAdapter(db),
    // Without the keys, everything but Google still works. The dev login needs that.
    socialProviders:
      clientId && clientSecret
        ? {
            google: {
              clientId,
              clientSecret,
              prompt: "select_account",
              // A person who changes their Google address keeps their account.
              overrideUserInfoOnSignIn: true,
            },
          }
        : {},
    // Lasts 60 days past its last use, renewed at most once a day. Leave the
    // cookie cache off: it would answer without looking at the list.
    session: { expiresIn: 60 * DAY, updateAge: DAY },
    // Google's tokens are of no use here, so they are never stored.
    account: { updateAccountOnSignIn: false },
    onAPIError: { errorURL: "/app" },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // An unverified address proves nothing about who is asking.
            if (!user.emailVerified || !isAllowed(user.email)) throw notInvited();
          },
        },
        update: {
          before: async (user) => {
            // The same rule for the address Google gives when someone returns.
            if (user.email === undefined) return;
            if (!user.emailVerified || !isAllowed(user.email)) throw notInvited();
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            // Better Auth joins a new Google account to whoever has the same
            // address. An address can pass to someone else, who must not get the
            // first person's entries. A person with no Google account yet is
            // one whose first sign-in stopped halfway, and may finish it.
            const [other] = await withoutValues(async () =>
              db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, account.userId)),
            );
            if (other) {
              throw new APIError("FORBIDDEN", {
                code: "different_google_account",
                message: "This address belongs to another Google account",
              });
            }
            return { data: { accessToken: null, refreshToken: null, idToken: null } };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [user] = await withoutValues(async () =>
              db.select({ email: users.email }).from(users).where(eq(users.id, session.userId)),
            );
            if (!user || !isAllowed(user.email)) throw notInvited();
          },
        },
      },
    },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;

let auth: Auth | undefined;

/**
 * "off" on Vercel anywhere but the live site: previews have no sign-in.
 * "unconfigured" when a variable is missing, which must never reach Better
 * Auth, because without a secret it signs cookies with a published default.
 */
export function getAuth(): Auth | "off" | "unconfigured" {
  const { nodeEnv, vercelEnv, databaseUrl } = devLoginEnv();
  if (vercelEnv && vercelEnv !== "production") return "off";
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || !databaseUrl) return "unconfigured";
  if (!process.env.BETTER_AUTH_URL && nodeEnv !== "development") return "unconfigured";
  auth ??= createAuth(getDb(), secret);
  return auth;
}
