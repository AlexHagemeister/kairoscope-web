// Erases photo files. The database holds the list of what is left to erase,
// written together with the deletion itself, so a failure here only means the
// files wait for the daily run.

import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { reasonOf } from "@/server/api";
import type { Db } from "@/server/db/client";
import { withoutValues } from "@/server/db/errors";
import { photos } from "@/server/db/schema";
import type { PhotoFiles } from "./files";
import { EMPTY } from "./store";

/** Longest to spend on it while a person waits. */
const WHILE_WAITING_MS = 8000;
const AT_ONCE = 25;
/** Far more than the time allows. What is left waits for the next run. */
const MOST_ROWS = 10_000;

/**
 * An upload that began while its link worked can still land after the link has
 * run out, and after an erase. So files stay on the list for a day past that,
 * and are erased again.
 */
const nothingCanArrive = sql`(${photos.linksUntil} is null or ${photos.linksUntil} < now() - interval '1 day')`;

export interface Erased {
  /** Rows whose files are gone for good. */
  done: number;
  /** Rows that storage failed on. */
  failed: number;
}

/**
 * Erases files on the list: those of the photos just deleted, or with null, all
 * of them. Never throws, because the deletion it follows has already happened.
 */
export async function eraseFiles(
  db: Db,
  files: () => PhotoFiles,
  just: { ownerId: string; ids: string[] } | null,
  forMs = WHILE_WAITING_MS,
): Promise<Erased> {
  const signal = AbortSignal.timeout(forMs);
  const erased: Erased = { done: 0, failed: 0 };
  const failed = (error: unknown) => {
    // Once is enough to tell why.
    if (erased.failed++ === 0) console.error("erasing photo files failed:", reasonOf(error));
  };
  if (just?.ids.length === 0) return erased;
  const these = just ? and(eq(photos.ownerId, just.ownerId), inArray(photos.id, just.ids)) : undefined;
  try {
    const rows = await withoutValues(async () =>
      db
        .select({ ownerId: photos.ownerId, id: photos.id, fullKept: photos.fullKept })
        .from(photos)
        .where(and(photos.filesToErase, these))
        // In no order, so when time runs out it is not always the same ones that wait.
        .orderBy(sql`random()`)
        .limit(MOST_ROWS),
    );
    const eraseOne = async ({ fullKept, ...row }: (typeof rows)[number]) => {
      try {
        const full = files().erase({ ...row, copy: "full" }, signal);
        // A linked photo has none, unless code from before there were links took one in. So it is asked for, and not waited for.
        if (!fullKept) full.catch(() => {});
        await Promise.all([fullKept && full, files().erase({ ...row, copy: "small" }, signal)]);
        if (await finish(db, row)) erased.done += 1;
      } catch (error) {
        failed(error);
      }
    };
    for (let at = 0; at < rows.length && !signal.aborted; at += AT_ONCE) {
      await Promise.all(rows.slice(at, at + AT_ONCE).map(eraseOne));
    }
  } catch (error) {
    failed(error);
  }
  return erased;
}

/** Takes a photo off the list, if its files cannot come back. False when they still could. */
async function finish(db: Db, { ownerId, id }: { ownerId: string; id: string }): Promise<boolean> {
  const row = and(eq(photos.ownerId, ownerId), eq(photos.id, id), photos.filesToErase, nothingCanArrive);
  const [deleted, abandoned] = await withoutValues(async () =>
    db.batch([
      db.update(photos).set({ filesToErase: false, linksUntil: null }).where(and(row, eq(photos.stage, "deleted"))).returning({ id: photos.id }),
      // Nobody was ever told of this one, so the ID can be used again.
      db.delete(photos).where(and(row, eq(photos.stage, "abandoned"))).returning({ id: photos.id }),
    ]),
  );
  return deleted.length + abandoned.length > 0;
}

/** Clears the links of photos that are gone. Only code from before there were links leaves any. */
export const clearLeftLinks = (db: Db) =>
  withoutValues(async () =>
    db.update(photos).set({ libraryId: null }).where(and(inArray(photos.stage, ["deleted", "abandoned"]), isNotNull(photos.libraryId))),
  );

/** Puts uploads that nobody finished on the list. */
export async function abandonOldUploads(db: Db): Promise<number> {
  const rows = await withoutValues(async () =>
    db
      .update(photos)
      .set({ ...EMPTY, stage: "abandoned", filesToErase: true })
      .where(and(eq(photos.stage, "uploading"), lt(photos.linksUntil, sql`now() - interval '1 day'`)))
      .returning({ id: photos.id }),
  );
  return rows.length;
}
