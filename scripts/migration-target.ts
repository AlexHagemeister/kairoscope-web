// Which database a migration may touch. Pure.

import { DEV_DATABASE, PRODUCTION_DATABASE, databaseName } from "@/server/db/target";

export const TARGETS = {
  dev: { label: "development", envFile: ".env.development.local", database: DEV_DATABASE },
  prod: { label: "PRODUCTION", envFile: ".env.production.local", database: PRODUCTION_DATABASE },
} as const;

export type Target = (typeof TARGETS)[keyof typeof TARGETS];

export function parseTarget(argument: string | undefined): Target | null {
  return argument === "dev" || argument === "prod" ? TARGETS[argument] : null;
}

/** The direct connection string for `target`, from its env file's variables. Throws if it names another database. */
export function migrationUrl(target: Target, env: Record<string, string | undefined>): string {
  const url = env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error(`${target.envFile} has no DATABASE_URL_UNPOOLED.`);
  if (databaseName(url) !== target.database) {
    throw new Error(
      `Refusing: DATABASE_URL_UNPOOLED in ${target.envFile} does not name the ${target.label} database, ${target.database}.`,
    );
  }
  return url;
}
