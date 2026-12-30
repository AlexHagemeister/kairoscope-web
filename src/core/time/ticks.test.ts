import { describe, expect, test } from "bun:test";
import { civilFromDays, daysFromCivil } from "./civil";
import { namedZone } from "./intl-zones";
import { caption, labelWidth } from "./labels";
import { add, compare, diffSeconds, fromUnixMs, moment, type Moment } from "./moment";
import { BIG_BANG, secondsSince, sinceWeight } from "./since";
import { finenessOf, tickReach, ticks, ticksPassed, type Tick } from "./ticks";
import { toLocal, UTC, type Zone } from "./zone";

const YEAR = 31_557_600;
const LA = namedZone("America/Los_Angeles")!;
const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:05.123Z"));
const at = (iso: string) => fromUnixMs(Date.parse(iso));
const year = (y: number) => moment(daysFromCivil(y, 1, 1), 0);
const clean = (text: string) => text.replace(/\s/g, " ");
/**
 * What this machine's Intl writes for a UTC date. Language data differs between versions ("Sun 4",
 * "4 Sun") even in one locale, so forms that join several parts are checked against it.
 */
const intl = (iso: string, options: Intl.DateTimeFormatOptions) =>
  clean(new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(Date.parse(iso)));
const rule = (center: Moment, secPerPx: number, zone: Zone = LA, width = 390) =>
  ticks({ center, secPerPx, width }, zone, "en-US").ticks;
const labels = (all: readonly Tick[]) => all.flatMap((t) => (t.label === null ? [] : [clean(t.label)]));
const say = (center: Moment, secPerPx: number, zone: Zone = LA) => clean(caption(center, secPerPx, zone, "en-US"));

