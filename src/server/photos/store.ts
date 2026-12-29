// A person's photos in the database. Every function takes the owner first and
// can reach only their rows. Every query goes through withoutValues, so a
// failure never logs anything of a person's.
//
// Every write is a batch that takes the person's turn first. Deleting an entry
// takes the same turn, so a photo cannot slip onto an entry as it is deleted.

import { and, asc, eq, exists, gt, inArray, ne, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DeletedEntry } from "@/core/entry";
import type { DeletedPhoto, Photo, PhotoFacts } from "@/core/photo";
import type { Db } from "@/server/db/client";
import { lastNumber, numberTaken, serverTime, takeNumber } from "@/server/db/counter";
import { withoutValues } from "@/server/db/errors";
import { changeCounters, entries, photos } from "@/server/db/schema";
import { UPLOAD_LINK_SECONDS } from "./files";

type Row = typeof photos.$inferSelect;

function toPhoto(row: Row): Photo {
  return {
    id: row.id,
    entryId: row.entryId!,
    place: row.place!,
    ...(row.taken !== null && { taken: row.taken }),
    type: row.type!,
    bytes: row.bytes!,
    width: row.width!,
    height: row.height!,
    version: row.version!,
    changedAt: row.changedAt.toISOString(),
  };
}
const toDeleted = (row: Row): DeletedPhoto => ({ id: row.id, deletedAt: row.changedAt.toISOString() });

const isPhoto = (ownerId: string, id: string) => and(eq(photos.ownerId, ownerId), eq(photos.id, id));
const linksUntil = sql<Date>`clock_timestamp() + ${UPLOAD_LINK_SECONDS} * interval '1 second'`;
/** What a photo's row loses when it is deleted or abandoned. */
export const EMPTY = {
  entryId: null, place: null, taken: null, type: null, bytes: null, width: null, height: null, createdAt: null,
};

export type Placed =
  /** Its files are not known to be here yet. New upload links are safe to give out. */
  | { kind: "uploading" }
  | { kind: "kept"; photo: Photo }
  /** The ID is in use for a photo that is not this one. */
  | { kind: "photo_differs" | "no_entry" | "deleted" }
  /** Files from an upload nobody finished are being erased under this ID. */
  | { kind: "busy" };

/** Makes room for a photo on an entry, or finds what is already there. The same call twice changes nothing. */
export async function placePhoto(db: Db, ownerId: string, id: string, facts: PhotoFacts): Promise<Placed> {
  const { entryId, place, type, bytes, width, height } = facts;
  const taken = sql<Row["taken"]>`${facts.taken ? JSON.stringify(facts.taken) : null}::jsonb`;
  const same = sql<boolean>`(${photos.entryId} = ${entryId}::uuid and ${photos.type} = ${type}
    and ${photos.taken} is not distinct from ${taken} and ${photos.bytes} = ${bytes}::int
    and ${photos.width} = ${width}::int and ${photos.height} = ${height}::int)`;
  const [, , [row], [entry]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      db
        .insert(photos)
        .select(
          db
            .select({
              ownerId: entries.ownerId,
              id: sql<string>`${id}::uuid`.as("id"),
              stage: sql<Row["stage"]>`'uploading'`.as("stage"),
              entryId: sql<string>`${entries.id}`.as("entry_id"),
              place: sql<number>`${place}::float8`.as("place"),
              taken: taken.as("taken"),
              type: sql<Row["type"]>`${type}::text`.as("type"),
              bytes: sql<number>`${bytes}::int`.as("bytes"),
              width: sql<number>`${width}::int`.as("width"),
              height: sql<number>`${height}::int`.as("height"),
              version: sql<null>`null::bigint`.as("version"),
              changedAt: serverTime.as("changed_at"),
              createdAt: serverTime.as("created_at"),
              linksUntil: linksUntil.as("links_until"),
              filesToErase: sql<boolean>`false`.as("files_to_erase"),
            })
            .from(entries)
            .where(and(eq(entries.ownerId, ownerId), eq(entries.id, entryId), eq(entries.deleted, false))),
        )
        .onConflictDoUpdate({
          target: [photos.ownerId, photos.id],
          set: { place, linksUntil },
          setWhere: sql`${photos.stage} = 'uploading' and ${same}`,
        }),
      db.select({ photo: photos, same }).from(photos).where(isPhoto(ownerId, id)),
      db.select({ deleted: entries.deleted }).from(entries).where(and(eq(entries.ownerId, ownerId), eq(entries.id, entryId))),
    ]),
  );
  if (!row) {
    if (entry && !entry.deleted) throw new Error("A photo was neither placed nor found");
    return { kind: entry ? "deleted" : "no_entry" };
  }
  const { photo } = row;
  if (photo.stage === "deleted") return { kind: "deleted" };
  if (photo.stage === "abandoned") return { kind: "busy" };
  if (!row.same) return { kind: "photo_differs" };
  return photo.stage === "kept" ? { kind: "kept", photo: toPhoto(photo) } : { kind: "uploading" };
}

