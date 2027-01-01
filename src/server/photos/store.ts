// A person's photos in the database. Every function takes the owner first and
// can reach only their rows. Every query goes through withoutValues, so a
// failure never logs anything of a person's.
//
// Every write is a batch that takes the person's turn first. Deleting an entry
// takes the same turn, so a photo cannot slip onto an entry as it is deleted.

import { and, asc, eq, exists, gt, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DeletedPhoto, Photo, PhotoCopy, PhotoFacts, PhotoHome } from "@/core/photo";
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
    fullKept: row.fullKept,
    ...(row.libraryId !== null && { libraryId: row.libraryId }),
    version: row.version!,
    changedAt: row.changedAt.toISOString(),
  };
}
const toDeleted = (row: Row): DeletedPhoto => ({ id: row.id, deletedAt: row.changedAt.toISOString() });

const isPhoto = (ownerId: string, id: string) => and(eq(photos.ownerId, ownerId), eq(photos.id, id));
const linksUntil = sql<Date>`clock_timestamp() + ${UPLOAD_LINK_SECONDS} * interval '1 second'`;
/** What a photo's row loses when it is deleted or abandoned. `fullKept` stays, since it says which files have to be erased. */
export const EMPTY = {
  entryId: null, place: null, taken: null, type: null, bytes: null, width: null, height: null, createdAt: null,
  libraryId: null,
};

export type Placed =
  /** Its files are not known to be here yet. New upload links are safe to give out. */
  | { kind: "uploading" }
  | { kind: "kept"; photo: Photo }
  /** The ID is in use for a photo that is not this one. */
  | { kind: "photo_differs" | "no_entry" }
  /** Another request is sending the full-size file under this ID, and this one would not. */
  | { kind: "full_expected" }
  /** `id` is what was deleted: this photo, or the entry it was for. */
  | { kind: "deleted"; id: string }
  /** Files from an upload nobody finished are being erased under this ID. */
  | { kind: "busy" };

/**
 * Makes room for a photo on an entry, or finds what is already there. The same call twice changes nothing.
 *
 * Two devices can have the same photo under the same ID, and only one of them may mean to keep the full-size
 * file. One that is kept is the answer to both. While it is not, `fullKept` goes from false to true and never
 * back: a full file may have been sent by then, and the row has to go on saying so until that is erased.
 */
export async function placePhoto(db: Db, ownerId: string, id: string, facts: PhotoFacts & PhotoHome): Promise<Placed> {
  const { entryId, place, type, bytes, width, height, fullKept, libraryId = null } = facts;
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
              fullKept: sql<boolean>`${fullKept}::boolean`.as("full_kept"),
              libraryId: sql<string | null>`${libraryId}::text`.as("library_id"),
            })
            .from(entries)
            .where(and(eq(entries.ownerId, ownerId), eq(entries.id, entryId), eq(entries.deleted, false))),
        )
        .onConflictDoUpdate({
          target: [photos.ownerId, photos.id],
          set: { place, linksUntil, fullKept, ...(libraryId !== null && { libraryId }) },
          setWhere: sql`${photos.stage} = 'uploading' and ${same} and (${fullKept}::boolean or not ${photos.fullKept})`,
        }),
      db.select({ photo: photos, same }).from(photos).where(isPhoto(ownerId, id)),
      db.select({ deleted: entries.deleted }).from(entries).where(and(eq(entries.ownerId, ownerId), eq(entries.id, entryId))),
    ]),
  );
  if (!row) {
    if (entry && !entry.deleted) throw new Error("A photo was neither placed nor found");
    return entry ? { kind: "deleted", id: entryId } : { kind: "no_entry" };
  }
  const { photo } = row;
  if (photo.stage === "deleted") return { kind: "deleted", id };
  if (photo.stage === "abandoned") return { kind: "busy" };
  if (!row.same) return { kind: "photo_differs" };
  if (photo.stage === "kept") return { kind: "kept", photo: toPhoto(photo) };
  return { kind: photo.fullKept === fullKept ? "uploading" : "full_expected" };
}

/**
 * Lets a photo be seen, once its files are known to be here: both, or only the
 * small copy when `fullKept` is false. Call it right after `placePhoto`: that
 * keeps the upload from counting as abandoned. "gone" when the photo was deleted
 * meanwhile, and "busy" when another request began to send its full-size file.
 */
export async function keepPhoto(db: Db, ownerId: string, id: string, fullKept: boolean): Promise<Photo | "gone" | "busy"> {
  const [, , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      db
        .update(photos)
        .set({ stage: "kept", version: numberTaken(db, ownerId), changedAt: serverTime })
        .where(and(isPhoto(ownerId, id), eq(photos.stage, "uploading"), eq(photos.fullKept, fullKept))),
      db.select().from(photos).where(isPhoto(ownerId, id)),
    ]),
  );
  // Another request may have kept it first, which is just as good.
  if (row?.stage === "kept") return toPhoto(row);
  return row?.stage === "uploading" ? "busy" : "gone";
}

export type Changed =
  | { kind: "saved" | "changed_elsewhere"; photo: Photo }
  | { kind: "no_photo" | "deleted" };

/** What can change about a photo that is kept: where it goes among its entry's photos, and what the library calls it. */
export type PhotoChange = Partial<Pick<Photo, "place" | "libraryId">>;

