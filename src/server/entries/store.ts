// A person's entries in the database. Every function takes the owner first and
// can reach only their rows. Every query goes through withoutValues, so a
// failure never logs what somebody wrote.

import { and, asc, eq, gt, lte, or, sql, type SQL } from "drizzle-orm";
import { isBare, sameContent, type DeletedEntry, type Entry, type EntryContent } from "@/core/entry";
import type { Db } from "@/server/db/client";
import { lastNumber, numberTaken, serverTime, takeNumber } from "@/server/db/counter";
import { withoutValues } from "@/server/db/errors";
import { entries } from "@/server/db/schema";
import { expectsPhoto, hasPhotos, isBareRow, markPhotosDeleted } from "@/server/photos/store";

type Row = typeof entries.$inferSelect;

/** Straight from the row. Nothing is checked again, so nothing stored can fail to come back. */
function toEntry(row: Row): Entry {
  return {
    id: row.id,
    name: row.name!,
    timing: row.timing!,
    ...(row.words !== null && { words: row.words }),
    version: row.version,
    changedAt: row.changedAt.toISOString(),
  };
}
const toDeleted = (row: Row): DeletedEntry => ({ id: row.id, deletedAt: row.changedAt.toISOString() });


/** The row an insert tried to add. */
const given = (column: { name: string }) => sql`excluded.${sql.identifier(column.name)}`;

async function find(db: Db, ownerId: string, id: string): Promise<Row | undefined> {
  const [row] = await withoutValues(async () =>
    db.select().from(entries).where(and(eq(entries.ownerId, ownerId), eq(entries.id, id))),
  );
  return row;
}

export async function findEntry(db: Db, ownerId: string, id: string): Promise<Entry | null> {
  const row = await find(db, ownerId, id);
  return row && !row.deleted ? toEntry(row) : null;
}

export type SaveOutcome =
  | { kind: "saved"; entry: Entry }
  /** Somebody saved a different version since the one this save was made from. */
  | { kind: "changed_elsewhere"; entry: Entry }
  /** It would leave an entry with neither words nor photos. */
  | { kind: "name_missing" }
  | { kind: "deleted" };

/**
 * Creates or edits. `version` is the one the person was looking at, or null for
 * an entry they think is new. No device's clock has a say in which save wins.
 */
export async function saveEntry(
  db: Db,
  ownerId: string,
  id: string,
  content: EntryContent,
  version: number | null,
): Promise<SaveOutcome> {
  const { name, timing, words = null } = content;
  const save = db
      .insert(entries)
      .values({ ownerId, id, name, timing, words, version: numberTaken(db, ownerId), changedAt: serverTime, createdAt: serverTime, deleted: false })
      .onConflictDoUpdate({
        target: [entries.ownerId, entries.id],
        set: {
          name: given(entries.name),
          timing: given(entries.timing),
          words: given(entries.words),
          version: given(entries.version),
          changedAt: sql`case
            when (${entries.name}, ${entries.timing}, ${entries.words})
              is distinct from (${given(entries.name)}, ${given(entries.timing)}, ${given(entries.words)})
            then ${given(entries.changedAt)} else ${entries.changedAt} end`,
        },
        // Taking an edit back can leave the content as it was. The version moves
        // anyway, so the edit taken back is refused if it is still on its way.
        // Taking all its words from an entry that has no photo would leave something nobody can see.
        setWhere: sql`not ${entries.deleted} and ${entries.version} = ${version}::bigint
          and (${!isBare(content)}::boolean or ${isBareRow} or ${hasPhotos(db)})`,
      })
      .returning();
  // The turn is a statement of its own, so that the save sees what was committed while it waited.
  const [, [saved]] = await withoutValues(async () => db.batch([takeNumber(db, ownerId), save]));
  if (saved) return { kind: "saved", entry: toEntry(saved) };

  // Nothing was written. The row says why, and a row never goes away.
  const row = await find(db, ownerId, id);
  if (!row) throw new Error("An entry was neither saved nor found");
  if (row.deleted) return { kind: "deleted" };
  const entry = toEntry(row);
  if (isBare(content) && !isBare(entry) && row.version === version) return { kind: "name_missing" };
  // The same save again, such as after an answer that got lost.
  return { kind: sameContent(entry, content) ? "saved" : "changed_elsewhere", entry };
}

/**
 * Erases an entry's content and leaves the mark that it was deleted. An ID that
 * was never saved gets the mark too: its first save may still be on the way.
 * Its photos are marked deleted at the same time, and `eraseFiles` does the rest.
 *
 * With a `version` it is deleted only while it has that one. Otherwise nothing changes, and `elsewhere` is the entry.
 * Nor while a photo is on its way to it: the version does not tell of that, and the person cannot have seen it.
 */
