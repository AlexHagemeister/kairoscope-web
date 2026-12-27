// Drizzle puts a failed query's values in the error's message, and libraries
// log errors whole. Left alone, a failed save would write what a person typed,
// or their email, into the server's logs. Queries that carry anything of a
// person's go through withoutValues.

const chain = function* (error: unknown) {
  for (let at = error, depth = 0; at instanceof Error && depth < 5; at = at.cause, depth++) yield at;
};

/** Why a query failed, without any value from it. */
export function databaseReason(error: unknown): string {
  let deepest: Error | undefined;
  for (const at of chain(error)) {
    deepest = at;
    const { code, constraint } = at as { code?: unknown; constraint?: unknown };
    if (typeof code !== "string" || !/^[0-9A-Z]{5}$/.test(code)) continue;
    // Classes 22 and 23 are bad or conflicting data, and their messages can quote it.
    const safe = /^2[23]/.test(code) ? String(constraint ?? "") : at.message;
    return `Postgres ${code} ${safe}`.trim();
  }
  if (!deepest || deepest.message.startsWith("Failed query:")) return "unknown reason";
  return deepest.message;
}

/** Runs a query, and replaces any error with one that says only why it failed. */
export async function withoutValues<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    throw new Error(`Database query failed: ${databaseReason(error)}`);
  }
}
