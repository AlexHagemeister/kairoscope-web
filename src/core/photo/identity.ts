/**
 * How a photo that is picked again is known to be the same one. Its ID is made from its bytes, so the
 * same file for the same entry always asks for the same ID, on any device, and the server keeps one.
 * A device needs no list of what it has sent, and nobody has to compare files.
 *
 * Every app has to make the same IDs, or the same photo stands on the line twice. So this rule never
 * changes. src/app/api/v1/API.md describes it in words, and identity.test.ts holds IDs it has to give.
 */
import { sameTiming } from "../entry";
import type { ReadBytes } from "./file";
import type { Photo } from "./index";

type Bytes = Uint8Array<ArrayBuffer>;
/** SHA-256, which every platform has its own of. */
export type Sha256 = (bytes: Bytes) => Promise<Bytes>;

/** A file is read in pieces of this size, and never whole: some are 100 MB. */
const PIECE = 4_000_000;
/** The hash of a file: the SHA-256, in hex, of the SHA-256s of its pieces, one after another. */
export async function hashOf(read: ReadBytes, size: number, sha256: Sha256): Promise<string> {
  const pieces: Bytes[] = [];
  for (let at = 0; at < size; at += PIECE) pieces.push(await sha256(joined([await read(at, Math.min(at + PIECE, size))])));
  return hexOf(await sha256(joined(pieces)));
}

/** How much of a file its print reads, at its start, its middle and its end. */
const PRINTED = 32_768;
/**
 * A quick way to tell a file from the others: how big it is, and the SHA-256 of three parts of it, or
 * of all of a small one. Whether two are the same is for the hash of the whole file to say.
 */
export async function printOf(read: ReadBytes, size: number, sha256: Sha256): Promise<string> {
  const middle = Math.floor((size - PRINTED) / 2);
  const parts = size <= 3 * PRINTED ? [[0, size]] : [[0, PRINTED], [middle, middle + PRINTED], [size - PRINTED, size]];
  return `${size} ${hexOf(await sha256(joined(await Promise.all(parts.map(([start, end]) => read(start, end))))))}`;
}

/** The ID of a photo on an entry. `nth` counts the IDs before it that have been deleted, since a deleted one stays so. */
export const photoIdOf = (ownerId: string, entryId: string, hash: string, nth: number, sha256: Sha256) =>
  idFrom(`photo ${ownerId} ${entryId} ${hash} ${nth}`, sha256);
/** The ID of the entry of a photo that stands by itself. `nth` counts those that were deleted, or are in use for something else. */
export const aloneIdOf = (ownerId: string, print: string, nth: number, sha256: Sha256) =>
  idFrom(`alone ${ownerId} ${print} ${nth}`, sha256);

/** A UUID of version 8, the one for IDs that are worked out, from the first bytes of a SHA-256. */
async function idFrom(seed: string, sha256: Sha256): Promise<string> {
  // Nothing in it is outside ASCII.
  const bytes = (await sha256(Uint8Array.from(seed, (char) => char.charCodeAt(0)))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = hexOf(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
const hexOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
function joined(parts: readonly Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** Whether an ID was made from the photo's bytes. Those of the first photos on the line are random and say nothing. */
export const isWorkedOut = (id: string) => id[14] === "8";
/**
 * Whether a file is a photo whose ID says nothing, by what the line knows of it: the same kind, the same size to
 * the byte and to the pixel, and the same time taken. Without a time that is not enough. A photo that is there twice
 * can be deleted, and one that was wrongly taken for another may never be missed.
 */
export const looksLike = (photo: Photo, file: Pick<Photo, "type" | "bytes" | "width" | "height" | "taken">) =>
  photo.type === file.type && photo.bytes === file.bytes && photo.width === file.width && photo.height === file.height
  && photo.taken !== undefined && file.taken !== undefined && sameTiming({ start: photo.taken, end: null }, { start: file.taken, end: null });
