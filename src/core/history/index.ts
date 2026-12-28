import { compare, unclippedExtent, UTC } from "../time";
import { firstMoments } from "./first-moments";
import { peoples } from "./peoples";
import type { HistoryItem } from "./types";
import { universeAndLife } from "./universe-and-life";
import { withinALifetime } from "./within-a-lifetime";

export type { HistoryItem, Importance } from "./types";

const begins = ({ start }: HistoryItem) => unclippedExtent(start, { viewer: UTC, named: () => undefined }).from;

/**
 * The world and cosmic history on the line, oldest first. It is data in the
 * repo and is never mixed into a person's own entries.
 *
 * Every date was checked against its source on 2026-12-27.
 */
export const history: readonly HistoryItem[] = [
  ...firstMoments,
  ...universeAndLife,
  ...peoples,
  ...withinALifetime,
].sort((a, b) => compare(begins(a), begins(b)));