export async function deleteEntry(
  db: Db, ownerId: string, id: string, version: number | null = null,
): Promise<{ deleted: DeletedEntry; photoIds: string[] } | { elsewhere: Entry } | { expectsPhoto: true }> {
  const onlyIf = version === null ? undefined : sql`${entries.version} = ${version}::bigint and not ${expectsPhoto(db)}`;
  // The first one takes this person's turn, so no photo can be added in between.
  const [, [deleted], doomed] = await withoutValues(async () =>
    db.batch([takeNumber(db, ownerId), mark(db, ownerId, id, onlyIf), markPhotosDeleted(db, ownerId, id)]));
  const row = deleted ?? (await find(db, ownerId, id));
  if (!row) throw new Error("An entry was neither deleted nor found");
  if (!row.deleted) return row.version === version ? { expectsPhoto: true } : { elsewhere: toEntry(row) };
  return { deleted: toDeleted(row), photoIds: doomed.rows.map((photo) => photo.id) };
}

/**
 * Deletes an entry only while it has no name, no words, and no photo, kept or on its way. Otherwise
 * nothing changes, and the answer is the entry. A device that clears up after itself cannot know what
 * another one has written or added since, so the condition is looked at here, in this person's turn.
 */
export async function deleteIfEmpty(db: Db, ownerId: string, id: string): Promise<{ deleted: DeletedEntry | null; entry?: Entry }> {
  const [, , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      mark(db, ownerId, id, sql`${isBareRow} and not ${hasPhotos(db)}`),
      db.select().from(entries).where(and(eq(entries.ownerId, ownerId), eq(entries.id, id))),
    ]));
  return row.deleted ? { deleted: toDeleted(row) } : { deleted: null, entry: toEntry(row) };
}

/** The mark that an entry was deleted, as a statement for a batch that has taken the turn. */
const mark = (db: Db, ownerId: string, id: string, onlyIf: SQL = sql`true`) => {
  const empty = { name: null, timing: null, words: null, createdAt: null, deleted: true };
  const now = { version: numberTaken(db, ownerId), changedAt: serverTime };
  return db
    .insert(entries)
    .values({ ownerId, id, ...empty, ...now })
    .onConflictDoUpdate({
      target: [entries.ownerId, entries.id],
      set: { ...empty, ...now },
      setWhere: sql`not ${entries.deleted} and ${onlyIf}`,
    })
    .returning();
};

export interface Changes {
  entries: Entry[];
  deleted: DeletedEntry[];
  /** Ask from here next time. */
  next: number;
  /** Whether there is another page now. */
  more: boolean;
}

export const PAGE_ROWS = 1000;
/** Vercel refuses to send more than 4.5 MB. This is the size as JSON, with room to spare. */
export const PAGE_BYTES = 3_000_000;

/**
 * What changed after number `since`, oldest change first. From 0 that is
 * everything. Null when this person's changes have not reached `since`.
 */
export async function changesSince(db: Db, ownerId: string, since: number): Promise<Changes | null> {
  const page = db
    .select()
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), gt(entries.version, since)))
    .orderBy(asc(entries.version))
    .limit(PAGE_ROWS + 1)
    .as("page");
  const measured = db
    .select({
      ...page._.selectedFields,
      place: sql<number>`(row_number() over (order by ${page.version}))::int`.as("place"),
      found: sql<number>`(count(*) over ())::int`.as("found"),
      bytes: sql<number>`sum(octet_length(row_to_json("page")::text)) over (order by ${page.version})`.as("bytes"),
    })
    .from(page)
    .as("measured");
  const rows = await withoutValues(async () =>
    db
      .select()
      .from(measured)
      // Always at least one, or a reader could never get past it.
      .where(or(eq(measured.place, 1), and(lte(measured.place, PAGE_ROWS), lte(measured.bytes, PAGE_BYTES))))
      .orderBy(asc(measured.version)),
  );
  if (rows.length === 0 && since > 0) {
    // A number from the future: a mistake, or the database went back to an older
    // copy. This cannot tell once the numbers catch up. See changeCounters.
    if (since > (await withoutValues(() => lastNumber(db, ownerId)))) return null;
  }
  return {
    entries: rows.filter((row) => !row.deleted).map(toEntry),
    deleted: rows.filter((row) => row.deleted).map(toDeleted),
    next: rows.at(-1)?.version ?? since,
    more: rows.length > 0 && rows.length < rows[0].found,
  };
}