describe("deep time", () => {
  test("milliseconds still tick at 285 million years and at the Big Bang", () => {
    const deep = moment(daysFromCivil(-285_000_000, 7, 1), 43_200.5);
    for (const center of [NOW, deep, moment(BIG_BANG.day, 43_200.5)]) {
      const row = rule(center, 0.001 / 40).filter((t) => t.label !== null);
      expect(row.length).toBeGreaterThan(2);
      for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeCloseTo(160, 3);
    }
    expect(labels(rule(deep, 0.001 / 40))).toEqual(["2.496s", "2.500s", "2.504s"]);
  });

  test("no tick comes before the Big Bang, at any zoom", () => {
    for (let spp = 0.000025; spp < 5e7 * YEAR; spp *= 7) {
      for (const tick of rule(BIG_BANG, spp)) expect(compare(tick.at, BIG_BANG)).toBeGreaterThanOrEqual(0);
    }
  });

  test("a 10-billion-year label at full zoom-out on a phone", () => {
    const middle = moment(Math.round(BIG_BANG.day / 2), 0);
    expect(labels(rule(middle, (13.787e9 * YEAR) / 390, LA))).toEqual(["10 billion", "5 billion", "now"]);
    // And with the present in the middle, all of time to its left.
    expect(labels(rule(NOW, (13.787e9 * YEAR) / 167, LA))).toContain("10 billion years ago");
  });

  test("the forms a year label takes, by tier", () => {
    const row = (spp: number, y: number) => labels(rule(year(y), spp * YEAR));
    expect(row(100, -20_000)).toEqual(["40,000 BC", "30,000 BC", "20,000 BC", "10,000 BC", "1 BC"]);
    expect(row(1000, -200_000)).toContain("200,000 BC");
    expect(row(4000, -4_000_000)).toEqual(["5 million", "4.5 million", "4 million", "3.5 million", "3 million"]);
    expect(row(4e6, -4_000_000_000)).toEqual(["5 billion", "4.5 billion", "4 billion", "3.5 billion", "3 billion"]);
    expect(row(700, -66_000_000)).toEqual(["66.1 million", "66 million", "65.9 million"]);
    expect(row(7, -66_000_000)).toEqual(["66.001 million", "66 million", "65.999 million"]);
    expect(row(1, -66_000_000)).toEqual(["66,000,200", "66,000,100", "66,000,000", "65,999,900", "65,999,800"]);
    // Years long ago never read as years to come, down to single ones.
    for (const spp of [0.002, 0.015, 0.02, 0.05]) {
      for (const y of [-65_999_999, -999_999_999, -1_099_999]) expect(row(spp, y).join()).not.toContain("in ");
      expect(row(spp, 2_000_000).join()).toContain("2,000,000");
    }
    expect(row(0.02, 2011)).toEqual(["2006", "2008", "2010", "2012", "2014", "2016"]);
    // Months stand in for years, and say where each begins.
    expect(row(0.003, 2012)).toEqual(["Jul", "2012", "Jul"]);
  });

  test("the tick nearest the present reads 1 BC while years count, then now, within 2 px of the dot", () => {
    expect(labels(rule(year(1000), 1000 * YEAR))).toContain("1 BC");
    for (let spp = 1200; spp < 4e7; spp *= 1.7) {
      const view = rule(NOW, spp * YEAR);
      const now = view.find((t) => t.label === "now");
      if (now) expect(Math.abs(now.x - 195)).toBeLessThan(2);
      expect(labels(view).filter((l) => l === "now").length).toBeLessThanOrEqual(1);
    }
  });

  test("labels never touch, whatever the depth and zoom", () => {
    for (const center of [NOW, year(-9_000), year(-150_000), year(-66_000_000), year(-4_567_890_123)]) {
      for (let spp = 0.0001; spp < 4e7; spp *= 1.13) {
        const row = rule(center, spp * YEAR).filter((t) => t.label !== null);
        for (let i = 1; i < row.length; i++) {
          const half = (t: Tick) => labelWidth(t.label!) / 2;
          expect(row[i].x - row[i - 1].x).toBeGreaterThan(half(row[i]) + half(row[i - 1]));
        }
      }
    }
  });

  // 390 px wide. Narrower, a few zooms in a thousand have one at the worst place, among numbers long ago.
  test("two labels can be read at every zoom and place, and one beside the light", () => {
    const places = [
      NOW, year(1000), year(1), year(-9_000), year(-150_000), year(-66_000_000), year(-4_567_890_123), year(-11_145_179_248),
      year(3_000_000), year(2_100_000_000), BIG_BANG, ...[1, 380_000, 6e7, 4e8].map((years) => add(BIG_BANG, years * YEAR)),
    ];
    for (const [i, place] of places.entries()) {
      for (let spp = 0.000025 * (1 + i / 100); spp < 8.2e7 * YEAR; spp *= 1.5) {
        for (let px = 0; px < 390; px += 78) {
          const center = add(place, px * spp);
          const since = sinceWeight(center, spp);
          // Where one way of counting fades into the other, neither shows for a moment.
          if ((since > 0 && since < 1) || diffSeconds(center, NOW) > 13.7e9 * YEAR) continue;
          const light = 195 - secondsSince(center) / spp;
          const read = rule(center, spp).filter(({ label, x, labelOpacity }) => {
            const past = label === null ? Infinity : Math.max(-x, x - 390, 0) / labelWidth(label);
            return past <= 0.1 + 1e-9 && labelOpacity > 0.5;
          });
          if (read.length < (light < 0 ? 2 : 1)) throw new Error(`${labels(read)} at ${spp} s/px, ${px} px after ${JSON.stringify(place)}`);
        }
      }
    }
  });

  test("no two labels on the screen say the same number of years", () => {
    for (const place of [year(-66_000_000), year(-4_567_890_123), year(-11_145_179_248), year(2_100_000_000), add(BIG_BANG, 4e8 * YEAR), add(BIG_BANG, 1.05e9 * YEAR)]) {
      for (let spp = 0.05 * YEAR; spp < 8e7 * YEAR; spp *= 1.03) {
        // Either side of "now", the same number is two different times.
        const said = labels(rule(place, spp).filter(({ x }) => x >= 0 && x <= 390));
        if (said.includes("now")) continue;
        if (new Set(said).size < said.length) throw new Error(`${said} at ${spp / YEAR}`);
      }
    }
  });

  test("nor do they touch on the narrowest phones, near the Big Bang", () => {
    for (const width of [320, 344]) {
      for (const years of [380_000, 4e8, 1.1e9]) {
        for (let spp = 1; spp < 1e9; spp *= 1.07) {
          const row = rule(add(BIG_BANG, years * YEAR), spp, LA, width).filter((t) => t.label !== null).sort((a, b) => a.x - b.x);
          for (let i = 1; i < row.length; i++) {
            expect(row[i].x - row[i - 1].x).toBeGreaterThan((labelWidth(row[i].label!) + labelWidth(row[i - 1].label!)) / 2);
          }
        }
      }
    }
  });

  test("a drag moves labels and never changes which there are", () => {
    for (let spp = 0.0001; spp < 1e9; spp *= 1.3) {
      const before = new Map<string, boolean>();
      for (let px = 0; px < 390; px += 13) {
        const shown = rule(add(NOW, px * spp), spp).filter(({ x }) => x > 0 && x < 390);
        const labeled = new Set(shown.flatMap(({ label, at }) => (label === null ? [] : [`${at.day} ${at.sec}`])));
        for (const { at } of shown) {
          const key = `${at.day} ${at.sec}`;
          if (before.has(key)) expect([spp, key, labeled.has(key)]).toEqual([spp, key, before.get(key)!]);
          before.set(key, labeled.has(key));
        }
      }
    }
  });

  test("the present and the past always show a tick, at every zoom", () => {
    for (const center of [NOW, year(-66_000_000), moment(BIG_BANG.day + 1e6, 0)]) {
      for (let spp = 0.000025; spp < 3.6e7 * YEAR; spp *= 1.5) {
        const drawn = rule(center, spp).filter((t) => t.drawn && t.x >= 0 && t.x <= 390);
        expect(drawn.length).toBeGreaterThan(0);
        // One phone frame. A runaway loop would show here.
        expect(drawn.length).toBeLessThan(200);
      }
    }
  });
});

