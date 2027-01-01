import { expect, test } from "bun:test";
import { erasesWords, isNotLoaded } from "./photo-words";

const [whole, link, old] = [{ fullKept: true }, { fullKept: false }, {} as { fullKept: boolean }];

test("what erasing means is true of photos that stay on the phone", () => {
  expect(erasesWords([link], true)).toBe("This takes it off the line for good. The photo itself stays on your phone.");
  for (const photos of [[link, link], [whole, link]]) {
    for (const isBare of [true, false]) {
      expect(erasesWords(photos, isBare)).toContain("on your phone");
      expect(erasesWords(photos, isBare)).not.toContain("Nobody");
    }
  }
  expect(erasesWords([link], false)).toBe("This erases it for good. Its photos stay on your phone.");
});

test("and of everything else it says what it always did", () => {
  expect(erasesWords([], false)).toBe("This erases it for good. Nobody can open it any more.");
  for (const one of [whole, old]) {
    expect(erasesWords([one], false)).toBe("This erases it and its photos for good. Nobody can open them any more.");
    expect(erasesWords([one], true)).toBe("This erases the photo for good. Nobody can open it any more.");
    expect(erasesWords([one, one], true)).toBe("This erases the photos for good. Nobody can open them any more.");
  }
});

test("a linked photo is not loaded when its small copy is not, and a whole one when its full-size file is not", () => {
  expect([isNotLoaded(link, true, false), isNotLoaded(link, false, false)]).toEqual([true, false]);
  for (const one of [whole, old]) expect([isNotLoaded(one, true, false), isNotLoaded(one, false, true)]).toEqual([false, true]);
});
