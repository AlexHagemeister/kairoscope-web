/**
 * How a photo that is picked again is known to be the same one. Its ID is made from its bytes, so the
 * same file for the same entry always asks for the same ID, on any device, and the server keeps one.
 * A device needs no list of what it has sent, and nobody has to compare files.
 */

/** A file is read in pieces of this size, and never whole: some are 100 MB. */
export const HASHED_PIECE = 4_000_000;

/** How much of a file is read to tell it from the others, at its start, its middle and its end. */
const PRINTED = 32_768;
/** The parts of a file that are its print, together with how big it is. A quick guess: whether two are the same is for the hash of the whole file to say. */
export function printedParts(bytes: number): [start: number, end: number][] {
  if (bytes <= 3 * PRINTED) return [[0, bytes]];
  const middle = Math.floor((bytes - PRINTED) / 2);
  return [[0, PRINTED], [middle, middle + PRINTED], [bytes - PRINTED, bytes]];
}

/** What the ID of a photo is a SHA-256 of. `nth` goes up when an ID has been deleted, since a deleted one stays so. */
export const photoSeed = (ownerId: string, entryId: string, hash: string, nth: number) => `photo ${ownerId} ${entryId} ${hash} ${nth}`;
/** The same for the entry of a photo that stands by itself. */
export const aloneSeed = (ownerId: string, print: string, nth: number) => `alone ${ownerId} ${print} ${nth}`;

/** A UUID of version 8, the one for IDs that are worked out, from the first bytes of a digest. */
export function idOf(digest: Uint8Array): string {
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = hexOf(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
export const hexOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
/** Whether an ID was made from a file. The first photos on the line have IDs that were drawn at random. */
export const isWorkedOut = (id: string) => id[14] === "8";
