import type { GivenDate } from "./given-date";
import { peoples } from "./peoples";
import type { HistoryItem } from "./types";
import { universeAndLife } from "./universe-and-life";
import { withinALifetime } from "./within-a-lifetime";

export type { HistoryItem, Importance } from "./types";

/** Years, months, and days in one number that sorts. Not a date. */
const sortKey = ({ from }: GivenDate) =>
  from.year * 10_000 + (from.month ?? 1) * 100 + (from.day ?? 1);

/**
 * The world and cosmic history on the line, oldest first. It is data in the
 * repo and is never mixed into a person's own entries.
 *
 * Every date was checked against its source on 2026-12-27.
 */
export const history: readonly HistoryItem[] = [
  ...universeAndLife,
  ...peoples,
  ...withinALifetime,
].sort((a, b) => sortKey(a.start) - sortKey(b.start));
