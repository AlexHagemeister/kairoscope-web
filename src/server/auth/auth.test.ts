import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { accounts, sessions, users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { createAuth, getAuth, type Auth } from "./auth";
import { handleAuthRequest } from "./handler";
import { currentUser } from "./session";

const ORIGIN = "https://kairoscope.test";
const NAMES = [
  "ALLOWED_EMAILS", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "DATABASE_URL", "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET", "NODE_ENV", "VERCEL_ENV",
];
const env = process.env as Record<string, string | undefined>;
const saved = Object.fromEntries(NAMES.map((name) => [name, env[name]]));
const setEnv = (values: Record<string, string | undefined>) => {
  for (const name of NAMES) {
    if (values[name] === undefined) delete env[name];
    else env[name] = values[name];
  }
};
const LIVE = {
  ALLOWED_EMAILS: "ada@example.com",
  BETTER_AUTH_SECRET: "a-secret-made-up-for-this-test-only-0123456789",
  BETTER_AUTH_URL: ORIGIN,
  DATABASE_URL: "postgresql://u:p@host.invalid/neondb",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  NODE_ENV: "production",
  VERCEL_ENV: "production",
};

let db: Db;
let auth: Auth;
let quiet: ReturnType<typeof spyOn>[];
beforeAll(async () => void (await emptyDatabase()), 60_000);
beforeEach(async () => {
  setEnv(LIVE);
  db = await emptyDatabase();
  auth = createAuth(db, LIVE.BETTER_AUTH_SECRET);
  quiet = [spyOn(console, "error"), spyOn(console, "warn")].map((spy) => spy.mockImplementation(() => {}));
});
afterEach(() => quiet.forEach((spy) => spy.mockRestore()));
afterAll(() => setEnv(saved));

const call = (method: string, pathname: string, cookie = "", body?: object) =>
  handleAuthRequest(
    new Request(`${ORIGIN}/api/auth${pathname}`, {
      method,
      headers: { cookie, origin: ORIGIN, ...(body ? { "content-type": "application/json" } : {}) },
      body: body && JSON.stringify(body),
    }),
    () => auth,
  );
const cookies = (response: Response) =>
  response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");

/** Signs in through the real endpoints, with only Google's token server replaced. */
async function signIn(email: string, verified = true, googleId = `google-${email}`) {
  const start = await call("POST", "/sign-in/social", "", {
    provider: "google", callbackURL: "/app", errorCallbackURL: "/app",
  });
  const { url } = (await start.json()) as { url: string };
  const claims = Buffer.from(
    JSON.stringify({ sub: googleId, email, email_verified: verified, name: "Test" }),
  ).toString("base64url");
  const google = spyOn(globalThis, "fetch").mockImplementation((async (input: URL | string) => {
    expect(String(input)).toBe("https://oauth2.googleapis.com/token");
    return Response.json({
      access_token: "access", refresh_token: "refresh", token_type: "Bearer", expires_in: 3600,
      id_token: `${Buffer.from('{"alg":"RS256"}').toString("base64url")}.${claims}.c2ln`,
    });
  }) as unknown as typeof fetch);
  try {
    const state = new URL(url).searchParams.get("state");
    const back = await call("GET", `/callback/google?code=c&state=${state}`, cookies(start));
    return { location: back.headers.get("location"), cookie: cookies(back) };
  } finally {
    google.mockRestore();
  }
}
const whoIs = async (cookie: string) => (await call("GET", "/get-session", cookie)).json();

describe("signing in with Google", () => {
  test("someone on the list gets an account and a session, and Google's tokens are not kept", async () => {
    const { location, cookie } = await signIn("ada@example.com");
    expect(location).toBe("/app");
    expect(await whoIs(cookie)).toMatchObject({ user: { email: "ada@example.com" } });
    // Again, as a returning person.
    expect((await signIn("ada@example.com")).location).toBe("/app");
    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(accounts)).toMatchObject([
      { providerId: "google", accessToken: null, refreshToken: null, idToken: null },
    ]);
  });

  test.each([
    ["someone not on the list", "eve@example.com", true, "ada@example.com"],
    ["an address Google has not verified", "ada@example.com", false, "ada@example.com"],
    ["anyone, when the list is empty", "ada@example.com", true, ""],
    ["anyone, when there is no list", "ada@example.com", true, undefined],
  ])("%s goes back to /app with nothing saved", async (_, email, verified, list) => {
    setEnv({ ...LIVE, ALLOWED_EMAILS: list });
    const { location, cookie } = await signIn(email, verified);
    expect(location).toStartWith("/app?error=not_invited");
    expect(location).not.toContain("example.com");
    expect(cookie).not.toContain("session_token");
    expect(await db.select().from(users)).toEqual([]);
    expect(await db.select().from(sessions)).toEqual([]);
  });
});

