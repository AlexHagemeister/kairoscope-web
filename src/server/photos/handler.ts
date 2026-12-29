// The photos API. src/app/api/v1/API.md is its contract: change them together.

import { parseEntryId } from "@/core/entry";
import { isPlace, parseNewPhoto, SMALL_TYPE, type PhotoCopy } from "@/core/photo";
import { answer, answerFor, isVersion, LIVE, readBody, readSince, refuse, writeNext } from "@/server/api";
import { abandonOldUploads, eraseFiles } from "./erase";
import { deleteIfUnfinished, deletePhoto, keepPhoto, movePhoto, photosSince, photosToShow, placePhoto } from "./store";

/** GET /api/v1/photos?since= */
export const handlePhotoChanges = (request: Request, backend = LIVE) =>
  answerFor("photos", request, backend, async (db, ownerId) => {
    const since = readSince(request);
    const changes = since === null ? null : await photosSince(db, ownerId, since);
    return changes ? answer({ ...changes, next: writeNext(changes.next) }) : refuse("bad_since");
  });

/**
 * PUT /api/v1/photos/{id}. An app sends it, uploads the files it is asked for,
 * and sends it again until there is nothing left to upload. Every step can be
 * repeated, so wherever an app was cut off, it goes on from there.
 */
export const handleAddPhoto = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("photos", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    const body = await readBody(request);
    if (!id || !body) return refuse("invalid_request");
    const parsed = parseNewPhoto(body);
    if (!parsed.ok) return refuse(parsed.problem);
    const { smallBytes, ...facts } = parsed.value;

    const placed = await placePhoto(db, ownerId, id, facts);
    if (placed.kind === "kept") return answer({ photo: placed.photo, uploads: [] });
    if (placed.kind === "busy") return refuse("unavailable");
    if (placed.kind === "deleted") return refuse("deleted", { id: placed.id });
    if (placed.kind !== "uploading") return refuse(placed.kind);

    const files = backend.files();
    const copies = [
      { copy: "full", type: facts.type, bytes: facts.bytes },
      { copy: "small", type: SMALL_TYPE, bytes: smallBytes },
    ] as const;
    const sizes = await Promise.all(copies.map(({ copy }) => files.size({ ownerId, id, copy })));
    const missing = copies.filter((_, index) => sizes[index] === null);
    if (missing.length > 0) {
      const uploads = missing.map(({ copy, type, bytes }) => files.uploadLink({ ownerId, id, copy }, type, bytes));
      return answer({ uploads: await Promise.all(uploads) });
    }
    // A link takes only the size it was made for, so this would be a bug of ours.
    if (sizes[0] !== facts.bytes) throw new Error("A stored photo is not the size it should be");
    const photo = await keepPhoto(db, ownerId, id);
    return photo ? answer({ photo, uploads: [] }) : refuse("deleted", { id });
  });

/** PATCH /api/v1/photos/{id} */
export const handleMovePhoto = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("photos", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    const { place, version, ...others } = (await readBody(request)) ?? {};
    if (!id || !isPlace(place) || !isVersion(version) || Object.keys(others).length > 0) return refuse("invalid_request");
    const moved = await movePhoto(db, ownerId, id, place, version);
    if (moved.kind === "saved") return answer({ photo: moved.photo });
    return moved.kind === "changed_elsewhere" ? refuse(moved.kind, { photo: moved.photo }) : refuse(moved.kind);
  });

/** DELETE /api/v1/photos/{id} */
export const handleDeletePhoto = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("photos", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    if (!id) return refuse("invalid_request");
    const deleted = await deletePhoto(db, ownerId, id);
    await eraseFiles(db, backend.files, { ownerId, ids: [id] });
    return answer({ deleted });
  });

/** DELETE /api/v1/photos/{id}/if-unfinished */
export const handleDeleteIfUnfinished = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("photos", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    if (!id) return refuse("invalid_request");
    const gone = await deleteIfUnfinished(db, ownerId, id);
    if (gone.deleted) await eraseFiles(db, backend.files, { ownerId, ids: [id] });
    return answer(gone);
  });

export const MOST_LINKS = 100;

/** POST /api/v1/photos/links. A photo that is not this person's is left out, like one that does not exist. */
export const handlePhotoLinks = (request: Request, backend = LIVE) =>
  answerFor("photos", request, backend, async (db, ownerId) => {
    const { copy, ids, ...others } = (await readBody(request)) ?? {};
    if ((copy !== "small" && copy !== "full") || Object.keys(others).length > 0) return refuse("invalid_request");
    if (!Array.isArray(ids) || ids.length > MOST_LINKS) return refuse("invalid_request");
    const wanted = ids.map((id) => (typeof id === "string" ? parseEntryId(id) : null));
    if (!wanted.every((id) => id !== null)) return refuse("invalid_request");

    const theirs = await photosToShow(db, ownerId, wanted);
    const links = theirs.map(async (id) => {
      const { url, until } = await backend.files().downloadLink({ ownerId, id, copy: copy satisfies PhotoCopy });
      return [id, { url, until: until.toISOString() }] as const;
    });
    return answer({ links: Object.fromEntries(await Promise.all(links)) });
  });

/** Longest the daily run spends erasing. Its route allows a little more. */
const DAILY_MS = 45_000;

/** GET /api/cron/photos, once a day from Vercel, which sends CRON_SECRET with it. */
export async function handleDailyErase(request: Request, secret = process.env.CRON_SECRET, backend = LIVE) {
  // No secret set means nobody gets in, not everybody.
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return answer({ error: "not_allowed" }, 401);
  }
  try {
    const abandoned = await abandonOldUploads(backend.db());
    const erased = await eraseFiles(backend.db(), backend.files, null, DAILY_MS);
    // An error status is what shows up in Vercel's logs.
    return answer({ abandoned, ...erased }, erased.failed > 0 ? 500 : 200);
  } catch (error) {
    console.error("the daily erase failed:", error instanceof Error ? error.message : "unknown error");
    return answer({ error: "failed" }, 500);
  }
}