/** Changes what it is given and nothing else. `version` is the one the person was looking at. */
export async function changePhoto(db: Db, ownerId: string, id: string, change: PhotoChange, version: number): Promise<Changed> {
  const [, , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      db
        .update(photos)
        .set({ ...change, version: numberTaken(db, ownerId), changedAt: serverTime })
        .where(and(isPhoto(ownerId, id), eq(photos.stage, "kept"), eq(photos.version, version))),
      db.select().from(photos).where(isPhoto(ownerId, id)),
    ]),
  );
  if (row?.stage === "deleted") return { kind: "deleted" };
  if (row?.stage !== "kept") return { kind: "no_photo" };
  // As it was to be: changed just now, or by the same request before.
  const isSaved = (change.place ?? row.place) === row.place && (change.libraryId ?? row.libraryId) === row.libraryId;
  return { kind: isSaved ? "saved" : "changed_elsewhere", photo: toPhoto(row) };
}

/** An entry's row that holds no words of anybody's. */
export const isBareRow = sql<boolean>`(${entries.name} = '' and ${entries.words} is null)`;
/** Whether an entry has a photo, kept or on its way. The ones that are deleted name no entry. */
export const hasPhotos = (db: Db) => {
  const its = alias(photos, "its");
  return exists(db.select({ id: its.id }).from(its)
    .where(and(eq(its.ownerId, entries.ownerId), eq(its.entryId, entries.id))));
};

/**
 * Whether a photo is on its way to an entry and may still arrive, which is as long as a link for its files works.
 * Each request for it makes that an hour again, so one that somebody gave up on stops counting by itself.
 */
export const expectsPhoto = (db: Db) => {
  const its = alias(photos, "its");
  return exists(db.select({ id: its.id }).from(its)
    .where(and(eq(its.ownerId, entries.ownerId), eq(its.entryId, entries.id), eq(its.stage, "uploading"), gt(its.linksUntil, serverTime))));
};

/**
 * Leaves the mark that a photo was deleted, and its files on the list to erase.
 * An ID that was never used gets the mark too: its first request may still be
 * on the way.
 */
export const deletePhoto = async (db: Db, ownerId: string, id: string): Promise<DeletedPhoto> =>
  toDeleted(await markDeleted(db, ownerId, id, sql`${photos.stage} <> 'deleted'`));

/**
 * The same for an upload somebody gave up on. A photo that is kept stays, and is the answer: a device
 * cannot know whether another one, or an earlier try of its own, has finished it. That is looked at
 * here, in this person's turn.
 */
export async function deleteIfUnfinished(db: Db, ownerId: string, id: string): Promise<{ deleted: DeletedPhoto | null; photo?: Photo }> {
  const row = await markDeleted(db, ownerId, id, sql`${photos.stage} in ('uploading', 'abandoned')`);
  return row.stage === "kept" ? { deleted: null, photo: toPhoto(row) } : { deleted: toDeleted(row) };
}

/** Marks it, if it is there and `onlyIf` holds or it is not there at all. Answers with how it stands then. */
async function markDeleted(db: Db, ownerId: string, id: string, onlyIf: SQL): Promise<Row> {
  const mark = { stage: "deleted" as const, version: numberTaken(db, ownerId), changedAt: serverTime };
  const [, , [row]] = await withoutValues(async () =>
    db.batch([
      takeNumber(db, ownerId),
      db
        .insert(photos)
        .values({ ownerId, id, ...mark })
        .onConflictDoUpdate({
          target: [photos.ownerId, photos.id],
          set: { ...EMPTY, ...mark, filesToErase: true },
          setWhere: onlyIf,
        }),
      db.select().from(photos).where(isPhoto(ownerId, id)),
    ]),
  );
  return row;
}

/**
 * The same for every photo of an entry, as a statement for the batch that
 * deletes the entry, after the one that takes the turn and the one that marks the
 * entry. Where that one changed nothing (an old version), they stay. Each photo
 * gets a number of its own, because a reader pages through them by number.
 */
export const markPhotosDeleted = (db: Db, ownerId: string, entryId: string) =>
  db.execute<{ id: string }>(sql`
    with doomed as (
      select id, row_number() over (order by id) as nth from photos
      where owner_id = ${ownerId} and entry_id = ${entryId}::uuid
        and exists (select 1 from entries where entries.owner_id = ${ownerId} and entries.id = ${entryId}::uuid and entries.deleted)
    ), numbers as (
      update ${changeCounters} set last = last + (select count(*) from doomed)
      where owner_id = ${ownerId} returning last - (select count(*) from doomed) as before
    )
    update photos set stage = 'deleted', files_to_erase = true, version = numbers.before + doomed.nth,
      changed_at = clock_timestamp(), entry_id = null, place = null, taken = null, type = null, bytes = null,
      width = null, height = null, created_at = null, library_id = null
    from doomed, numbers where photos.owner_id = ${ownerId} and photos.id = doomed.id
    returning photos.id`);

/** Which of these photos this person has, with this copy of them here. */
export async function photosToShow(db: Db, ownerId: string, ids: string[], copy: PhotoCopy): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await withoutValues(async () =>
    db
      .select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.ownerId, ownerId), inArray(photos.id, ids), eq(photos.stage, "kept"), copy === "full" ? photos.fullKept : undefined)),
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

/** A photo takes under 3 KB, so a full page is far below what Vercel will send. */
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
