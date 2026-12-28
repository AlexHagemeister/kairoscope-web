import { expect, test } from "bun:test";
import { BIG_BANG, diffSeconds, unclippedExtent, UTC, type GivenDate } from "@/core/time";
import { BIG_BANG_ID, describeHistory, HISTORY_ITEMS } from "./describe";

test("the Big Bang stands exactly where the line starts, and its words keep to its loose date", () => {
  const { timing } = HISTORY_ITEMS.find(({ id }) => id === BIG_BANG_ID)!;
  const { from, to } = unclippedExtent(timing.start as GivenDate, { viewer: UTC, named: () => undefined });
  expect(diffSeconds(from, BIG_BANG)).toBe(0);
  expect(diffSeconds(to, from)).toBeLessThan(0.01);
  expect(describeHistory(BIG_BANG_ID)?.when).toBe("13.8 billion years ago");
});
