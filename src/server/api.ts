// What every request to the API has in common: who is asking, and how it is
// answered. src/app/api/v1/API.md is the contract.

import { ENTRY_PROBLEMS, type Entry, type EntryProblem } from "@/core/entry";
import { PHOTO_PROBLEMS, type Photo, type PhotoProblem } from "@/core/photo";
import { currentUser, isFromAnotherSite } from "@/server/auth/session";
import { getDb, type Db } from "@/server/db/client";
import { photoFiles, type PhotoFiles } from "@/server/photos/files";

const PROBLEMS = { ...ENTRY_PROBLEMS, ...PHOTO_PROBLEMS };

/** Every error besides what is wrong with an entry or a photo, with its status and what to tell the person. */
export const API_ERRORS = {
  bad_since: [400, "Could not read what changed."],
  signed_out: [401, "You are signed out."],
  another_site: [403, "That did not come from Kairoscope."],
  another_person: [403, "Someone else is signed in now."],
  no_entry: [404, "That entry is not here."],
  no_photo: [404, "That photo is not here."],
  changed_elsewhere: [409, "This was changed somewhere else."],
  photo_differs: [409, "That did not work."],
  full_expected: [409, "This photo is being added from somewhere else."],
  photo_expected: [409, "A photo is being added to this from somewhere else."],
  deleted: [410, "This was deleted."],
  unavailable: [503, "Kairoscope is not working right now. You can try again."],
} as const;
type ErrorCode = keyof typeof API_ERRORS | EntryProblem | PhotoProblem;

const HEADERS = { "Cache-Control": "private, no-store" };
export const answer = (body: object, status = 200) => Response.json(body, { status, headers: HEADERS });

export function refuse(code: ErrorCode, more: { entry?: Entry; photo?: Photo; id?: string } = {}): Response {
  const [status, message] =
    code in API_ERRORS
      ? API_ERRORS[code as keyof typeof API_ERRORS]
      : [code === "invalid_request" ? 400 : 422, PROBLEMS[code as EntryProblem | PhotoProblem]];
  return answer({ error: code, message, ...more }, status);
}

export interface Backend {
  who: (headers: Headers) => Promise<{ id: string } | null>;
  db: () => Db;
  files: () => PhotoFiles;
}
export const LIVE: Backend = { who: currentUser, db: getDb, files: photoFiles };

/** Finds who is asking, then answers. A failure is logged with its reason and nothing from the request. */
export async function answerFor(
  what: "entries" | "photos",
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
    console.error(`${what} ${request.method} failed:`, reasonOf(error));
    return refuse("unavailable");
  }
}

export const reasonOf = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

/** Far more than the longest entry takes. */
const MAX_BODY_LENGTH = 1_000_000;

/** The request's JSON object, or null when it does not hold one. */
export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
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
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export const isVersion = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/** The number after `?since=`, 0 without one, or null when it is not a number. */
export function readSince(request: Request): number | null {
  const since = new URL(request.url).searchParams.get("since") ?? "0";
  return /^\d{1,15}$/.test(since) ? Number(since) : null;
}
/** A string, so that nobody counts with it and it can become something else. */
export const writeNext = (next: number) => String(next);
