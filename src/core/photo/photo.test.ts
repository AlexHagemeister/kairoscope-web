import { expect, test } from "bun:test";
import { MAX_LIBRARY_ID_LENGTH, MAX_PHOTO_BYTES, MAX_SMALL_BYTES, parseNewPhoto, smallSize } from "./index";

const good = {
  entryId: "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11", place: 1, type: "image/heic", bytes: 5_000_000,
  width: 4032, height: 3024, smallBytes: 80_000,
};

const read = { ...good, fullKept: true };

test("a photo with no date has none, and one from tomorrow is let in", () => {
  expect(parseNewPhoto(good)).toEqual({ ok: true, value: read as never });
  expect(parseNewPhoto({ ...good, taken: null })).toEqual({ ok: true, value: read as never });
  const taken = { v: 1, from: { year: 2099 }, about: false };
  expect(parseNewPhoto({ ...good, taken })).toMatchObject({ ok: true, value: { taken } });
});

test("a photo can stay in the person's library, with or without what it is called there", () => {
  const linked = { ...good, fullKept: false };
  expect(parseNewPhoto(linked)).toEqual({ ok: true, value: linked as never });
  expect(parseNewPhoto({ ...linked, libraryId: null })).toEqual({ ok: true, value: linked as never });
  const named = { ...linked, libraryId: "B84E8479:001:AbC/dEf+=" };
  expect(parseNewPhoto(named)).toEqual({ ok: true, value: named as never });
  expect(parseNewPhoto({ ...linked, libraryId: "x".repeat(MAX_LIBRARY_ID_LENGTH) })).toMatchObject({ ok: true });
});

test.each<[string, object, string]>([
  ["an SVG", { type: "image/svg+xml" }, "photo_type_unknown"],
  ["a video", { type: "video/mp4" }, "photo_type_unknown"],
  ["something huge", { bytes: MAX_PHOTO_BYTES + 1 }, "photo_too_large"],
  ["an empty file", { bytes: 0 }, "invalid_request"],
  ["a small copy that is not", { smallBytes: MAX_SMALL_BYTES + 1 }, "invalid_request"],
  ["half a pixel", { width: 0.5 }, "invalid_request"],
  ["no place", { place: undefined }, "invalid_request"],
  ["a place that is nowhere", { place: NaN }, "invalid_request"],
  ["an entry that is not an ID", { entryId: "7" }, "invalid_request"],
  ["a date that is not one", { taken: { v: 1, from: { year: 2009, month: 13 }, about: false } }, "invalid_request"],
  ["a full photo that is kept in some other way", { fullKept: "no" }, "invalid_request"],
  ["nobody saying whether it is", { fullKept: null }, "invalid_request"],
  ["a link that is a number", { libraryId: 7 }, "invalid_request"],
  ["a link that is a list", { libraryId: ["a"] }, "invalid_request"],
  ["an empty link", { libraryId: "" }, "invalid_request"],
  ["a link that is too long", { libraryId: "x".repeat(MAX_LIBRARY_ID_LENGTH + 1) }, "invalid_request"],
  ["a link that cannot be stored", { libraryId: "a\0b" }, "invalid_request"],
  ["a field it does not know", { caption: "Rain" }, "invalid_request"],
])("refuses %s", (_, change, problem) => {
  expect(parseNewPhoto({ ...good, ...change })).toEqual({ ok: false, problem: problem as never });
});

test("the small copy keeps the photo's shape and never grows it", () => {
  expect(smallSize({ width: 8064, height: 6048 })).toEqual({ width: 640, height: 480 });
  expect(smallSize({ width: 3024, height: 4032 })).toEqual({ width: 480, height: 640 });
  expect(smallSize({ width: 100, height: 50 })).toEqual({ width: 100, height: 50 });
  expect(smallSize({ width: 20_000, height: 10 })).toEqual({ width: 640, height: 1 });
});
