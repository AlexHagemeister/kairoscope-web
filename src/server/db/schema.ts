// The database schema. `bun run db:generate` writes the SQL migrations in
// drizzle/ from this file. Never edit a migration that has been applied: change
// this file and generate a new one.

import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import type { EntryTiming } from "@/core/time";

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

// What people put on the line. src/server/entries/store.ts is the only code
// that reads or writes these two tables.

// Removing a person is refused while they have entries. When that is built it
// has to erase photo files too, which a cascade would leave behind.
const owner = () =>
  text("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });

/**
 * One counter per person. Every write to their entries takes the next number
 * and holds this row until it commits, so their numbers commit in order. Anyone
 * who has seen number 7 has seen everything up to 7.
 *
 * After restoring an older copy of the database, add the same large number to
 * every counter and to every entry's version. Otherwise numbers people's devices
 * have seen are used again, and those devices miss changes.
 */
export const changeCounters = pgTable("change_counters", {
  ownerId: owner().primaryKey(),
  last: bigint("last", { mode: "number" }).notNull(),
});

/**
 * The key is the person and the ID together, so an ID that somebody else uses is
 * just an ID this person has not used.
 *
 * For photos: a table of their own that refers to (owner_id, id) and takes its
 * numbers from the same counter. Adding one then never touches the entry, and a
 * save of the entry never touches its photos.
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
