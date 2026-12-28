// The entries API. src/app/api/v1/API.md is its contract: change them together.

import {
  ENTRY_PROBLEMS, parseEntryId, parseText, parseWhen,
  type Entry, type EntryContent, type EntryProblem, type SaveCheck,
} from "@/core/entry";
import { fromUnixMs, SERVER_SLACK_SECONDS, UTC, type Parsed } from "@/core/time";
import { namedZone } from "@/core/time/intl-zones";
import { currentUser, isFromAnotherSite } from "@/server/auth/session";
import { getDb, type Db } from "@/server/db/client";
import { changesSince, deleteEntry, findEntry, saveEntry } from "./store";

/** Every error besides the ones about an entry itself, with its status and what to tell the person. */
export const API_ERRORS = {
  bad_since: [400, "Could not read what changed."],
  signed_out: [401, "You are signed out."],
  another_site: [403, "That did not come from Kairoscope."],
  another_person: [403, "Someone else is signed in now."],
  changed_elsewhere: [409, "This was changed somewhere else."],
  deleted: [410, "This was deleted."],
  unavailable: [503, "Kairoscope is not working right now. You can try again."],
} as const;
type ErrorCode = keyof typeof API_ERRORS | EntryProblem;

const HEADERS = { "Cache-Control": "private, no-store" };
const answer = (body: object, status = 200) => Response.json(body, { status, headers: HEADERS });

function refuse(code: ErrorCode, more: { entry?: Entry } = {}): Response {
  const [status, message] =
    code in API_ERRORS
      ? API_ERRORS[code as keyof typeof API_ERRORS]
      : [code === "invalid_request" ? 400 : 422, ENTRY_PROBLEMS[code as EntryProblem]];
  return answer({ error: code, message, ...more }, status);
}

export interface Backend {
  who: (headers: Headers) => Promise<{ id: string } | null>;
  db: () => Db;
}
const LIVE: Backend = { who: currentUser, db: getDb };

/** Finds who is asking, then answers. A failure is logged with its reason and nothing from the request. */
async function answerFor(
  request: Request,
  backend: Backend,
  run: (db: Db, ownerId: string) => Promise<Response>,
): Promise<Response> {
  try {
    if (request.method !== "GET" && isFromAnotherSite(request)) return refuse("another_site");
    const user = await backend.who(request.headers);
    if (!user) return refuse("signed_out");
    // A page can stay open while someone else signs in, and the cookie is then theirs.
    const expected = request.headers.get("kairoscope-user");
    if (expected !== null && expected !== user.id) return refuse("another_person");
    return await run(backend.db(), user.id);
  } catch (error) {
    console.error(`entries ${request.method} failed:`, error instanceof Error ? error.message : "unknown error");
    return refuse("unavailable");
  }
}

/** GET /api/v1/entries?since= */
export const handleChanges = (request: Request, backend = LIVE) =>
  answerFor(request, backend, async (db, ownerId) => {
    const since = new URL(request.url).searchParams.get("since") ?? "0";
    if (!/^\d{1,15}$/.test(since)) return refuse("bad_since");
    const changes = await changesSince(db, ownerId, Number(since));
    if (!changes) return refuse("bad_since");
    // A string, so that nobody counts with it and it can become something else.
    return answer({ ...changes, next: String(changes.next) });
  });

/** PUT /api/v1/entries/{id} */
export const handleSave = (request: Request, rawId: string, backend = LIVE) =>
  answerFor(request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    const body = await readBody(request);
    if (!id || !body) return refuse("invalid_request");
    const parsed = await readContent(body, () => findEntry(db, ownerId, id));
    if (!parsed.ok) return refuse(parsed.problem);

    const outcome = await saveEntry(db, ownerId, id, parsed.value, body.version ?? null);
    if (outcome.kind === "deleted") return refuse("deleted");
    if (outcome.kind === "changed_elsewhere") return refuse("changed_elsewhere", { entry: outcome.entry });
    return answer({ entry: outcome.entry });
  });

/** DELETE /api/v1/entries/{id} */
export const handleDelete = (request: Request, rawId: string, backend = LIVE) =>
  answerFor(request, backend, async (db, ownerId) => {
    const id = parseEntryId(rawId);
    if (!id) return refuse("invalid_request");
    return answer({ deleted: await deleteEntry(db, ownerId, id) });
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
/** Far more than the longest entry takes. */
const MAX_BODY_LENGTH = 1_000_000;

/** The request's fields, or null when it is not a save this version understands. */
async function readBody(request: Request): Promise<SaveBody | null> {
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) return null;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Not logged: the parser's message quotes the text.
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  if (Object.keys(body).some((key) => !FIELDS.includes(key))) return null;
  const { version } = body as SaveBody;
  if (version !== undefined && version !== null && !(Number.isSafeInteger(version) && version > 0)) return null;
  return body;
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
