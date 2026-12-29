import type { Entry } from "@/core/entry";
import { fromUnixMs } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import type { WhenContext } from "@/core/when";

export const { locale } = new Intl.DateTimeFormat().resolvedOptions();
const dayFirst = (() => {
  const parts = new Intl.DateTimeFormat(locale).formatToParts(0).map(({ type }) => type);
  return parts.indexOf("day") < parts.indexOf("month");
})();
/** Not every browser says, and then it is Sunday. 7 is Sunday too. */
const weekStart = (() => {
  const known = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
  return ((known.getWeekInfo?.() ?? known.weekInfo)?.firstDay ?? 0) % 7;
})();

/** The phone's time zone. Asked for each time, since a page can stay open through a flight. */
export const zoneNow = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** What saying when goes by. `id` is the entry it is for, which is not a time to name itself by. */
export const contextAt = (now: number, tz: string, entries: ReadonlyMap<string, Entry>, id: string): WhenContext => ({
  now: fromUnixMs(now), zones: intlZones, tz, locale, dayFirst, weekStart, known: [...entries.values()].filter((one) => one.id !== id && one.name),
});
