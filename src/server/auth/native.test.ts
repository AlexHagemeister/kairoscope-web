import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { API_ERRORS, type Backend } from "@/server/api";
import type { Db } from "@/server/db/client";
import { accounts, sessions, users, verifications } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleChanges, handleSave } from "@/server/entries/handler";
import { testBucket } from "@/server/photos/test-files";
import { createAuth, type Auth } from "./auth";
import { handleAuthRequest } from "./handler";
import { APP_ADDRESS, giveCode } from "./native";
import { currentUser } from "./session";

const ORIGIN = "https://kairoscope.test";
const DAY = 24 * 60 * 60 * 1000;
const env = process.env as Record<string, string | undefined>;
const LIVE: Record<string, string | undefined> = {
  ALLOWED_EMAILS: "ada@example.com,grace@example.com",
  BETTER_AUTH_SECRET: "a-secret-made-up-for-this-test-only-0123456789",
  BETTER_AUTH_URL: ORIGIN,
  DATABASE_URL: "postgresql://u:p@host.invalid/neondb",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  NODE_ENV: "production",
  VERCEL_ENV: "production",
};
const saved = Object.fromEntries(Object.keys(LIVE).map((name) => [name, env[name]]));
const setEnv = (values: typeof LIVE) => {
  for (const name of Object.keys(LIVE)) {
    if (values[name] === undefined) delete env[name];
    else env[name] = values[name];
  }
};

let db: Db;
let auth: Auth;
let logged: string[];
let spies: ReturnType<typeof spyOn>[];
beforeAll(async () => void (await emptyDatabase()), 60_000);
beforeEach(async () => {
  setEnv(LIVE);
  db = await emptyDatabase();
  auth = createAuth(db, LIVE.BETTER_AUTH_SECRET!);
  // Better Auth leaves these two checks out when it sees that tests are running.
  Object.assign(await auth.$context, { skipOriginCheck: false, skipCSRFCheck: false });
  logged = [];
  spies = (["log", "info", "warn", "error"] as const).map((name) =>
    spyOn(console, name).mockImplementation((...parts: unknown[]) => void logged.push(Bun.inspect(parts))),
  );
});
afterEach(() => spies.forEach((spy) => spy.mockRestore()));
afterAll(() => setEnv(saved));

