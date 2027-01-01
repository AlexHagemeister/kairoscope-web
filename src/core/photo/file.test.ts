import { describe, expect, test } from "bun:test";
import { fixedZone, type PartialDate } from "../time";
import { justTaken, readPhotoFile, takenAt } from "./file";

// A plain 16 by 12 square from libvips, and as HEIC from macOS's own encoder.
// Each says it was taken 2009:06:14 15:32:10, .123, +12:00.
const FILES = {
  "image/jpeg": "/9j/4QEORXhpZgAASUkqAAgAAAAHAA8BAgAFAAAAcgAAABIBAwABAAAAAQAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAABMCAwABAAAAAQAAAGmHBAABAAAAeAAAAAAAAAA4YwAA6AMAADhjAADoAwAAVGVzdAAACQAAkAcABAAAADAyMTADkAIAFAAAAPIAAAARkAIABwAAAOoAAAABkQcABAAAAAECAwCRkgIABAAAADEyMwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAABAAAAADoAQAAQAAAAwAAAAAAAAAKzEyOjAwAAAyMDA5OjA2OjE0IDE1OjMyOjEwAP/bAEMABgQFBgUEBgYFBgcHBggKEAoKCQkKFA4PDBAXFBgYFxQWFhodJR8aGyMcFhYgLCAjJicpKikZHy0wLSgwJSgpKP/bAEMBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIAAwAEAMBIgACEQEDEQH/xAAUAAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABUBAQEAAAAAAAAAAAAAAAAAAAMG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AAJg7/9k=",
  "image/png": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAABBmVYSWZJSSoACAAAAAcADwECAAUAAAByAAAAEgEDAAEAAAABAAAAGgEFAAEAAABiAAAAGwEFAAEAAABqAAAAKAEDAAEAAAACAAAAEwIDAAEAAAABAAAAaYcEAAEAAAB4AAAAAAAAADhjAADoAwAAOGMAAOgDAABUZXN0AAAJAACQBwAEAAAAMDIxMAOQAgAUAAAA8gAAABGQAgAHAAAA6gAAAAGRBwAEAAAAAQIDAJGSAgAEAAAAMTIzAACgBwAEAAAAMDEwMAGgAwABAAAA//8AAAKgBAABAAAAEAAAAAOgBAABAAAADAAAAAAAAAArMTI6MDAAADIwMDk6MDY6MTQgMTU6MzI6MTAAmw498QAAAAlwSFlzAAAD6AAAA+gBtXtSawAAABhJREFUKJFj6OhwIQkxjGroGA2lDmxhAAAgd/8B3hE1+gAAAABJRU5ErkJggg==",
  "image/webp": "UklGRlYBAABXRUJQVlA4WAoAAAAIAAAADwAACwAAVlA4ICQAAABwAQCdASoQAAwAAUAmJaACdAHJYADxj/yDH+hr/BXf/8qgAABFWElGDAEAAEV4aWYAAElJKgAIAAAABwAPAQIABQAAAHIAAAASAQMAAQAAAAEAAAAaAQUAAQAAAGIAAAAbAQUAAQAAAGoAAAAoAQMAAQAAAAIAAAATAgMAAQAAAAEAAABphwQAAQAAAHgAAAAAAAAAOGMAAOgDAAA4YwAA6AMAAFRlc3QAAAkAAJAHAAQAAAAwMjEwA5ACABQAAADyAAAAEZACAAcAAADqAAAAAZEHAAQAAAABAgMAkZICAAQAAAAxMjMAAKAHAAQAAAAwMTAwAaADAAEAAAD//wAAAqAEAAEAAAAQAAAAA6AEAAEAAAAMAAAAAAAAACsxMjowMAAAMjAwOTowNjoxNCAxNTozMjoxMAA=",
  "image/avif": "AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAARdtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAABOwABAAAAAAAAACAAAgAAAAABWwABAAAAAAAAARAAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABhdjAxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAABAAAAAMAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAaaXJlZgAAAAAAAAAOY2RzYwACAAEAAQAAAThtZGF0EgAKCDgM/tpAQ0GkMhIZQmMEwAA0AAR1hlDg86GXh4AAAAAGRXhpZgAASUkqAAgAAAAHAA8BAgAFAAAAcgAAABIBAwABAAAAAQAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAABMCAwABAAAAAQAAAGmHBAABAAAAeAAAAAAAAAA4YwAA6AMAADhjAADoAwAAVGVzdAAACQAAkAcABAAAADAyMTADkAIAFAAAAPIAAAARkAIABwAAAOoAAAABkQcABAAAAAECAwCRkgIABAAAADEyMwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAABAAAAADoAQAAQAAAAwAAAAAAAAAKzEyOjAwAAAyMDA5OjA2OjE0IDE1OjMyOjEwAA==",
  "image/heic": "AAAAJGZ0eXBoZWljAAAAAG1pZjFNaVBybWlhZk1pSEJoZWljAAACCG1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAADnBpdG0AAAAAAAEAAABhaWluZgAAAAAAAwAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAAClpbmZlAgAAAQADAABtaW1lAGFwcGxpY2F0aW9uL3JkZit4bWwAAAAAKGlyZWYAAAAAAAAADmNkc2MAAgABAAEAAAAOY2RzYwADAAEAAQAAAOZpcHJwAAAAxWlwY28AAAATY29scm5jbHgAAgACAAaAAAAADGNsbGkAywBAAAAAFGlzcGUAAAAAAAAAEAAAAAwAAAAJaXJvdAAAAAAQcGl4aQAAAAADCAgIAAAAcWh2Y0MBA3AAAACwAAAAAAAe8AD8/fj4AAALA6AAAQAXQAEMAf//A3AAAAMAsAAAAwAAAwAecCShAAEAI0IBAQNwAAADALAAAAMAAAMAHqAUIEHAkw3iHuRZVNwICBgCogABAAlEAcBhcshAUyQAAAAZaXBtYQAAAAAAAAABAAEGgQIDBYaEAAAAOmlsb2MAAAAARAAAAwABAAAAAQAABKkAAABLAAIAAAABAAACPAAAAQQAAwAAAAEAAANAAAABaQAAAAFtZGF0AAAAAAAAAsgAAAAGRXhpZgAATU0AKgAAAAgABgEPAAIAAAAFAAAAVgESAAMAAAABAAEAAAEaAAUAAAABAAAAXAEbAAUAAAABAAAAZAEoAAMAAAABAAIAAIdpAAQAAAABAAAAbAAAAABUZXN0AAAAAAB/AAAABQAAAH8AAAAFAAmQAAAHAAAABDAyMTCQAwACAAAAFAAAAN6QEQACAAAABwAAAPKRAQAHAAAABAECAwCSkQACAAAABDEyMwCgAAAHAAAABDAxMDCgAQADAAAAAf//AACgAgAEAAAAAQAAABCgAwAEAAAAAQAAAAwAAAAAMjAwOTowNjoxNCAxNTozMjoxMAArMTI6MDAAADx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IlhNUCBDb3JlIDYuMC4wIj4KICAgPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4KICAgICAgPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIKICAgICAgICAgICAgeG1sbnM6cGhvdG9zaG9wPSJodHRwOi8vbnMuYWRvYmUuY29tL3Bob3Rvc2hvcC8xLjAvIj4KICAgICAgICAgPHBob3Rvc2hvcDpEYXRlQ3JlYXRlZD4yMDA5LTA2LTE0VDE1OjMyOjEwPC9waG90b3Nob3A6RGF0ZUNyZWF0ZWQ+CiAgICAgIDwvcmRmOkRlc2NyaXB0aW9uPgogICA8L3JkZjpSREY+CjwveDp4bXBtZXRhPgoAAABHKAGvo3UapzT/yoiXNdrae1kSnyBJ8w9+ng6TB2PIoPr1/9Q49gFrCocN/+tpv/O9P+FGdRmYVZaPbPPjejTCBjLD6QD/loA=",
};
const TAKEN = {
  v: 1, about: false,
  from: { year: 2009, month: 6, day: 14, hour: 15, minute: 32, second: 10, ms: 123, offsetMin: 720 },
} as const;

