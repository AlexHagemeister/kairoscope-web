import { describe, expect, test } from "bun:test";
import { parseEntryId } from "../entry";
import { aloneIdOf, hashOf, isWorkedOut, looksLike, photoIdOf, printOf, type Sha256 } from "./identity";
import type { Photo } from "./index";

const sha256: Sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const ENTRY = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
const fileOf = (size: number) => Uint8Array.from({ length: size }, (_, i) => (i * 31 + (i >> 8)) & 255);
const from = (file: Uint8Array) => async (start: number, end: number) => file.subarray(start, end);

/**
 * The IDs a file of so many made-up bytes has to have: on an entry, on it once three were deleted, and of the entry it has
 * by itself. They come from a separate program, written from the words of API.md. If one of these fails, the rule
 * has changed, and every photo that is picked again would be on the line twice.
 */
test.each([
  [5, "f5a56f77-c5ef-8443-9aac-720239da6023", "1c2d8cda-07c4-8c9c-80bb-f7a972f90130", "133691b9-1890-81ba-8a05-08743c31b871"],
  [98304, "238224a7-803b-888d-9886-50898c13df1a", "439eda41-8ceb-8db3-b5fe-c8c7a9e8d6f2", "5d73fb0f-4205-8dba-b6cf-87d20b4e62d9"],
  [98305, "5fe81577-6e4d-82d4-beda-0be41c31b1bf", "2346cb40-b9fb-87d9-ac14-50269c8dbd1c", "2ad0b4b8-d6e0-88ac-b8f5-95de87937137"],
  [4000000, "a949bffd-e4f7-87f4-897f-48704396b8ee", "fa225ed1-5c5e-804e-8ca2-c2e47e4188c2", "dc80dcd2-d08b-8277-9997-f7b2cbfd648e"],
  [9000001, "db1e8cd5-a10c-8772-a1fc-6a0ef77fb81c", "1820aee3-62c7-8bc4-afbf-855b6e8d3220", "a74afb8b-4ad7-8205-ac95-6e4cb258b1df"],
])("a file of %d bytes has the IDs it always had", async (size, photo, fourth, alone) => {
  const file = fileOf(size);
  const hash = await hashOf(from(file), size, sha256);
  expect(await photoIdOf("ada", ENTRY, hash, 0, sha256)).toBe(photo);
  expect(await photoIdOf("ada", ENTRY, hash, 3, sha256)).toBe(fourth);
  expect(await aloneIdOf("ada", await printOf(from(file), size, sha256), 0, sha256)).toBe(alone);
  for (const id of [photo, alone]) expect([parseEntryId(id), isWorkedOut(id)]).toEqual([id, true]);
});

test("another person, entry or file has another ID", async () => {
  const ids = await Promise.all([["ada", ENTRY, "h"], ["bob", ENTRY, "h"], ["ada", ENTRY.replace("0", "1"), "h"], ["ada", ENTRY, "i"]]
    .map(([owner, entry, hash]) => photoIdOf(owner, entry, hash, 0, sha256)));
  expect(new Set(ids).size).toBe(4);
});

test("a large file is never read whole, and its print reads little of it", async () => {
  const file = fileOf(9_000_001);
  const read: number[] = [];
  const watched = async (start: number, end: number) => (read.push(end - start), file.subarray(start, end));
  await hashOf(watched, file.length, sha256);
  expect(read).toEqual([4_000_000, 4_000_000, 1_000_001]);
  read.length = 0;
  await printOf(watched, file.length, sha256);
  expect(read).toEqual([32_768, 32_768, 32_768]);
});

describe("a photo whose ID says nothing", () => {
  const taken = { v: 1, from: { year: 2009, month: 6, day: 14, hour: 15, minute: 32, second: 10 }, about: false } as const;
  const facts = { type: "image/jpeg", bytes: 2_481_913, width: 4032, height: 3024 } as const;
  const photo: Photo = { ...facts, id: "7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f", entryId: ENTRY, place: 1, version: 1, fullKept: true, changedAt: "" };

  test("is told by everything the line knows of it, and never without a time", () => {
    expect(isWorkedOut(photo.id)).toBe(false);
    expect(looksLike(photo, facts)).toBe(false);
    expect(looksLike({ ...photo, taken: { about: false, from: { ...taken.from }, v: 1 } }, { ...facts, taken })).toBe(true);
  });

  test("and one thing that differs is enough to be another", () => {
    const others = [{ bytes: 2_481_914 }, { type: "image/png" as const }, { width: 3024, height: 4032 }, { taken: undefined }];
    for (const other of others) expect(looksLike({ ...photo, taken }, { ...facts, taken, ...other })).toBe(false);
    expect(looksLike({ ...photo, taken }, { ...facts, taken: { ...taken, from: { ...taken.from, second: 11 } } })).toBe(false);
  });
});
