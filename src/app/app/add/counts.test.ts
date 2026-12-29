import { expect, test } from "bun:test";
import { cannotWords } from "./counts";

test("whatever could not go up is told, each by why", () => {
  expect(cannotWords(["photo_unreadable"])).toBe("1 photo could not be read");
  expect(cannotWords(["video", "photo_type_unknown", "photo_too_large", "photo_unreadable", "video"])).toBe("2 videos left out, 1 photo too large, 2 photos could not be read");
});