const call = (method: string, pathname: string, headers: Record<string, string> = {}, body?: unknown, find: Parameters<typeof handleAuthRequest>[1] = () => auth) =>
  handleAuthRequest(
    new Request(`${ORIGIN}/api/auth${pathname}`, {
      method,
      headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    find,
  );
const cookies = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
const secret = () => randomBytes(32).toString("base64url");

/** What the app makes before it opens the sheet. */
function begin() {
  const verifier = secret();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = secret();
  return { verifier, challenge, state, start: `/native/start?${new URLSearchParams({ challenge, state })}` };
}
interface Person { email: string; verified?: boolean; googleId?: string }

/** Google's part: the person picks an account, and Google sends the browser back. Only its token server is replaced. */
async function pickAt(google: string, browser: string, { email, verified = true, googleId = `google-${email}` }: Person,
  at = (pathname: string, headers: Record<string, string>) => call("GET", pathname, headers)) {
  const claims = Buffer.from(JSON.stringify({ sub: googleId, email, email_verified: verified, name: "Test" })).toString("base64url");
  const tokens = spyOn(globalThis, "fetch").mockImplementation((async () =>
    Response.json({
      access_token: "access", token_type: "Bearer", expires_in: 3600,
      id_token: `${Buffer.from('{"alg":"RS256"}').toString("base64url")}.${claims}.c2ln`,
    })) as unknown as typeof fetch);
  try {
    return await at(`/callback/google?code=c&state=${new URL(google).searchParams.get("state")}`, { cookie: browser });
  } finally {
    tokens.mockRestore();
  }
}
/** Where the browser is sent, which must be the app's one address. */
function inApp(response: Response) {
  expect(response.status).toBe(302);
  expect(response.headers.get("cache-control")).toBe("no-store");
  // The browser is left as it was.
  expect(response.headers.has("set-cookie")).toBe(false);
  const location = response.headers.get("location")!;
  expect(location.split("?")[0]).toBe(APP_ADDRESS);
  return Object.fromEntries(new URL(location).searchParams);
}
async function throughGoogle(app: ReturnType<typeof begin>, person: Person, browser = "") {
  const start = await call("GET", app.start, { cookie: browser });
  expect(start.status).toBe(302);
  return inApp(await pickAt(start.headers.get("location")!, [browser, cookies(start)].filter(Boolean).join("; "), person));
}
const trade = async (code: string, verifier: string, headers = {}) => {
  const response = await call("POST", "/native/token", headers, { code, verifier });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.has("set-cookie")).toBe(false);
  return { status: response.status, ...(await response.json()) } as {
    status: number; error?: string; token: string; user: { id: string; email: string; name: string };
  };
};
async function signInApp(email = "ada@example.com") {
  const app = begin();
  const { code } = await throughGoogle(app, { email });
  return trade(code, app.verifier);
}
async function signInWeb(email: string) {
  const start = await call("POST", "/sign-in/social", { origin: ORIGIN }, { provider: "google", callbackURL: "/app", errorCallbackURL: "/app" });
  const back = await pickAt((await start.json()).url, cookies(start), { email });
  return cookies(back).split("; ").find((cookie) => cookie.includes("session_token"))!;
}
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const whoIs = async (headers: Record<string, string>) => (await call("GET", "/get-session", headers)).json();

describe("signing in from the app", () => {
  test("goes through Google and ends with a token that reads and saves as the cookie does", async () => {
    const app = begin();
    const start = await call("GET", app.start);
    const google = new URL(start.headers.get("location")!);
    expect(google.host).toBe("accounts.google.com");
    // The person always sees which account.
    expect(google.searchParams.get("prompt")).toBe("select_account");
    expect(google.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/google`);
    expect(google.href).not.toContain(app.challenge);

    const { code, state, ...rest } = inApp(await pickAt(google.href, cookies(start), { email: "ada@example.com" }));
    expect(state).toBe(app.state);
    expect(rest).toEqual({});
    // No session until the app has traded the code, and the code itself is not kept.
    expect(await db.select().from(sessions)).toEqual([]);
    expect(JSON.stringify(await db.select().from(verifications))).not.toContain(code);

    const { status, token, user } = await trade(code, app.verifier, { "user-agent": "Kairoscope/1" });
    expect(status).toBe(200);
    expect(user).toEqual({ id: expect.any(String), name: "Test", email: "ada@example.com" });
    const [session, ...others] = await db.select().from(sessions);
    expect(others).toEqual([]);
    expect(session).toMatchObject({ userId: user.id, userAgent: "Kairoscope/1" });
    expect(Math.abs(session.expiresAt.getTime() - Date.now() - 60 * DAY)).toBeLessThan(60_000);

    const backend: Backend = { who: (headers) => currentUser(headers, () => auth), db: () => db, files: () => testBucket().files };
    const id = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
    const url = `${ORIGIN}/api/v1/entries`;
    const save = await handleSave(
      new Request(`${url}/${id}`, {
        method: "PUT",
        headers: { ...bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ name: "Rain", words: "", timing: { start: { v: 1, from: { year: 2009 }, about: false }, end: null } }),
      }),
      id,
      backend,
    );
    expect(save.status).toBe(200);
    const read = async (headers: Record<string, string>) => {
      const response = await handleChanges(new Request(url, { headers }), backend);
      return { status: response.status, body: await response.json() };
    };
    const withToken = await read(bearer(token));
    expect(withToken.body.entries).toMatchObject([{ id, name: "Rain" }]);
    expect(await read({ cookie: await signInWeb("ada@example.com") })).toEqual(withToken);
    // Someone else's token reaches none of it.
    expect((await read(bearer((await signInApp("grace@example.com")).token))).body.entries).toEqual([]);
    expect((await read(bearer("nonsense"))).status).toBe(API_ERRORS.signed_out[0]);
  });

  test("is the same person as on the web, and both stay signed in", async () => {
    const cookie = await signInWeb("ada@example.com");
    const { token } = await signInApp();
    expect((await whoIs({ cookie })).user.id).toBe((await whoIs(bearer(token))).user.id);
    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(sessions)).toHaveLength(2);
  });

  test.each([
    ["someone not on the list", { email: "eve@example.com" }, "not_invited"],
    ["an address Google has not verified", { email: "ada@example.com", verified: false }, "not_invited"],
  ])("%s goes back to the app with no code and nothing saved", async (_, person, error) => {
    const app = begin();
    expect(await throughGoogle(app, person)).toEqual({ error, state: app.state });
    for (const table of [users, sessions, verifications]) expect(await db.select().from(table)).toEqual([]);
  });

  test("another Google account with the same address does not get into the first one's", async () => {
    await signInApp();
    const app = begin();
    const answer = await throughGoogle(app, { email: "ada@example.com", googleId: "second" });
    expect(answer).toEqual({ error: "different_google_account", state: app.state });
    expect(await db.select().from(accounts)).toHaveLength(1);
    expect(await db.select().from(sessions)).toHaveLength(1);
  });

  test("cancelling at Google, and taking too long there, go back to the app too", async () => {
    const app = begin();
    const start = await call("GET", app.start);
    const google = new URL(start.headers.get("location")!).searchParams.get("state");
    const cancelled = await call("GET", `/callback/google?error=access_denied&state=${google}`, { cookie: cookies(start) });
    expect(inApp(cancelled)).toEqual({ error: "cancelled", state: app.state });

    // The browser drops its half after five minutes.
    const slow = await pickAt((await call("GET", app.start)).headers.get("location")!, "", { email: "ada@example.com" });
    expect(inApp(slow)).toEqual({ error: "not_finished", state: app.state });
  });
});

test("works where the site's address is not set, as in development", async () => {
  delete env.BETTER_AUTH_URL;
  auth = createAuth(db, LIVE.BETTER_AUTH_SECRET!);
  const at = (pathname: string, headers = {}) =>
    handleAuthRequest(new Request(`http://localhost:3163/api/auth${pathname}`, { headers: { host: "localhost:3163", ...headers } }), () => auth);
  const app = begin();
  const start = await at(app.start);
  const google = start.headers.get("location")!;
  expect(new URL(google).searchParams.get("redirect_uri")).toBe("http://localhost:3163/api/auth/callback/google");
  const { code } = inApp(await pickAt(google, cookies(start), { email: "ada@example.com" }, at));
  expect(await db.select().from(sessions)).toEqual([]);
  // The trade needs no address.
  expect((await trade(code, app.verifier)).status).toBe(200);
});

test.each(["findSession", "createVerificationValue"] as const)("leaves no session behind when %s fails on the way back", async (step) => {
  const app = begin();
  const start = await call("GET", app.start);
  const failing = spyOn((await auth.$context).internalAdapter, step).mockRejectedValue(new Error("no database"));
  try {
    const back = await pickAt(start.headers.get("location")!, cookies(start), { email: "ada@example.com" });
    expect(inApp(back)).toEqual({ error: "unavailable", state: app.state });
    expect(failing).toHaveBeenCalled();
  } finally {
    failing.mockRestore();
  }
  expect(await db.select().from(users)).toHaveLength(1);
  expect(await db.select().from(sessions)).toEqual([]);
});

describe("a code", () => {
  const codeFor = async (app: ReturnType<typeof begin>) => (await throughGoogle(app, { email: "ada@example.com" })).code;

  test("is worth nothing to an app that took the address and not the secret, and is then used up", async () => {
    const app = begin();
    const code = await codeFor(app);
    for (const verifier of [begin().verifier, app.verifier]) {
      expect(await trade(code, verifier)).toEqual({ status: 400, error: "invalid_code" } as never);
    }
    expect(await db.select().from(sessions)).toEqual([]);
  });

  test("works once, also when asked for twice at the same moment", async () => {
    const app = begin();
    const code = await codeFor(app);
    const answers = await Promise.all([trade(code, app.verifier), trade(code, app.verifier)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect((await trade(code, app.verifier)).error).toBe("invalid_code");
    expect(await db.select().from(sessions)).toHaveLength(1);
  });

  test("lasts a minute", async () => {
    const app = begin();
    const code = await codeFor(app);
    const [{ expiresAt }] = await db.select().from(verifications);
    expect(Math.abs(expiresAt.getTime() - Date.now() - 60_000)).toBeLessThan(5_000);
    await db.update(verifications).set({ expiresAt: new Date(Date.now() - 1) });
    expect((await trade(code, app.verifier)).error).toBe("invalid_code");
  });

  test("is refused for someone taken off the list in between", async () => {
    const app = begin();
    const code = await codeFor(app);
    setEnv({ ...LIVE, ALLOWED_EMAILS: "grace@example.com" });
    expect(await trade(code, app.verifier)).toEqual({ status: 403, error: "not_invited" } as never);
    expect(await db.select().from(sessions)).toEqual([]);
  });

  test("a trade that is not one is refused before the code is used", async () => {
    const app = begin();
    const code = await codeFor(app);
    for (const body of [{}, { code }, { code, verifier: "short" }, { code: [code], verifier: app.verifier }, [], "x"]) {
      const response = await call("POST", "/native/token", {}, body);
      expect([response.status, await response.json()]).toEqual([400, { error: "invalid_request" }]);
    }
    expect((await trade(code, app.verifier)).status).toBe(200);
  });

  test("another kind of row in the same table is not a code", async () => {
    const app = begin();
    const google = new URL((await call("GET", app.start)).headers.get("location")!).searchParams.get("state")!;
    expect((await trade(google, app.verifier)).error).toBe("invalid_code");
  });
});

describe("a link someone was led to", () => {
  test("in a browser that is signed in, gives nothing without going to Google, and leaves the browser as it was", async () => {
    const cookie = await signInWeb("ada@example.com");
    const app = begin();
    const start = await call("GET", app.start, { cookie });
    expect(new URL(start.headers.get("location")!).host).toBe("accounts.google.com");
    expect(cookies(start)).not.toContain("session_token");
    // Whom the code is for is whom they picked there.
    const { code } = inApp(await pickAt(start.headers.get("location")!, `${cookie}; ${cookies(start)}`, { email: "grace@example.com" }));
    expect((await trade(code, app.verifier)).user.email).toBe("grace@example.com");
    expect((await whoIs({ cookie })).user.email).toBe("ada@example.com");
    // And there is no address that skips Google.
    for (const end of ["/native/return", "/native/return/"]) {
      expect((await call("GET", `${end}?${app.start.split("?")[1]}`, { cookie })).status).toBe(404);
    }
  });

  test("on another page is refused, and leaves a sign-in on the web alone", async () => {
    const { start } = begin();
    for (const site of ["cross-site", "same-site", "same-origin"]) {
      const response = await call("GET", start, { "sec-fetch-site": site });
      expect([response.status, response.headers.has("location"), response.headers.has("set-cookie")]).toEqual([403, false, false]);
    }
    expect(await db.select().from(verifications)).toEqual([]);
    expect((await call("GET", start, { "sec-fetch-site": "none" })).status).toBe(302);
  });

  test("to Google's page, begun in another browser, gives no code", async () => {
    const app = begin();
    const google = (await call("GET", app.start)).headers.get("location")!;
    const cookie = await signInWeb("ada@example.com");
    expect(inApp(await pickAt(google, cookie, { email: "ada@example.com" }))).toEqual({ error: "not_finished", state: app.state });
  });

  test("cannot send a code anywhere else", async () => {
    const app = begin();
    const more = "&redirect_uri=https://evil.test&callbackURL=https://evil.test&scheme=evil";
    const start = await call("GET", app.start + more);
    const answer = inApp(await pickAt(start.headers.get("location")!, cookies(start), { email: "ada@example.com" }));
    expect(Object.keys(answer).sort()).toEqual(["code", "state"]);
    // The web's own way to sign in cannot end in the app, not even by the way back that the app's has.
    const web = (callbackURL: string) => call("POST", "/sign-in/social", { origin: ORIGIN }, { provider: "google", callbackURL });
    expect((await web(`${APP_ADDRESS}?x=1`)).status).toBe(403);
    const forged = await web(app.start.replace("/native/start", "/api/auth/native/return"));
    const back = await pickAt((await forged.json()).url, cookies(forged), { email: "ada@example.com" });
    expect(back.headers.get("location")).not.toContain(APP_ADDRESS);
    expect(await db.select().from(verifications)).toHaveLength(1);
  });

  test("with a challenge or a state that is not one goes nowhere", async () => {
    const { challenge, state } = begin();
    for (const query of [
      "", `challenge=${challenge}`, `state=${state}`, `challenge=${challenge}&state=short`, `challenge=${challenge}x&state=${state}`,
      `challenge=${challenge}&state=${state}%0d%0aset-cookie:a=b`, `challenge=${challenge}&state=${"a".repeat(129)}`,
    ]) {
      const response = await call("GET", `/native/start?${query}`);
      expect([response.status, response.headers.has("location")]).toEqual([400, false]);
    }
  });
});

describe("the token", () => {
  test("is renewed like the cookie, stays the same, and brings no cookie", async () => {
    const { token } = await signInApp();
    const old = new Date(Date.now() + 58 * DAY);
    await db.update(sessions).set({ expiresAt: old });
    const response = await call("GET", "/get-session", bearer(token));
    expect(await response.json()).toMatchObject({ user: { email: "ada@example.com" } });
    expect(response.headers.has("set-cookie")).toBe(false);
    expect((await db.select().from(sessions))[0].expiresAt.getTime()).toBeGreaterThan(old.getTime());
    expect(await whoIs(bearer(token))).toMatchObject({ user: { email: "ada@example.com" } });
  });

  test("is ended by signing out, and the web's session is not", async () => {
    const cookie = await signInWeb("ada@example.com");
    const { token } = await signInApp();
    // As URLSession sends it: no Origin, with or without a body.
    const response = await call("POST", "/sign-out", bearer(token));
    expect([response.status, response.headers.has("set-cookie")]).toEqual([200, false]);
    expect(await whoIs(bearer(token))).toBeNull();
    expect((await whoIs({ cookie })).user.email).toBe("ada@example.com");
    const again = await signInApp();
    expect((await call("POST", "/sign-out", bearer(again.token), {})).status).toBe(200);
    expect(await db.select().from(sessions)).toHaveLength(1);
  });

  test("ends when the session does, and when its owner is off the list", async () => {
    const { token } = await signInApp();
    setEnv({ ...LIVE, ALLOWED_EMAILS: "grace@example.com" });
    expect(await whoIs(bearer(token))).toBeNull();
    expect(await currentUser(new Headers(bearer(token)), () => auth)).toBeNull();
    setEnv(LIVE);
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1) });
    expect(await currentUser(new Headers(bearer(token)), () => auth)).toBeNull();
  });

  test("does not work without its signature, as the database holds it", async () => {
    const { token } = await signInApp();
    const [{ token: stored }] = await db.select().from(sessions);
    expect(token).toStartWith(`${stored}.`);
    for (const wrong of [stored, `${stored}.`, `${stored}.${"A".repeat(43)}=`, `${token}; x=y`, ""]) {
      expect(await whoIs(bearer(wrong))).toBeNull();
      expect(await currentUser(new Headers(bearer(wrong)), () => auth)).toBeNull();
    }
  });

  test("sent with a cookie, decides alone", async () => {
    const cookie = await signInWeb("ada@example.com");
    const { token } = await signInApp("grace@example.com");
    const who = async (headers: Record<string, string>) => [
      (await whoIs(headers))?.user.email ?? null, (await currentUser(new Headers(headers), () => auth))?.email ?? null,
    ];
    expect(await who({ cookie, ...bearer(token) })).toEqual(["grace@example.com", "grace@example.com"]);
    for (const authorization of ["Bearer nonsense", "Bearer", "bearer ", "Bearer\tnonsense", "bearer \t nonsense"]) {
      expect(await who({ cookie, authorization })).toEqual([null, null]);
    }
    await call("POST", "/sign-out", { cookie, ...bearer("nonsense") });
    expect(await db.select().from(sessions)).toHaveLength(2);
    // What is not a token changes nothing for the web.
    expect(await who({ cookie, authorization: "Basic eA==" })).toEqual(["ada@example.com", "ada@example.com"]);
  });
});

test("the web still cannot write from another site, and no answer to it shows its token to scripts", async () => {
  const cookie = await signInWeb("ada@example.com");
  expect((await call("POST", "/sign-out", { cookie, origin: "https://evil.test" }, {})).status).toBe(403);
  expect((await call("POST", "/sign-out", { cookie }, {})).status).toBe(403);
  const { token } = await signInApp();
  expect((await call("POST", "/sign-out", { ...bearer(token), origin: "https://evil.test" })).status).toBe(403);
  await db.update(sessions).set({ expiresAt: new Date(Date.now() + 58 * DAY) });
  const renewed = await call("GET", "/get-session", { cookie });
  expect(renewed.headers.getSetCookie().join()).toContain("session_token");
  expect([...renewed.headers.keys()].filter((name) => /token/.test(name))).toEqual([]);
});

test("where signing in cannot work, the app is told, and a preview has none of it", async () => {
  const app = begin();
  const ask = (find: () => Auth | "off" | "unconfigured", method: string, pathname: string) => call(method, pathname, {}, method === "POST" ? {} : undefined, find);
  expect(inApp(await ask(() => "unconfigured", "GET", app.start))).toEqual({ error: "unavailable", state: app.state });
  expect((await ask(() => "unconfigured", "POST", "/native/token")).status).toBe(503);
  for (const [method, pathname] of [["GET", app.start], ["POST", "/native/token"]]) {
    expect((await ask(() => "off", method, pathname)).status).toBe(404);
  }
  delete env.GOOGLE_CLIENT_ID;
  const noGoogle = createAuth(db, LIVE.BETTER_AUTH_SECRET!);
  expect(inApp(await ask(() => noGoogle, "GET", app.start))).toEqual({ error: "unavailable", state: app.state });
});

test("codes, secrets, tokens, and addresses stay out of the logs, also when the database fails", async () => {
  const app = begin();
  const { code } = await throughGoogle(app, { email: "ada@example.com" });
  const { token } = await trade(code, app.verifier);
  await trade(code, app.verifier);
  const next = begin();
  const waiting = (await throughGoogle(next, { email: "ada@example.com" })).code;
  await db.execute("alter table sessions rename to sessions_away");
  try {
    expect(await trade(waiting, next.verifier)).toEqual({ status: 503, error: "unavailable" } as never);
  } finally {
    await db.execute("alter table sessions_away rename to sessions");
  }
  await db.execute("alter table verifications rename to verifications_away");
  try {
    expect(await trade(waiting, next.verifier)).toEqual({ status: 503, error: "unavailable" } as never);
    await expect(giveCode(auth, "nobody", next)).rejects.toThrow("does not exist");
    expect(inApp(await call("GET", next.start)).error).toBe("unavailable");
  } finally {
    await db.execute("alter table verifications_away rename to verifications");
  }
  const all = logged.join("\n");
  expect(all).toContain("does not exist");
  for (const secretThing of [code, waiting, app.verifier, next.verifier, next.challenge, token, token.split(".")[0], "ada@example.com"]) {
    expect(all.includes(secretThing)).toBe(false);
  }
});