/**
 * Lets a photo be seen, once both files are known to be here. Call it right
 * after `placePhoto`: that keeps the upload from counting as abandoned. Null
 * when the photo was deleted meanwhile.
 */
export async function keepPhoto(db: Db, ownerId: string, id: string): Promise<Photo | null> {
  const [, , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      db
        .update(photos)
        .set({ stage: "kept", version: numberTaken(db, ownerId), changedAt: serverTime })
        .where(and(isPhoto(ownerId, id), eq(photos.stage, "uploading"))),
      // Another request may have done it first, which is just as good.
      db.select().from(photos).where(and(isPhoto(ownerId, id), eq(photos.stage, "kept"))),
    ]),
  );
  return row ? toPhoto(row) : null;
}

export type Moved =
  | { kind: "saved" | "changed_elsewhere"; photo: Photo }
  | { kind: "no_photo" | "deleted" };

/** Moves a photo among its entry's photos. `version` is the one the person was looking at. */
export async function movePhoto(db: Db, ownerId: string, id: string, place: number, version: number): Promise<Moved> {
  const [, , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      db
        .update(photos)
        .set({ place, version: numberTaken(db, ownerId), changedAt: serverTime })
        .where(and(isPhoto(ownerId, id), eq(photos.stage, "kept"), eq(photos.version, version))),
      db.select().from(photos).where(isPhoto(ownerId, id)),
    ]),
  );
  if (row?.stage === "deleted") return { kind: "deleted" };
  if (row?.stage !== "kept") return { kind: "no_photo" };
  // The place it was to go to: moved just now, or by the same request before.
  return { kind: row.place === place ? "saved" : "changed_elsewhere", photo: toPhoto(row) };
}

// An entry that says nothing is its photos (`isBare` in core). It cannot be seen without one, so it
// never stays behind: it goes with its last photo, and the daily run finds those whose photo never came.

/** An entry's row that holds no words of anybody's. */
export const isBareRow = sql<boolean>`(${entries.name} = '' and ${entries.words} is null)`;
/** Whether an entry has a photo, kept or on its way. The ones that are deleted name no entry. */
export const hasPhotos = (db: Db, except?: string) => {
  const its = alias(photos, "its");
  return exists(db.select({ id: its.id }).from(its)
    .where(and(eq(its.ownerId, entries.ownerId), eq(its.entryId, entries.id), except ? ne(its.id, except) : undefined)));
};

/** Deletes an entry that says nothing, and never another, as a statement for a batch that has taken the turn. */
const deleteBare = (db: Db, ownerId: string, which: SQL | undefined) =>
  db
    .update(entries)
    .set({ name: null, timing: null, words: null, createdAt: null, deleted: true, version: numberTaken(db, ownerId), changedAt: serverTime })
    .where(and(eq(entries.ownerId, ownerId), eq(entries.deleted, false), isBareRow, which))
    .returning({ id: entries.id, changedAt: entries.changedAt });

/** Deletes entries that say nothing and whose photo never came: longer ago than an upload's links last, and the day it then has to land. */
export async function deleteEmptyEntries(db: Db, most = 200): Promise<number> {
  const isEmpty = and(sql`${entries.changedAt} < now() - interval '2 days'`, sql`not ${hasPhotos(db)}`);
  const rows = await withoutValues(async () =>
    db.select({ ownerId: entries.ownerId, id: entries.id }).from(entries).where(and(eq(entries.deleted, false), isBareRow, isEmpty)).limit(most),
  );
  let count = 0;
  for (const { ownerId, id } of rows) {
    // Looked at again in its turn: a photo may have come, or a name.
    const [, gone] = await withoutValues(async () =>
      db.batch([takeNumber(db, ownerId), deleteBare(db, ownerId, and(eq(entries.id, id), isEmpty))]));
    count += gone.length;
  }
  return count;
}

