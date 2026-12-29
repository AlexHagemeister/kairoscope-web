/**
 * The book of photos on their way: whose turn it is, which ones wait and why, and when to try again.
 * It holds no photo and sends nothing. Every change is a function from one book to the next, `at` a
 * time in ms, so what it says and what is really there cannot come apart.
 *
 * A lost connection comes back by itself, so it is tried again, more and more slowly. A server or a
 * storage that answers and says no is not asked for long: each try can send a whole photo, and what is
 * full stays full.
 */

/**
 * - queued: waits for its turn.
 * - going: on its way now.
 * - missed: did not arrive, and is tried again without being asked.
 * - stopped: the person stopped it.
 * - refused: the server or the storage kept saying no. It waits for the person, or for another photo to get through.
 * - failed: it cannot arrive as it is, and the person is told why.
 */
export type Turn = "queued" | "going" | "missed" | "stopped" | "refused" | "failed";

/** Why a photo did not arrive: no answer came, or the server or the storage said no. */
export type Miss = "silence" | "unavailable" | "not_stored";

export interface Book {
  /** In the order they were picked. */
  readonly turns: ReadonlyMap<string, Turn>;
  /** In a row, since the last photo arrived. */
  readonly misses: number;
  /** The same, but those close together count as one: half a second of trouble is not an answer. */
  readonly refusals: number;
  readonly refusedAt: number;
  /** What the last refusal was. */
  readonly no: Miss | null;
  /** How many have tried again by themselves since the last photo arrived, and when the next one does. */
  readonly looks: number;
  readonly lookAt: number | null;
  /** How long until the first of them, and how far apart two refusals are at least. */
  readonly firstMs: number;
}

const AGAIN_MS = 5_000;
const MOST_AGAIN_MS = 60_000;
/**
 * More at once make each one slower, and a phone keeps the rest waiting anyway. Two, so that one
 * that is stuck does not hold up the others.
 */
const MOST_AT_ONCE = 2;
/** One photo can be stuck by itself. When two miss in a row it is not the photo, and the others wait. */
const HOLDS_AFTER = 2;
/** And this many refusals are an answer. */
const STOPS_AFTER = 3;

export const emptyBook = (firstMs = AGAIN_MS): Book =>
  ({ turns: new Map(), misses: 0, refusals: 0, refusedAt: 0, no: null, looks: 0, lookAt: null, firstMs });

const holdsBack = ({ misses }: Book) => misses >= HOLDS_AFTER;
const keysOf = ({ turns }: Book, ...some: Turn[]) => [...turns].filter(([, turn]) => some.includes(turn)).map(([key]) => key);

function turned(book: Book, keys: readonly string[], turn: Turn | null): Book {
  const turns = new Map(book.turns);
  for (const key of keys) {
    if (turn) turns.set(key, turn);
    else turns.delete(key);
  }
  return { ...book, turns };
}

/** What is only true of photos that are there goes with them, and what missed gets a time to try again. */
function settled(book: Book, at: number): Book {
  const has = (turn: Turn) => keysOf(book, turn).length > 0;
  if (!has("missed") && !has("going")) book = { ...book, misses: 0 };
  if (!has("queued") && !has("going") && !has("missed") && !has("refused")) book = { ...book, refusals: 0, looks: 0 };
  if (!has("missed")) return { ...book, lookAt: null };
  // While all wait for the one that looks, no other does.
  if (book.lookAt !== null || (holdsBack(book) && has("going"))) return book;
  return { ...book, lookAt: at + Math.min(book.firstMs * 2 ** book.looks, MOST_AGAIN_MS) };
}

/** They are to be sent, for the first time or once more. */
export const queued = (book: Book, keys: readonly string[], at: number) => settled(turned(book, keys, "queued"), at);

/** The one to send now, if any. Ask again after every change, and at `lookAt`. */
export function nextUp(book: Book, at: number): string | null {
  const going = keysOf(book, "going").length;
  if (going >= MOST_AT_ONCE) return null;
  // A different one each time, since one can be stuck by itself.
  const missed = keysOf(book, "missed");
  if (book.lookAt !== null && at >= book.lookAt) return missed[book.looks % missed.length];
  // After one that missed, what comes of the other says whether to go on.
  return holdsBack(book) || (book.misses > 0 && going > 0) ? null : keysOf(book, "queued")[0] ?? null;
}
export function begun(book: Book, key: string, at: number): Book {
  const looks = book.turns.get(key) === "missed";
  return settled({ ...turned(book, [key], "going"), ...(looks && { looks: book.looks + 1, lookAt: null }) }, at);
}

/** One got through, so there is a connection and there is room. */
export function arrived(book: Book, key: string, at: number): Book {
  const others = keysOf(book, "refused", ...(holdsBack(book) ? (["missed"] as const) : []));
  const now = turned(turned(book, [key], null), others.filter((other) => other !== key), "queued");
  return settled({ ...now, misses: 0, refusals: 0, looks: 0 }, at);
}

export function missed(book: Book, key: string, miss: Miss, at: number): Book {
  let now: Book = { ...turned(book, [key], "missed"), misses: book.misses + 1 };
  if (miss !== "silence") {
    const isApart = book.refusals === 0 || at - book.refusedAt >= book.firstMs;
    now = { ...now, no: miss, ...(isApart && { refusals: book.refusals + 1, refusedAt: at }) };
    if (now.refusals >= STOPS_AFTER) now = turned(now, keysOf(now, "queued", "missed"), "refused");
  }
  return settled(now, at);
}

/** It cannot arrive as it is. */
export const failed = (book: Book, key: string, at: number) => settled(turned(book, [key], "failed"), at);
/** They are not to arrive any more, or need not. */
export const left = (book: Book, keys: readonly string[], at: number) => settled(turned(book, keys, null), at);

/** The person stops everything that is on its way. What they add later is not meant. */
export const stopped = (book: Book, at: number) => settled(turned(book, keysOf(book, "queued", "going", "missed"), "stopped"), at);
/** The person wants what waits to be sent now. */
export const goneOn = (book: Book, at: number) =>
  settled({ ...turned(book, keysOf(book, "stopped", "refused", "missed"), "queued"), misses: 0, refusals: 0, looks: 0 }, at);
/** The person is back at the page, or the phone says that it is online. Of what was refused one is sent, since there may be room by now. */
export function cameBack(book: Book, at: number): Book {
  const [missed, refused] = [keysOf(book, "missed"), keysOf(book, "refused")];
  const probe = keysOf(book, "queued", "going").length + missed.length === 0 && refused.length > 0 ? [refused[book.looks % refused.length]] : [];
  return settled({ ...turned(book, [...missed, ...probe], "queued"), misses: 0, looks: book.looks + probe.length }, at);
}

/**
 * - on: photos are going up, or there are none to.
 * - waiting: the network is gone or the server has trouble, and it goes on by itself.
 * - refused, stopped: these wait for the person.
 */
export type Going = "on" | "waiting" | "refused" | "stopped";
/** What there is to say, and of which photos. Those that move come first, and what waits for the person after them. */
export function goingOn(book: Book): { going: Going; keys: readonly string[] } {
  const live = keysOf(book, "queued", "going", "missed");
  const isWaiting = holdsBack(book) || keysOf(book, "missed").length === live.length;
  if (live.length > 0) return { going: isWaiting ? "waiting" : "on", keys: live };
  const refused = keysOf(book, "refused");
  if (refused.length > 0) return { going: "refused", keys: refused };
  const stopped = keysOf(book, "stopped");
  return { going: stopped.length > 0 ? "stopped" : "on", keys: stopped };
}
