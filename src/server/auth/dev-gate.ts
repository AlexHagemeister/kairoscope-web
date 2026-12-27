// When the development test login may work, and the users it may sign in.
// Pure, so the rule can be tested without a server or a database.

import { DEV_DATABASE, databaseName } from "@/server/db/target";

export interface DevLoginEnv {
  /**
   * NODE_ENV, read as the literal `process.env.NODE_ENV`. Next.js replaces that
   * text with "production" when it builds, so setting the variable when a built
   * app starts cannot open the gate.
   */
  nodeEnv: string | undefined;
  /** VERCEL_ENV, which Vercel sets on every deployment, previews included. */
  vercelEnv: string | undefined;
  databaseUrl: string | undefined;
}

/** True only under `next dev`, off Vercel, against the development database. */
export function isDevLoginOpen(env: DevLoginEnv): boolean {
  return (
    env.nodeEnv === "development" &&
    !env.vercelEnv &&
    databaseName(env.databaseUrl) === DEV_DATABASE
  );
}

const SLUG = "[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?";
const SLUG_PATTERN = new RegExp(`^${SLUG}$`);
// example.com is reserved, so no real person has one of these addresses.
const TEST_EMAIL_PATTERN = new RegExp(`^dev-test-${SLUG}@example\\.com$`);

/** The test user a slug names, or null if it is not 1 to 24 lowercase letters, digits, and inner dashes. */
export function testUser(slug: string): { email: string; name: string } | null {
  if (!SLUG_PATTERN.test(slug)) return null;
  return { email: `dev-test-${slug}@example.com`, name: `Dev Test ${slug}` };
}

export function isTestUserEmail(email: string): boolean {
  return TEST_EMAIL_PATTERN.test(email);
}
