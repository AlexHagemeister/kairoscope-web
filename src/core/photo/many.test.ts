import { describe, expect, test } from "bun:test";
import { parseEntryId } from "../entry";
import { aloneSeed, idOf, isWorkedOut, photoSeed, printedParts } from "./identity";
import { afterMiss, againIn, givesUp, holdsBack, STEADY, type Miss } from "./sending";

describe("the ID of a photo", () => {
  test("is a UUID that the API takes, and says that it was worked out", () => {
    for (const byte of [0, 0x5a, 0xff]) {
      const id = idOf(new Uint8Array(32).fill(byte));
      expect(parseEntryId(id)).toBe(id);
      expect(isWorkedOut(id)).toBe(true);
    }
    expect(isWorkedOut("0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11")).toBe(false);
  });

  test("differs by person, by entry, by file, and once one was deleted", () => {
    const seeds = [photoSeed("ada", "e", "h", 0), photoSeed("bob", "e", "h", 0), photoSeed("ada", "f", "h", 0), photoSeed("ada", "e", "i", 0), photoSeed("ada", "e", "h", 1), aloneSeed("ada", "h", 0)];
    expect(new Set(seeds).size).toBe(seeds.length);
  });

  test("the parts a file is told by are in it, and small however large it is", () => {
    for (const bytes of [1, 98_304, 98_305, 3_000_000, 100_000_000]) {
      const parts = printedParts(bytes);
      expect(parts[0][0]).toBe(0);
      expect(parts.at(-1)![1]).toBe(bytes);
      expect(parts.reduce((sum, [start, end]) => sum + end - start, 0)).toBeLessThanOrEqual(100_000);
      for (const [i, [start, end]] of parts.entries()) expect(start).toBeLessThan(end), i > 0 && expect(start).toBeGreaterThanOrEqual(parts[i - 1][1]);
    }
  });
});

describe("going on, and stopping", () => {
  const after = (...misses: Miss[]) => misses.reduce(afterMiss, STEADY);

  test("one that is stuck does not hold up the others, and two do", () => {
    expect(holdsBack(STEADY)).toBe(false);
    expect(holdsBack(after("silence"))).toBe(false);
    expect(holdsBack(after("silence", "silence"))).toBe(true);
  });

  test("silence never stops it, however long, and three refusals do", () => {
    expect(givesUp(after(...Array(100).fill("silence")))).toBe(false);
    expect(givesUp(after("refusal", "refusal"))).toBe(false);
    expect(givesUp(after("refusal", "silence", "refusal", "refusal"))).toBe(true);
  });

  test("it looks again less and less often, up to once a minute", () => {
    expect([0, 1, 2, 3, 50].map((looks) => againIn(looks))).toEqual([15_000, 30_000, 60_000, 60_000, 60_000]);
  });
});