describe("taking an email off the list", () => {
  test("ends the session they have, and refuses a new one", async () => {
    const { cookie } = await signIn("ada@example.com");
    setEnv({ ...LIVE, ALLOWED_EMAILS: "grace@example.com" });

    expect(await whoIs(cookie)).toBeNull();
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    // An endpoint the app does not expose, asked directly.
    const list = await auth.handler(new Request(`${ORIGIN}/api/auth/list-sessions`, { headers: { cookie } }));
    expect(list.status).toBe(401);

    await db.delete(sessions);
    expect((await signIn("ada@example.com")).location).toStartWith("/app?error=not_invited");
    expect(await db.select().from(sessions)).toEqual([]);
  });

  test("still lets them sign out", async () => {
    const { cookie } = await signIn("ada@example.com");
    setEnv({ ...LIVE, ALLOWED_EMAILS: "" });
    expect((await call("POST", "/sign-out", cookie, {})).status).toBe(200);
    expect(await db.select().from(sessions)).toEqual([]);
  });

  test("goes by the stored email, not the cookie", async () => {
    const { cookie } = await signIn("ada@example.com");
    await db.update(users).set({ email: "eve@example.com" }).where(eq(users.email, "ada@example.com"));
    expect(await whoIs(cookie)).toBeNull();
  });
});

test("a session in use is renewed", async () => {
  const { cookie } = await signIn("ada@example.com");
  const old = new Date(Date.now() + 58 * 24 * 60 * 60 * 1000);
  await db.update(sessions).set({ expiresAt: old });
  const response = await call("GET", "/get-session", cookie);
  expect(await response.json()).toMatchObject({ user: { email: "ada@example.com" } });
  expect(cookies(response)).toContain("session_token");
  const [session] = await db.select().from(sessions);
  expect(session.expiresAt.getTime()).toBeGreaterThan(old.getTime());
});

test("signing out ends the session, and a forged cookie is nobody", async () => {
  const { cookie } = await signIn("ada@example.com");
  expect(await whoIs(cookie.replace(/session_token=(.)/, (_, first) => `session_token=${first === "X" ? "Y" : "X"}`))).toBeNull();
  await call("POST", "/sign-out", cookie, {});
  expect(await whoIs(cookie)).toBeNull();
});

test("signing out says so when the session could not be deleted", async () => {
  const { cookie } = await signIn("ada@example.com");
  await db.execute("create rule stuck as on delete to sessions do instead nothing");
  try {
    const response = await call("POST", "/sign-out", cookie, {});
    expect(response.status).toBe(500);
    expect(response.headers.has("set-cookie")).toBe(false);
  } finally {
    await db.execute("drop rule stuck on sessions");
  }
  expect((await call("POST", "/sign-out", cookie, {})).status).toBe(200);
  expect(await db.select().from(sessions)).toEqual([]);
});