/**
 * Leaves the mark that a photo was deleted, and its files on the list to erase.
 * An ID that was never used gets the mark too: its first request may still be
 * on the way. An entry that was nothing but this photo goes with it.
 */
export async function deletePhoto(db: Db, ownerId: string, id: string): Promise<{ deleted: DeletedPhoto; entry?: DeletedEntry }> {
  const mark = { stage: "deleted" as const, version: numberTaken(db, ownerId), changedAt: serverTime };
  const its = db.select({ id: photos.entryId }).from(photos).where(isPhoto(ownerId, id));
  const [, [entry], , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      deleteBare(db, ownerId, and(inArray(entries.id, its), sql`not ${hasPhotos(db, id)}`)),
      db
        .insert(photos)
        .values({ ownerId, id, ...mark })
        .onConflictDoUpdate({
          target: [photos.ownerId, photos.id],
          set: { ...EMPTY, ...mark, filesToErase: true },
          setWhere: sql`${photos.stage} <> 'deleted'`,
        }),
      db.select().from(photos).where(isPhoto(ownerId, id)),
    ]),
  );
  return { deleted: toDeleted(row), ...(entry && { entry: { id: entry.id, deletedAt: entry.changedAt.toISOString() } }) };
}

/**
 * The same for every photo of an entry, as a statement for the batch that
 * deletes the entry, after the one that takes the turn. Each photo gets a number
 * of its own, because a reader pages through them by number.
 */
export const markPhotosDeleted = (db: Db, ownerId: string, entryId: string) =>
  db.execute<{ id: string }>(sql`
    with doomed as (
      select id, row_number() over (order by id) as nth from photos
      where owner_id = ${ownerId} and entry_id = ${entryId}::uuid
    ), numbers as (
      update ${changeCounters} set last = last + (select count(*) from doomed)
      where owner_id = ${ownerId} returning last - (select count(*) from doomed) as before
    )
    update photos set stage = 'deleted', files_to_erase = true, version = numbers.before + doomed.nth,
      changed_at = clock_timestamp(), entry_id = null, place = null, taken = null, type = null, bytes = null,
      width = null, height = null, created_at = null
    from doomed, numbers where photos.owner_id = ${ownerId} and photos.id = doomed.id
    returning photos.id`);

/** Which of these photos this person has. */
export async function photosToShow(db: Db, ownerId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await withoutValues(async () =>
    db
      .select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.ownerId, ownerId), inArray(photos.id, ids), eq(photos.stage, "kept"))),
  );
  return rows.map((row) => row.id);
}

export interface PhotoChanges {
  photos: Photo[];
  deleted: DeletedPhoto[];
  /** Ask from here next time. */
  next: number;
  /** Whether there is another page now. */
  more: boolean;
}

/** A photo takes under 1 KB, so a full page is far below what Vercel will send. */
export const PAGE_ROWS = 1000;

/** What changed after number `since`, oldest change first. Null when this person's changes have not reached it. */
export async function photosSince(db: Db, ownerId: string, since: number): Promise<PhotoChanges | null> {
  const found = await withoutValues(async () =>
    db
      .select()
      .from(photos)
      // An upload that is not finished has no number, so it is not here.
      .where(and(eq(photos.ownerId, ownerId), gt(photos.version, since)))
      .orderBy(asc(photos.version))
      .limit(PAGE_ROWS + 1),
  );
  if (found.length === 0 && since > (await withoutValues(() => lastNumber(db, ownerId)))) return null;
  const rows = found.slice(0, PAGE_ROWS);
  return {
    photos: rows.filter((row) => row.stage === "kept").map(toPhoto),
    deleted: rows.filter((row) => row.stage === "deleted").map(toDeleted),
    next: rows.at(-1)?.version ?? since,
    more: found.length > rows.length,
  };
}
