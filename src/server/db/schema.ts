// The database schema. `bun run db:generate` writes the SQL migrations in
// drizzle/ from this file. Never edit a migration that has been applied: change
// this file and generate a new one.

import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, doublePrecision, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";
import type { PhotoType } from "@/core/photo";
import type { EntryTiming, GivenDate } from "@/core/time";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => instant("created_at").notNull().defaultNow();
const updatedAt = () =>
  instant("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// Better Auth's tables. The object keys are its own field names and must not
// change. Table and column names are ours. IDs are text because Better Auth
// makes them.

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: instant("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Better Auth needs these columns to exist. auth.ts keeps the tokens out.
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: instant("access_token_expires_at"),
    refreshTokenExpiresAt: instant("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_user_id_idx").on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: instant("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

// What people put on the line. src/server/entries/store.ts reads and writes
// entries, and src/server/photos/store.ts photos.

// Removing a person is refused while they have entries. When that is built it
// has to erase photo files too, which a cascade would leave behind.
const owner = () =>
  text("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });

/**
 * One counter per person. Every write to their entries or photos takes the next
 * number and holds this row until it commits, so their numbers commit in order.
 * Anyone who has seen number 7 has seen everything up to 7.
 *
 * After restoring an older copy of the database, add the same large number to
 * every counter and to every entry's and photo's version. Otherwise numbers
 * people's devices have seen are used again, and those devices miss changes.
 * Restoring never brings back photo files. A photo deleted since comes back
 * without its files, and one added since leaves files that no row knows of.
 */
export const changeCounters = pgTable("change_counters", {
  ownerId: owner().primaryKey(),
  last: bigint("last", { mode: "number" }).notNull(),
});

/**
 * The key is the person and the ID together, so an ID that somebody else uses is
 * just an ID this person has not used.
 */
export const entries = pgTable(
  "entries",
  {
    ownerId: owner(),
    id: uuid("id").notNull(),
    name: text("name"),
    timing: jsonb("timing").$type<EntryTiming>(),
    words: text("words"),
    /** The number this person's counter gave the last change. */
    version: bigint("version", { mode: "number" }).notNull(),
    changedAt: instant("changed_at").notNull(),
    // Not in the API yet. Kept because it cannot be worked out later.
    createdAt: instant("created_at"),
    deleted: boolean("deleted").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.id] }),
    unique("entries_owner_version_unique").on(t.ownerId, t.version),
    // A deleted entry keeps its ID, its owner, and when, and nothing else.
    check(
      "entries_deleted_is_empty",
      sql`case when ${t.deleted}
        then ${t.name} is null and ${t.timing} is null and ${t.words} is null and ${t.createdAt} is null
        else ${t.name} is not null and ${t.timing} is not null and ${t.createdAt} is not null end`,
    ),
  ],
);

/**
 * A photo's row. Its files are in the bucket, under a name made from the
 * owner and the ID (src/server/photos/files.ts), so a row that has lost
 * everything else can still say which files to erase.
 *
 * A table of its own, so adding a photo never touches the entry, and a save of
 * the entry never touches its photos.
 */
export const photos = pgTable(
  "photos",
  {
    ownerId: owner(),
    id: uuid("id").notNull(),
    /**
     * - uploading: links were handed out, and not every file is here yet.
     *   Nobody is told of it.
     * - kept: its files are here: both, or the small copy alone when `fullKept` is false.
     * - deleted: the mark that it was, for syncing. Never goes away.
     * - abandoned: nobody finished the upload. Goes away once its files are erased.
     */
    stage: text("stage").$type<"uploading" | "kept" | "deleted" | "abandoned">().notNull(),
    entryId: uuid("entry_id"),
    place: doublePrecision("place"),
    /** As the file says it, and null when it does not say. */
    taken: jsonb("taken").$type<GivenDate>(),
    type: text("type").$type<PhotoType>(),
    bytes: integer("bytes"),
    width: integer("width"),
    height: integer("height"),
    version: bigint("version", { mode: "number" }),
    changedAt: instant("changed_at").notNull(),
    // Not in the API. Kept because it cannot be worked out later.
    createdAt: instant("created_at"),
    /** When the last upload link stops working. A file can arrive until then, and a little after. */
    linksUntil: instant("links_until"),
    /** The to-do list for erasing. Only an erase that worked, after no more files can arrive, clears it. */
    filesToErase: boolean("files_to_erase").notNull().default(false),
    /**
     * Whether the full-size file is kept here. False for a photo that stays in the person's own library:
     * then no link to send a full file was ever given out, and there is only the small copy to erase.
     */
    fullKept: boolean("full_kept").notNull().default(true),
    /** What the person's photo library calls it, from a native app. As private as the rest. */
    libraryId: text("library_id"),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.id] }),
    unique("photos_owner_version_unique").on(t.ownerId, t.version),
    foreignKey({ columns: [t.ownerId, t.entryId], foreignColumns: [entries.ownerId, entries.id] }).onDelete("restrict"),
    index("photos_entry_idx").on(t.ownerId, t.entryId),
    check(
      "photos_stage_fits",
      sql`case
        when ${t.stage} in ('uploading', 'kept') then
          ${t.entryId} is not null and ${t.place} is not null and ${t.type} is not null and ${t.bytes} is not null
          and ${t.width} is not null and ${t.height} is not null and ${t.createdAt} is not null
          and ${t.linksUntil} is not null and not ${t.filesToErase} and (${t.version} is not null) = (${t.stage} = 'kept')
        when ${t.stage} in ('deleted', 'abandoned') then
          ${t.entryId} is null and ${t.place} is null and ${t.taken} is null and ${t.type} is null and ${t.bytes} is null
          and ${t.width} is null and ${t.height} is null and ${t.createdAt} is null
          and (${t.version} is not null) = (${t.stage} = 'deleted')
        else false end`,
    ),
    // Apart from the check above, which the first photos were added under.
    check("photos_gone_has_no_link", sql`${t.libraryId} is null or ${t.stage} in ('uploading', 'kept')`),
  ],
);