describe("someone whose Google address changed", () => {
  const change = async (list: string, email: string, verified = true) => {
    await signIn("ada@example.com", true, "one-person");
    setEnv({ ...LIVE, ALLOWED_EMAILS: list });
    return signIn(email, verified, "one-person");
  };

  test("keeps their account when the new address is on the list", async () => {
    const { cookie } = await change("ada.new@example.com", "ada.new@example.com");
    expect(await whoIs(cookie)).toMatchObject({ user: { email: "ada.new@example.com" } });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  test("is refused when it is not, or is not verified", async () => {
    for (const [email, verified] of [["eve@example.com", true], ["grace@example.com", false]] as const) {
      const { location } = await change("ada@example.com,grace@example.com", email, verified);
      expect(location).toStartWith("/app?error=not_invited");
      expect(await db.select().from(users)).toMatchObject([{ email: "ada@example.com" }]);
      setEnv(LIVE);
    }
  });
});

test("another Google account with the same address does not get into the first one's", async () => {
  await signIn("ada@example.com", true, "first");
  const { location, cookie } = await signIn("ada@example.com", true, "second");
  expect(location).toStartWith("/app?error=different_google_account");
  expect(cookie).not.toContain("session_token");
  expect(await db.select().from(accounts)).toMatchObject([{ accountId: "first" }]);
});

test("a first sign-in that stopped halfway can be finished", async () => {
  await signIn("ada@example.com");
  await db.delete(accounts);
  expect((await signIn("ada@example.com")).location).toBe("/app");
  expect(await db.select().from(users)).toHaveLength(1);
});

test("a failing database puts nobody's details in the logs", async () => {
  const { cookie } = await signIn("ada@example.com");
  const token = decodeURIComponent(cookie).match(/session_token=(\w+)/)![1];
  const lines: string[] = [];
  const log = (...parts: unknown[]) => void lines.push(Bun.inspect(parts));
  const spies = (["log", "info", "warn", "error"] as const).map((name) =>
    spyOn(console, name).mockImplementation(log),
  );
  try {
    // Only the insert of a new person fails.
    await db.execute("alter table users add constraint nobody check (false) not valid");
    setEnv({ ...LIVE, ALLOWED_EMAILS: "ada@example.com,grace@example.com" });
    expect((await signIn("grace@example.com")).cookie).not.toContain("session_token");
    await db.execute("alter table users drop constraint nobody");
    await db.execute("alter table sessions rename to sessions_away");
    expect((await call("GET", "/get-session", cookie)).status).toBe(500);
    await signIn("ada@example.com");
    await db.execute("alter table users rename to users_away");
    await signIn("ada@example.com");
  } finally {
    await db.execute("alter table if exists users drop constraint if exists nobody");
    await db.execute("alter table if exists sessions_away rename to sessions");
    await db.execute("alter table if exists users_away rename to users");
    spies.forEach((spy) => spy.mockRestore());
  }
  const logged = lines.join("\n");
  expect(logged).toContain("does not exist");
  expect(logged).toContain("nobody");
  expect(logged).not.toContain("grace@example.com");
  expect(logged).not.toContain("ada@example.com");
  expect(logged).not.toContain(token);
});

test("endpoints the app does not use do not exist", async () => {
  const { cookie } = await signIn("ada@example.com");
  for (const [method, pathname] of [
    ["POST", "/update-user"], ["POST", "/change-email"], ["POST", "/delete-user"], ["GET", "/list-sessions"],
    ["POST", "/sign-up/email"], ["POST", "/link-social"], ["GET", "/error"], ["GET", "/get-session/"],
  ]) {
    expect((await call(method, pathname, cookie, method === "POST" ? {} : undefined)).status).toBe(404);
  }
});

describe("where sign-in cannot work", () => {
  const ask = (method: string, pathname: string) =>
    handleAuthRequest(new Request(`${ORIGIN}/api/auth${pathname}`, { method }));
  const signedIn = new Headers({ cookie: "__Secure-better-auth.session_token=token.signature" });

  test("a preview answers 404 to everything, even with every variable set", async () => {
    for (const VERCEL_ENV of ["preview", "development"]) {
      setEnv({ ...LIVE, VERCEL_ENV });
      expect(getAuth()).toBe("off");
      for (const [method, pathname] of [
        ["GET", "/get-session"], ["POST", "/sign-in/social"], ["POST", "/sign-out"],
      ]) {
        expect((await ask(method, pathname)).status).toBe(404);
      }
      expect((await ask("GET", "/callback/google?code=c&state=s")).headers.has("set-cookie")).toBe(false);
      expect(await currentUser(signedIn)).toBeNull();
    }
  });

  test.each(["BETTER_AUTH_SECRET", "DATABASE_URL", "BETTER_AUTH_URL"])(
    "the live site without %s answers 503 and signs nobody in",
    async (name) => {
      setEnv({ ...LIVE, [name]: undefined });
      expect(getAuth()).toBe("unconfigured");
      expect((await ask("GET", "/get-session")).status).toBe(503);
      expect((await ask("POST", "/sign-in/social")).status).toBe(503);
      expect(await currentUser(signedIn)).toBeNull();
    },
  );

  test("a local run refuses the production database", async () => {
    setEnv({ ...LIVE, VERCEL_ENV: undefined });
    expect((await ask("GET", "/get-session")).status).toBe(503);
  });

  test("a callback that fails returns the person to /app", async () => {
    setEnv({ ...LIVE, BETTER_AUTH_SECRET: undefined });
    const failed = await ask("GET", "/callback/google?code=c&state=s");
    expect([failed.status, failed.headers.get("location")]).toEqual([303, "/app?error=unavailable"]);
    const unknownState = await call("GET", "/callback/google?code=c&state=unknown");
    expect(unknownState.headers.get("location")).toStartWith("/app?error=state_mismatch");
  });
});

test(".env.example lists every variable the code reads, with no values", () => {
  const root = path.join(import.meta.dir, "../../..");
  const example = readFileSync(path.join(root, ".env.example"), "utf8");
  const lines = example.split("\n").filter((line) => line && !line.startsWith("#"));
  expect(lines.filter((line) => !/^[A-Z0-9_]+=$/.test(line))).toEqual([]);
  const read = readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
    // By name, or as files.ts does: need("PHOTOS_S3_BUCKET").
    .flatMap((file) => [
      ...readFileSync(path.join(root, "src", file), "utf8").matchAll(/(?:process\.env\.|\bneed\(")([A-Z0-9_]+)/g),
    ])
    .map(([, name]) => name)
    .filter((name) => name !== "NODE_ENV");
  expect(read).toContain("ALLOWED_EMAILS");
  expect(read.filter((name) => name.startsWith("PHOTOS_S3_"))).toHaveLength(5);
  for (const name of read) expect(lines).toContain(`${name}=`);
});
