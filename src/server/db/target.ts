// Which database a connection URL names, and which one this process may open.
// Pure: nothing here connects or reads the environment.

/** The development database. Production is a separate Neon project, whose database is `neondb`. */
export const DEV_DATABASE = "kairoscope_dev";
export const PRODUCTION_DATABASE = "neondb";

/** The database name in a Postgres URL, or null when there is none to read. */
export function databaseName(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol, hostname, pathname } = new URL(url);
    if (!/^postgres(ql)?:$/.test(protocol) || !hostname) return null;
    return decodeURIComponent(pathname.slice(1)) || null;
  } catch {
    return null;
  }
}

/**
 * Why the app may not open `url`, or null when it may. Only the live site on
 * Vercel opens anything but the development database. That covers `next dev`,
 * and also a local `next build` or `next start`, which load
 * .env.production.local, the file db:migrate:prod reads.
 *
 * It fails closed: if Vercel ever stopped setting VERCEL_ENV, signing in would
 * stop working, and "/" and "/app" would still load.
 */
export function databaseRefusal(url: string, vercelEnv: string | undefined): string | null {
  // Neon's driver quotes a connection string it cannot read, password and all.
  if (databaseName(url) === null) return "DATABASE_URL is not a Postgres address with a database name.";
  if (vercelEnv === "production" || databaseName(url) === DEV_DATABASE) return null;
  return `Refusing to open a database: outside the live site, DATABASE_URL must name ${DEV_DATABASE}.`;
}
