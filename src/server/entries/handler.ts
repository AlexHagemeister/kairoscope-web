// The entries API. src/app/api/v1/API.md is its contract: change them together.

import {
  parseEntryId, parseText, parseWhen,
  type EntryContent, type EntryProblem, type SaveCheck,
} from "@/core/entry";
import { fromUnixMs, SERVER_SLACK_SECONDS, UTC, type Parsed } from "@/core/time";
import { namedZone } from "@/core/time/intl-zones";
import { answer, answerFor, isVersion, LIVE, readBody, readSince, refuse, writeNext } from "@/server/api";
import { eraseFiles } from "@/server/photos/erase";
import { changesSince, deleteEntry, deleteIfEmpty, findEntry, saveEntry } from "./store";

/** GET /api/v1/entries?since= */
export const handleChanges = (request: Request, backend = LIVE) =>
  answerFor("entries", request, backend, async (db, ownerId) => {
    const since = readSince(request);
    const changes = since === null ? null : await changesSince(db, ownerId, since);
    return changes ? answer({ ...changes, next: writeNext(changes.next) }) : refuse("bad_since");
  });

/** PUT /api/v1/entries/{id} */
export const handleSave = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("entries", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    const body = await readSave(request);
    if (!id || !body) return refuse("invalid_request");
    const parsed = await readContent(body, () => findEntry(db, ownerId, id));
    if (!parsed.ok) return refuse(parsed.problem);

    const outcome = await saveEntry(db, ownerId, id, parsed.value, body.version ?? null);
    if (outcome.kind === "deleted" || outcome.kind === "name_missing") return refuse(outcome.kind);
    if (outcome.kind === "changed_elsewhere") return refuse("changed_elsewhere", { entry: outcome.entry });
    return answer({ entry: outcome.entry });
  });

/** DELETE /api/v1/entries/{id}?version= */
export const handleDelete = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("entries", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    const version = new URL(request.url).searchParams.get("version");
    // One that cannot be read is a mistake, and never the same as none.
    if (!id || (version !== null && !/^\d{1,15}$/.test(version))) return refuse("invalid_request");
    const outcome = await deleteEntry(db, ownerId, id, version === null ? null : Number(version));
    if ("elsewhere" in outcome) return refuse("changed_elsewhere", { entry: outcome.elsewhere });
    if ("expectsPhoto" in outcome) return refuse("photo_expected");
    await eraseFiles(db, backend.files, { ownerId, ids: outcome.photoIds });
    return answer({ deleted: outcome.deleted });
  });

/** DELETE /api/v1/entries/{id}/if-empty */
export const handleDeleteIfEmpty = (request: Request, rawId: string, backend = LIVE) =>
  answerFor("entries", request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    return id ? answer(await deleteIfEmpty(db, ownerId, id)) : refuse("invalid_request");
  });

interface SaveBody {
  name?: unknown;
  timing?: unknown;
  words?: unknown;
  version?: number | null;
}

// When a field is added here, a save that leaves it out must leave it as it was.
// Otherwise an older app erases what it does not know about.
const FIELDS = ["name", "timing", "words", "version"];

/** The request's fields, or null when it is not a save this version understands. */
async function readSave(request: Request): Promise<SaveBody | null> {
  const body = await readBody(request);
  if (!body || Object.keys(body).some((key) => !FIELDS.includes(key))) return null;
  const { version } = body;
  return version === undefined || version === null || isVersion(version) ? body : null;
}

async function readContent(
  { name, words, timing }: SaveBody,
  stored: () => Promise<EntryContent | null>,
): Promise<Parsed<EntryContent, EntryProblem>> {
  const text = parseText(name, words);
  if (!text.ok) return text;
  // The person's own zone is not known here, so it stands in as UTC with slack.
  const check: SaveCheck = {
    zones: { viewer: UTC, named: namedZone },
    now: fromUnixMs(Date.now()),
    slackSeconds: SERVER_SLACK_SECONDS,
  };
  let when = parseWhen(timing, check);
  if (!when.ok) when = parseWhen(timing, check, (await stored())?.timing);
  return when.ok ? { ok: true, value: { ...text.value, timing: when.value } } : when;
}