const bytesOf = (type: keyof typeof FILES) => new Uint8Array(Buffer.from(FILES[type], "base64"));
const readBytes = (bytes: Uint8Array) => readPhotoFile(async (start, end) => bytes.slice(start, end));

describe("reading a photo file", () => {
  test.each(Object.keys(FILES) as (keyof typeof FILES)[])("%s says what it is, when it was taken, and how large it is", async (type) => {
    const { size, ...said } = await readBytes(bytesOf(type));
    expect(said).toEqual({ type, taken: TAKEN });
    // Of the other two it is known once the photo is opened. A phone takes neither.
    expect(size).toEqual(type === "image/webp" || type === "image/avif" ? undefined : { width: 16, height: 12 });
  });

  test("a photo held upright is as tall as it looks", async () => {
    const jpeg = bytesOf("image/jpeg");
    // Orientation 6, a quarter turn, in the entry that said 1.
    const at = Buffer.from(jpeg).indexOf(Buffer.from([0x12, 0x01, 0x03, 0x00]));
    jpeg[at + 8] = 6;
    expect((await readBytes(jpeg)).size).toEqual({ width: 12, height: 16 });
    const heic = bytesOf("image/heic");
    const turn = Buffer.from(heic).indexOf("irot") + 4;
    heic[turn] = 3;
    expect((await readBytes(heic)).size).toEqual({ width: 12, height: 16 });
    heic[turn] = 2;
    expect((await readBytes(heic)).size).toEqual({ width: 16, height: 12 });
  });

  test("reads only the parts it needs", async () => {
    const jpeg = bytesOf("image/jpeg");
    const large = new Uint8Array(50_000_000);
    large.set(jpeg);
    let most = 0;
    await readPhotoFile(async (start, end) => {
      most = Math.max(most, end - start);
      return large.slice(start, end);
    });
    expect(most).toBeLessThan(70_000);
  });

  test("a file with no EXIF has no date", async () => {
    const jpeg = bytesOf("image/jpeg");
    const mark = Buffer.from(jpeg).indexOf("Exif");
    jpeg.set([0, 0, 0, 0], mark);
    expect(await readBytes(jpeg)).toEqual({ type: "image/jpeg", size: { width: 16, height: 12 } });
    expect(await readBytes(new TextEncoder().encode("GIF89a and the rest"))).toEqual({ type: "image/gif" });
  });

  test("a file cut short or damaged anywhere is still a photo, or not one, and never an error", async () => {
    for (const type of Object.keys(FILES) as (keyof typeof FILES)[]) {
      const whole = bytesOf(type);
      for (let at = 0; at < whole.length; at++) {
        expect([type, "image/heif", null]).toContain((await readBytes(whole.slice(0, at))).type);
        const damaged = whole.slice();
        damaged[at] ^= 0xff;
        await readBytes(damaged);
      }
    }
  });

  test("anything else is not a photo, whatever it is called", async () => {
    for (const text of ["", "<svg xmlns='http://www.w3.org/2000/svg'/>", "%PDF-1.7", "just some words"]) {
      expect(await readBytes(new TextEncoder().encode(text))).toEqual({ type: null });
    }
  });

  test.each(["\0\0\0\x18ftypmp42\0\0\0\0mp42isom", "\0\0\0\x14ftypqt  \0\0\0\0qt  ", "\0\0\0\x08wide\0\0", "\x1a\x45\xdf\xa3 webm"])("%j is a video", async (head) => {
    expect(await readBytes(Uint8Array.from(head, (char) => char.charCodeAt(0)))).toEqual({ type: null, isVideo: true });
  });

  test("a failure to read the file is not hidden", async () => {
    await expect(readPhotoFile(async () => Promise.reject(new Error("gone")))).rejects.toThrow("gone");
  });
});

