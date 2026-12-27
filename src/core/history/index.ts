import { daysFromCivil, type GivenDate } from "../time";
import { peoples } from "./peoples";
import type { HistoryItem } from "./types";
import { universeAndLife } from "./universe-and-life";
import { withinALifetime } from "./within-a-lifetime";

export type { HistoryItem, Importance } from "./types";

const firstDay = ({ from }: GivenDate) => daysFromCivil(from.year, from.month ?? 1, from.day ?? 1);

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
].sort((a, b) => firstDay(a.start) - firstDay(b.start));
