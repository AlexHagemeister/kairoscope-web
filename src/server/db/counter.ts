// A person's count of changes. See changeCounters in schema.ts for why.

import { eq, sql } from "drizzle-orm";
import type { Db } from "./client";
import { changeCounters } from "./schema";

/**
 * Takes this person's next number. The row stays locked until the write that
 * uses it commits, so other writes of theirs wait. A write that changes nothing
 * wastes its number, and that does no harm.
 *
 * Use it inside the same statement as the write, or first in a `db.batch`. In a
 * batch, each later statement also sees everything that was committed before
 * this one got its turn.
 */
export const takeNumber = (db: Db, ownerId: string) =>
  db
    .insert(changeCounters)
    .values({ ownerId, last: 1 })
    .onConflictDoUpdate({ target: changeCounters.ownerId, set: { last: sql`${changeCounters.last} + 1` } })
    .returning({ last: changeCounters.last });

/** The number `takeNumber` took, in a later statement of the same batch. */
export const numberTaken = (db: Db, ownerId: string) =>
  sql<number>`(${db.select({ last: changeCounters.last }).from(changeCounters).where(eq(changeCounters.ownerId, ownerId))})`;

export async function lastNumber(db: Db, ownerId: string): Promise<number> {
  const [counter] = await db
    .select({ last: changeCounters.last })
    .from(changeCounters)
    .where(eq(changeCounters.ownerId, ownerId));
  return counter?.last ?? 0;
}

/** Not now(), which is when the statement began and may be before it waited its turn. */
export const serverTime = sql<Date>`clock_timestamp()`;
