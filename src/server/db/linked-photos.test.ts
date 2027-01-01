// The migration 0003_linked_photos on a database that holds photos from before it, and the code from
// before it on the database after.

import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { handleDailyErase, handleDeletePhoto, handlePhotoChanges, handlePhotoLinks } from "@/server/photos/handler";
import { testBucket } from "@/server/photos/test-files";
import { connectTest, migrateTest, migrationsFolder } from "./test-database";

const ENTRY = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [KEPT, UPLOADING, DELETED, ABANDONED, LATER] = [1, 2, 3, 4, 5].map(id);
const ROWS = "select * from photos order by id";

let pg: PGlite;
let before: Record<string, unknown>[];
let folder: string;

/** Adds a photo and deletes one, naming only the columns there were before. */
const addAsBefore = (photo: string, stage: string, version: number | null) => pg.query(
  `insert into photos (owner_id, id, stage, entry_id, place, taken, type, bytes, width, height, version, changed_at, created_at, links_until, files_to_erase)
   values ('ada', $1, $2, $3, 1, null, 'image/heic', 5000000, 4032, 3024, $4, now(), now(), now(), false)`,
  [photo, stage, ENTRY, version],
);
const deleteAsBefore = (photo: string, stage: string, version: number | null) => pg.query(
  `update photos set stage = $2, version = $3, files_to_erase = true, entry_id = null, place = null, taken = null, type = null,
     bytes = null, width = null, height = null, created_at = null where id = $1`,
  [photo, stage, version],
);

beforeAll(async () => {
  // The folder as it was: the journal says which migrations there are.
  folder = mkdtempSync(path.join(tmpdir(), "kairoscope-migrations-"));
  cpSync(migrationsFolder, folder, { recursive: true });
  const file = path.join(folder, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(file, "utf8"));
  const at = journal.entries.findIndex(({ tag }: { tag: string }) => tag === "0003_linked_photos");
  expect(at).toBe(3);
  writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, at) }));

  pg = await PGlite.create();
  await migrateTest(pg, folder);
  await pg.exec(`
    insert into users (id, name, email) values ('ada', 'Ada', 'ada@example.com');
    insert into change_counters values ('ada', 10);
    insert into entries (owner_id, id, name, timing, version, changed_at, created_at)
      values ('ada', '${ENTRY}', 'Rain', '{"start":{"v":1,"from":{"year":2009},"about":true},"end":null}', 1, now(), now());`);
  await addAsBefore(KEPT, "kept", 2);
  await addAsBefore(UPLOADING, "uploading", null);
  await addAsBefore(DELETED, "kept", 3);
  await deleteAsBefore(DELETED, "deleted", 4);
  await addAsBefore(ABANDONED, "uploading", null);
  await deleteAsBefore(ABANDONED, "abandoned", null);
  before = (await pg.query<Record<string, unknown>>(ROWS)).rows;
  await migrateTest(pg);
}, 60_000);
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await pg.close();
});

test("every photo from before stays as it was, with its full-size file kept and no link", async () => {
  expect(before).toHaveLength(4);
  expect(before[0]).not.toHaveProperty("full_kept");
  expect((await pg.query(ROWS)).rows).toEqual(before.map((row) => ({ ...row, full_kept: true, library_id: null })));
});

test("the code from before can go on adding and deleting photos", async () => {
  await addAsBefore(LATER, "uploading", null);
  await pg.query("update photos set stage = 'kept', version = 5 where id = $1", [LATER]);
  expect((await pg.query("select full_kept, library_id from photos where id = $1", [LATER])).rows).toEqual([{ full_kept: true, library_id: null }]);
  await deleteAsBefore(LATER, "deleted", 6);
});

test("a photo from before is read, opened, and erased whole", async () => {
  const bucket = testBucket();
  const db = await connectTest(pg);
  const backend = { who: async () => ({ id: "ada" }), db: () => db, files: () => bucket.files };
  const headers = { "content-type": "application/json" };
  const ask = (method: string, at: string, body?: object) =>
    new Request(`https://kairoscope.test/api/v1/photos${at}`, { method, headers, ...(body && { body: JSON.stringify(body) }) });
  for (const copy of ["full", "small"]) bucket.stored.set(`ada/${KEPT}/${copy}`, 1);

  const { photos } = await (await handlePhotoChanges(ask("GET", ""), backend)).json();
  expect(photos).toMatchObject([{ id: KEPT, fullKept: true }]);
  expect(photos[0]).not.toHaveProperty("libraryId");
  const { links } = await (await handlePhotoLinks(ask("POST", "/links", { copy: "full", ids: [KEPT] }), backend)).json();
  expect(Object.keys(links)).toEqual([KEPT]);
  expect((await handleDeletePhoto(ask("DELETE", `/${KEPT}`), KEPT, backend)).status).toBe(200);
  expect(bucket.stored.size).toBe(0);
});

test("the code from before can delete linked photos and clean up, and the daily run then clears what it left", async () => {
  const [ONE, OF_ENTRY, STUCK] = [6, 7, 8].map(id);
  const link = (photo: string) => pg.query("update photos set full_kept = false, library_id = 'TEST:001:x' where id = $1", [photo]);
  for (const [photo, version] of [[ONE, 41], [OF_ENTRY, 42]] as const) {
    await addAsBefore(photo, "kept", version);
    await link(photo);
  }
  await addAsBefore(STUCK, "uploading", null);
  await link(STUCK);
  await pg.query("update photos set links_until = now() - interval '2 days' where id = any($1)", [[ONE, OF_ENTRY, STUCK]]);
  await pg.query("update change_counters set last = 60");

  // What the code from before runs: for one photo, for an entry's photos, and every day.
  await pg.query(`insert into photos (owner_id, id, stage, version, changed_at) values ('ada', $1, 'deleted', 51, clock_timestamp())
    on conflict (owner_id, id) do update set entry_id = null, place = null, taken = null, type = null, bytes = null, width = null, height = null,
      created_at = null, stage = 'deleted', version = 51, changed_at = clock_timestamp(), files_to_erase = true where photos.stage <> 'deleted'`, [ONE]);
  await pg.query(`update photos set stage = 'deleted', files_to_erase = true, version = 52, changed_at = clock_timestamp(), entry_id = null, place = null,
      taken = null, type = null, bytes = null, width = null, height = null, created_at = null where owner_id = 'ada' and id = $1`, [OF_ENTRY]);
  const abandoned = await pg.query(`update photos set entry_id = null, place = null, taken = null, type = null, bytes = null, width = null, height = null,
      created_at = null, stage = 'abandoned', files_to_erase = true where stage = 'uploading' and links_until < now() - interval '1 day' returning id`);
  expect(abandoned.rows).toEqual([{ id: STUCK }]);
  const done = await pg.query("update photos set files_to_erase = false, links_until = null where id = $1 and files_to_erase and stage = 'deleted' returning id", [ONE]);
  expect(done.rows).toHaveLength(1);
  const left = "select id from photos where library_id is not null order by id";
  expect((await pg.query(left)).rows).toEqual([{ id: ONE }, { id: OF_ENTRY }, { id: STUCK }]);

  // One that is there keeps its link.
  await addAsBefore(id(9), "kept", 53);
  await link(id(9));
  const db = await connectTest(pg);
  const run = new Request("https://kairoscope.test/api/cron/photos", { headers: { authorization: "Bearer secret" } });
  const answer = await handleDailyErase(run, "secret", { who: async () => null, db: () => db, files: () => testBucket().files });
  expect(answer.status).toBe(200);
  expect((await pg.query(left)).rows).toEqual([{ id: id(9) }]);
});
