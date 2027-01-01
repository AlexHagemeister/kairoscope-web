import { describe, expect, test } from "bun:test";
import { mayUseKairoscope, type AllowlistEnv } from "./allowlist";
import { handleDevLogin } from "./dev-login";
import { isDevLoginOpen, isTestUserEmail, testUser } from "./dev-gate";

const DEV_URL = "postgresql://u:p@host.example/kairoscope_dev?sslmode=require";
const dev = { nodeEnv: "development", vercelEnv: undefined, databaseUrl: DEV_URL };
const live: AllowlistEnv = {
  nodeEnv: "production",
  vercelEnv: "production",
  databaseUrl: "postgresql://u:p@host.example/neondb",
  allowedEmails: "ada@example.com, Grace@Example.com ,",
};

// Every way the gate must be closed.
const closed = {
  "a production build": { ...dev, nodeEnv: "production" },
  "a test run": { ...dev, nodeEnv: "test" },
  "no NODE_ENV": { ...dev, nodeEnv: undefined },
  "the live site": { ...dev, vercelEnv: "production" },
  "a preview": { ...dev, vercelEnv: "preview" },
  "vercel dev": { ...dev, vercelEnv: "development" },
  "the production database": { ...dev, databaseUrl: "postgresql://u:p@host.example/neondb" },
  "a database with a longer name": { ...dev, databaseUrl: "postgresql://u:p@h/kairoscope_dev_2" },
  "no database": { ...dev, databaseUrl: undefined },
  "an unreadable URL": { ...dev, databaseUrl: "kairoscope_dev" },
};

describe("the allowlist", () => {
  test("ignores case and spaces", () => {
    for (const email of ["ada@example.com", "ADA@example.com", "grace@example.com"]) {
      expect(mayUseKairoscope(email, live)).toBe(true);
    }
  });

  test("refuses anyone else, and near misses", () => {
    for (const email of ["eve@example.com", "ada@example.com.evil.test", "a@example.com", "", " "]) {
      expect(mayUseKairoscope(email, live)).toBe(false);
    }
  });

  test("missing or empty means nobody", () => {
    for (const allowedEmails of [undefined, "", " ", ",", " , "]) {
      expect(mayUseKairoscope("ada@example.com", { ...live, allowedEmails })).toBe(false);
      expect(mayUseKairoscope("", { ...live, allowedEmails })).toBe(false);
    }
  });

  test("lets test users through only where the dev login works, and nobody else", () => {
    const email = "dev-test-pr8@example.com";
    expect(mayUseKairoscope(email, { ...dev, allowedEmails: undefined })).toBe(true);
    expect(mayUseKairoscope("ada@example.com", { ...dev, allowedEmails: undefined })).toBe(false);
    for (const env of Object.values(closed)) {
      expect(mayUseKairoscope(email, { ...env, allowedEmails: undefined })).toBe(false);
    }
  });
});

describe("the dev login", () => {
  test("is open under next dev against the development database", () => {
    expect(isDevLoginOpen(dev)).toBe(true);
    expect(isDevLoginOpen({ ...dev, vercelEnv: "" })).toBe(true);
  });

  const open = (as: string, site?: string) =>
    new Request(`http://localhost:3102/api/dev/login${as}`, {
      headers: site ? { "sec-fetch-site": site } : {},
    });

  test.each(Object.entries(closed))("answers 404 on %s", async (_, env) => {
    expect(isDevLoginOpen(env)).toBe(false);
    const response = await handleDevLogin(open("?as=pr8", "none"), env);
    expect(response.status).toBe(404);
    expect(response.headers.has("set-cookie")).toBe(false);
    // Nor does it give the iPhone app a code.
    const forApp = await handleDevLogin(open(`?as=pr8&challenge=${"c".repeat(43)}&state=${"s".repeat(43)}`, "none"), env);
    expect([forApp.status, forApp.headers.has("location")]).toEqual([404, false]);
  });

  test("answers only an address opened directly, with a good slug", async () => {
    for (const site of [undefined, "cross-site", "same-site", "same-origin"]) {
      expect((await handleDevLogin(open("?as=pr8", site), dev)).status).toBe(403);
    }
    for (const as of ["", "?as=", "?as=Bad!", "?as=-a", `?as=${"a".repeat(25)}`, "?as=pr8&challenge=short&state=short", `?as=pr8&state=${"s".repeat(43)}`]) {
      expect((await handleDevLogin(open(as, "none"), dev)).status).toBe(400);
    }
  });

  test("a slug names a test user, and only that shape is a test user", () => {
    for (const slug of ["a", "pr8", "review-8", "a".repeat(24)]) {
      expect(isTestUserEmail(testUser(slug)!.email)).toBe(true);
    }
    for (const email of ["dev-test-@example.com", "dev-test-a@example.org", "x-dev-test-a@example.com"]) {
      expect(isTestUserEmail(email)).toBe(false);
    }
  });
});