describe("EXIF's words for when", () => {
  test("no zone stays no zone", () => {
    expect(takenAt("2009:06:14 15:32:10")?.from).toEqual({ year: 2009, month: 6, day: 14, hour: 15, minute: 32, second: 10 });
  });

  test.each<[string, PartialDate]>([
    ["2009:06:14   :  :  ", { year: 2009, month: 6, day: 14 }],
    ["2009:06:  ", { year: 2009, month: 6 }],
    ["2009:00:00 00:00:00", { year: 2009 }],
    ["2009:06:14 15:32", { year: 2009, month: 6, day: 14, hour: 15, minute: 32 }],
  ])("%p says only as much as it says", (when, from) => {
    expect(takenAt(when, undefined, "+12:00")?.from).toEqual("hour" in from ? { ...from, offsetMin: 720 } : from);
  });

  test.each([undefined, "", "0000:00:00 00:00:00", "    :  :     :  :  ", "2009:02:30 10:00:00", "2009:06:14 25:00:00", "yesterday"])(
    "%p is no date", (when) => expect(takenAt(when)).toBeUndefined(),
  );

  test("fractions and offsets", () => {
    const at = (fraction?: string, offset?: string) => takenAt("2009:06:14 15:32:10", fraction, offset)!.from;
    expect(at("5").ms).toBe(500);
    expect(at("123456").ms).toBe(123);
    expect(at("  ")).not.toHaveProperty("ms");
    expect(at("", "-03:30").offsetMin).toBe(-210);
    expect(Object.is(at("", "-00:00").offsetMin, 0)).toBe(true);
    for (const none of ["   :  ", "+99:99", "Z"]) expect(at("", none)).not.toHaveProperty("offsetMin");
  });

  test("a camera whose clock is ahead is believed", () => {
    expect(takenAt("2099:01:01 00:00:00")?.from.year).toBe(2099);
  });
});

test("a photo straight from the camera is from when it was taken, and no other goes by its file", () => {
  const opened = Date.UTC(2027, 0, 1, 5, 39, 0);
  const zone = fixedZone(-8 * 3600);
  const camera = { name: "image.jpg", lastModified: opened + 20_000 };
  expect(justTaken([camera], opened, zone)?.from).toEqual({ year: 2026, month: 12, day: 31, hour: 21, minute: 39, offsetMin: -480 });
  // From the library, saved before the picker was opened, or several at once.
  expect(justTaken([{ ...camera, name: "IMG_0412.jpg" }], opened, zone)).toBeUndefined();
  expect(justTaken([{ ...camera, lastModified: opened - 60_000 }], opened, zone)).toBeUndefined();
  expect(justTaken([camera, camera], opened, zone)).toBeUndefined();
});