describe("round years on both sides of year 0", () => {
  const years = (from: number, spp: number, width = 1200) =>
    rule(year(from), spp * YEAR, UTC, width).filter((t) => t.labelTier).map((t) => civilFromDays(t.at.day).year);

  test("BC ticks stand on round BC years, and 1 BC joins the two sides", () => {
    expect(labels(rule(year(0), 5 * YEAR, UTC, 1000))).toEqual(["2000 BC", "1000 BC", "1 BC", "1000", "2000"]);
    expect(years(0, 5, 1000)).toEqual([-1999, -999, 0, 1000, 2000]);
    expect(labels(rule(year(0), 0.1 * YEAR, UTC, 390))).toEqual(["20 BC", "10 BC", "1 BC", "10", "20"]);
    expect(labels(rule(year(0), 0.01 * YEAR, UTC, 390))).toEqual(["3 BC", "2 BC", "1 BC", "1", "2"]);
  });

  test("larger ticks stand where smaller ones do", () => {
    for (const center of [-10_000, -1999, 0, 3000]) {
      const view = rule(year(center), YEAR, UTC, 1200);
      const row = view.filter((t) => t.labelTier);
      const centuries = new Set(row.map((t) => t.at.day));
      const larger = view.filter((t) => t.rank > row[0].rank);
      expect(larger.length).toBeGreaterThan(0);
      for (const tick of larger) expect(centuries.has(tick.at.day)).toBe(true);
    }
  });
});

describe("local clocks", () => {
  const hour = (t: Tick, zone: Zone) => toLocal(t.at, zone).sec / 3600;

  test("hour ticks are real hours through a spring change: 2 am never comes", () => {
    const view = rule(at("2026-03-08T10:00Z"), 36);
    expect(labels(view)).toEqual(["12 am", "1 am", "3 am", "4 am", "5 am"]);
  });

  test("and through a fall change: 1 am comes twice, an hour apart", () => {
    const ones = rule(at("2026-11-01T09:00Z"), 36).filter((t) => t.label && clean(t.label) === "1 am");
    expect(ones.length).toBe(2);
    expect(diffSeconds(ones[1].at, ones[0].at)).toBe(3600);
  });

  test("3-hour, 12-hour, and day ticks keep to the wall clock on both changing days", () => {
    for (const change of ["2026-03-08T10:00Z", "2026-11-01T09:00Z"]) {
      for (const spp of [100, 250, 450, 900]) {
        for (const tick of rule(at(change), spp).filter((t) => t.labelTier)) {
          expect(hour(tick, LA) % 3).toBe(0);
        }
      }
    }
  });

  test("where midnight comes twice, coarse tiers label it once and hours twice", () => {
    const havana = namedZone("America/Havana")!;
    const midnights = (spp: number) =>
      labels(rule(at("2019-11-03T04:30Z"), spp, havana)).filter((l) => l === "12 am");
    expect(midnights(30)).toHaveLength(2);
    for (const spp of [112, 225, 450]) {
      const row = rule(at("2019-11-03T04:30Z"), spp, havana).filter((t) => t.label !== null);
      expect(row.length).toBeGreaterThan(1);
      for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeGreaterThan(40);
    }
  });

  test("the second midnight stays the smaller tick after the first has left the screen", () => {
    const havana = namedZone("America/Havana")!;
    const second = at("2019-11-03T05:00Z");
    const ranks = [80, 100].map((x) => {
      const center = moment(second.day, second.sec + (195 - x) * 20);
      return rule(center, 20, havana).find((t) => t.drawn && compare(t.at, second) === 0)?.rank;
    });
    expect(ranks[0]).toBeDefined();
    expect(ranks[0]).toBe(ranks[1]);
  });

  test("a day lived twice keeps its ticks both times", () => {
    // Kwajalein crossed the date line at the end of September 30, 1969.
    const row = rule(at("1969-10-01T00:00Z"), 110, namedZone("Pacific/Kwajalein")!).filter((t) => t.labelTier);
    expect(row.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeLessThan(200);
  });

  test("ticks far from now use the offset of their own date", () => {
    // Seen from winter, the prototype put July's midnights at 1 am.
    for (const tick of rule(at("2026-07-04T19:00Z"), 900).filter((t) => t.labelTier)) {
      expect(hour(tick, LA) % 24).toBe(0);
    }
  });

  test("days and weeks start at local midnight", () => {
    for (const spp of [900, 5000]) {
      const row = rule(NOW, spp).filter((t) => t.labelTier);
      expect(row.length).toBeGreaterThan(0);
      for (const tick of row) expect(hour(tick, LA)).toBe(0);
    }
  });

  test("a day whose midnight is skipped starts at its first moment", () => {
    const paulo = namedZone("America/Sao_Paulo")!;
    const view = rule(at("2018-11-04T03:00Z"), 900, paulo);
    const sunday = intl("2018-11-04", { weekday: "short", day: "numeric" });
    expect(labels(view)).toContain(sunday);
    expect(view.find((t) => t.label && clean(t.label) === sunday)?.at).toEqual(at("2018-11-04T03:00Z"));
  });

  test("a skipped day gets no second tick", () => {
    const apia = namedZone("Pacific/Apia")!;
    const row = rule(at("2011-12-30T10:00Z"), 900, apia).filter((t) => t.labelTier);
    const day = (iso: string) => intl(iso, { weekday: "short", day: "numeric" });
    expect(labels(row)).toContain(day("2011-12-29"));
    expect(labels(row)).not.toContain(day("2011-12-30"));
    expect(labels(row)).toContain(day("2011-12-31"));
    for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeCloseTo(96, 6);
  });
});

describe("the caption", () => {
  test("in the prototype's three forms", () => {
    expect(say(NOW, 1)).toBe(
      intl("2026-12-27T12:00:05Z", { weekday: "long", hour: "numeric", minute: "2-digit", second: "2-digit" }),
    );
    expect(say(NOW, 1000)).toBe(
      intl("2026-12-27T12:00Z", { weekday: "short", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }),
    );
    expect(say(NOW, 1e6)).toBe("December 27, 2026");
    expect(say(NOW, 1e7 * YEAR)).toBe("December 27, 2026");
  });

  test("names BC, and rounds to about a pixel when a pixel is years wide", () => {
    const ides = moment(daysFromCivil(-43, 3, 15), 43_200);
    expect(say(ides, 1e6, UTC)).toBe("March 15, 44 BC");
    expect(say(year(-5230), 60 * YEAR, UTC)).toBe("5230 BC");
    expect(say(year(-65_999_999), 20 * YEAR, UTC)).toBe("66 million years ago");
    expect(say(year(-66_234_567), 2e5 * YEAR, UTC)).toBe("66.2 million years ago");
    expect(say(add(BIG_BANG, 4e7 * YEAR), 3.5e7 * YEAR, UTC)).toBe("13.75 billion years ago");
    expect(say(year(-3), 1e6 * YEAR, UTC)).toBe("1 million years ago");
  });

  test("never names a year or a day a million years off, however close one looks", () => {
    for (const spp of [0.000025, 1, 1000, 1e6, YEAR]) {
      for (const now of [undefined, NOW]) {
        expect(caption(year(-11_145_179_248), spp, LA, "en-US", now)).toBe("11.145 billion years ago");
        expect(caption(year(-175_429_753), spp, LA, "en-US", now)).toBe("175.43 million years ago");
        expect(caption(year(2_000_400), spp, LA, "en-US", now)).toBe("in 2 million years");
      }
    }
    expect(say(year(-900_000), 1e6, UTC)).toBe("January 1, 900,001 BC");
  });

  test("rounds the far future the same way", () => {
    expect(say(year(2_311_595_181), 8e7 * YEAR, UTC)).toBe("in 2.31 billion years");
    expect(say(year(312_061), 1000 * YEAR, UTC)).toBe("312,000");
    expect(say(year(2027), 8e7 * YEAR, UTC)).toBe("January 1, 2027");
  });

  test("given now, names a year that is not this one", () => {
    const near = (center: Moment, secPerPx: number) => clean(caption(center, secPerPx, UTC, "en-US", NOW));
    expect(near(at("2026-03-02T09:00:00Z"), 1)).toBe(say(at("2026-03-02T09:00:00Z"), 1, UTC));
    for (const zoom of [1, 3600]) {
      expect(near(at("1226-12-21T16:02:20Z"), zoom)).toContain("1226");
      expect(near(year(-999), zoom)).toContain("1000 BC");
    }
  });
});

test("tick height follows rank, and gives way on a short screen", () => {
  expect(tickReach(0, 844)).toBe(7);
  expect(tickReach(1, 844)).toBe(72);
  expect(tickReach(1, 500)).toBeCloseTo(50.5, 9);
});

test("the widest view ends in no stray piece of a word, and a label still slides off", () => {
  const strengths = (width: number, shift = 0) => {
    const spp = (13.787e9 * YEAR) / (width / 2 - 28);
    return rule(add(NOW, shift * spp), spp, LA, width).filter((t) => t.label?.startsWith("in ")).map((t) => t.labelOpacity);
  };
  for (const width of [320, 390]) {
    const spp = (13.787e9 * YEAR) / (width / 2 - 28);
    const shown = rule(NOW, spp, LA, width).filter((t) => t.label !== null && t.labelOpacity > 0);
    expect(shown.map((t) => t.label)).toEqual(expect.arrayContaining(["10 billion years ago", "now"]));
  }
  // "in 20 billion years", its tick 47 px past the edge at 390.
  for (const width of [320, 390]) for (const opacity of strengths(width)) expect(opacity).toBe(0);
  expect(strengths(390, 30)[0]).toBeGreaterThan(0.3);
  expect(strengths(390, 60)[0]).toBe(1);
});

describe("the ticks a finger goes over", () => {
  const at = fromUnixMs(Date.parse("2026-12-20T20:00:05.400Z"));
  const across = (secPerPx: number, center = at) => {
    const ruler = ticks({ center, secPerPx, width: 390 }, UTC, "en-US");
    return { ruler, passed: ticksPassed(ruler, 100, 220) };
  };
  test.each([
    ["the opening view", 1 / 60, [5]], ["minutes", 1, [5, 4]], ["a day", 600, [3, 4]], ["a month", 6646, [3, 2]], ["a life", YEAR / 8, [0, 1]],
  ])("%s has some under every slide of 120 px, all drawn, and tells fine from coarse", (_, secPerPx, fine) => {
    const { ruler, passed } = across(secPerPx as number);
    expect(passed.length).toBeGreaterThan(1);
    expect(passed.every(({ x, drawn, opacity }) => drawn && x > 100 && x <= 220 && opacity >= 0.12)).toBe(true);
    for (const { interval } of passed) expect(fine as number[]).toContain(finenessOf(interval));
    expect(ticksPassed(ruler, 220, 100).map(({ x }) => x)).toEqual(passed.map(({ x }) => x).toReversed());
  });
  test("in steps or in one go they are the same, and a finger that rests goes over none", () => {
    const { ruler, passed } = across(600);
    const steps = Array.from({ length: 40 }, (_, i) => ticksPassed(ruler, 100 + 3 * i, 103 + 3 * i)).flat();
    expect(steps).toEqual(passed);
    expect(ticksPassed(ruler, 150, 150)).toEqual([]);
  });
  test("near the Big Bang there are some too", () => {
    const secPerPx = 1000;
    expect(across(secPerPx, add(BIG_BANG, 400 * secPerPx)).passed.length).toBeGreaterThan(0);
  });
  test("how fine they are", () => {
    expect([0.1, 60, 3600, 21_600, 86_400, 7 * 86_400, 2_629_800, YEAR, 5 * YEAR, 10 * YEAR, 1e9 * YEAR].map(finenessOf))
      .toEqual([5, 5, 4, 4, 3, 3, 2, 1, 1, 0, 0]);
  });
});
