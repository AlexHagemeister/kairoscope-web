import { describe, expect, test } from "bun:test";
import { civilFromDays, daysFromCivil } from "./civil";
import { namedZone } from "./intl-zones";
import { caption, labelWidth } from "./labels";
import { add, compare, diffSeconds, fromUnixMs, moment, type Moment } from "./moment";
import { BIG_BANG, secondsSince, sinceWeight } from "./since";
import type { RulerLabel } from "./label-row";
import { LABEL_PX, READABLE } from "./label-size";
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
/** The row of labels, those that anyone can see. */
const named = (center: Moment, secPerPx: number, zone: Zone = LA, width = 390) =>
  ticks({ center, secPerPx, width }, zone, "en-US").labels.filter(({ opacity }) => opacity > 0.03);
const words = (row: readonly RulerLabel[]) => row.map(({ text }) => clean(text));
const wide = ({ text, size }: RulerLabel) => labelWidth(text) * size;
/** What can be read, each at least three fifths whole. */
const read = (row: readonly RulerLabel[], width = 390) =>
  row.filter((l) => l.size >= READABLE && l.opacity > 0.3 && Math.max(-l.x, l.x - width) <= wide(l) / 10 + 1e-6);
const say = (center: Moment, secPerPx: number, zone: Zone = LA) => clean(caption(center, secPerPx, zone, "en-US"));

describe("deep time", () => {
  test("milliseconds still tick at 285 million years and at the Big Bang", () => {
    const deep = moment(daysFromCivil(-285_000_000, 7, 1), 43_200.5);
    for (const center of [NOW, deep, moment(BIG_BANG.day, 43_200.5)]) {
      const row = named(center, 0.001 / 60);
      expect(row.length).toBeGreaterThan(2);
      for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeCloseTo(120, 3);
    }
    expect(words(named(deep, 0.001 / 60))).toEqual(["2.498s", "2.5s", "2.502s"]);
  });

  test("no tick comes before the Big Bang, at any zoom", () => {
    for (let spp = 0.000025; spp < 5e7 * YEAR; spp *= 7) {
      for (const tick of rule(BIG_BANG, spp)) expect(compare(tick.at, BIG_BANG)).toBeGreaterThanOrEqual(0);
    }
  });

  test("a 10-billion-year label at full zoom-out on a phone", () => {
    const middle = moment(Math.round(BIG_BANG.day / 2), 0);
    expect(words(read(named(middle, (13.787e9 * YEAR) / 390)))).toEqual(["10 billion years ago", "5 billion", "now"]);
    // And with the present in the middle, all of time to its left.
    expect(words(named(NOW, (13.787e9 * YEAR) / 167))).toContain("10 billion years ago");
  });

  test("the forms a year label takes, by tier", () => {
    const row = (spp: number, y: number) => words(named(year(y), spp * YEAR));
    expect(row(60, -20_000)).toEqual(expect.arrayContaining(["30,000 BC", "20,000 BC", "10,000 BC"]));
    expect(row(1000, -200_000)).toContain("200,000 BC");
    expect(row(4000, -4_000_000)).toEqual(expect.arrayContaining(["4.5 million", "4 million", "3.5 million"]));
    expect(row(4e6, -4_000_000_000)).toEqual(expect.arrayContaining(["4.5 billion", "4 billion", "3.5 billion"]));
    expect(row(7, -66_000_000)).toEqual(expect.arrayContaining(["66.001 million", "66 million", "65.999 million"]));
    expect(row(0.7, -66_000_000)).toEqual(expect.arrayContaining(["66,000,100", "66 million", "65,999,900"]));
    // In the billions, a fourth decimal, and then the last six digits.
    expect(row(700, -4_500_000_000)).toContain("4.5001 billion");
    expect(row(70, -4_500_000_000)).toContain("…010,000");
    // Years long ago never read as years to come, down to single ones.
    for (const spp of [0.002, 0.015, 0.02, 0.05]) {
      for (const y of [-65_999_999, -999_999_999, -1_099_999]) expect(row(spp, y).join()).not.toContain("in ");
      expect(row(spp, 2_000_000).join()).toContain("in 2 million");
    }
    expect(row(0.02, 2011)).toEqual(["2008", "2010", "2012", "2014"]);
    // A year has its number at every zoom, and its months stand between.
    expect(row(0.0016, 2012)).toEqual(["Oct", "2012", "Apr"]);
    // Closer, every second month in place of the quarters, also before 1 BC.
    expect(row(0.001, 2012)).toEqual(["Nov", "2012", "Mar"]);
    expect(row(0.001, -9000)).toEqual(["Nov", "9001 BC", "Mar"]);
    expect(row(0.0016, -9000)).toEqual(["Oct", "9001 BC", "Apr"]);
  });

  test("the tick nearest the present reads 1 BC while years count, then now, within 2 px of the dot", () => {
    expect(words(named(year(1000), 1000 * YEAR))).toContain("1 BC");
    for (let spp = 1200; spp < 4e7; spp *= 1.07) {
      const row = named(NOW, spp * YEAR);
      const starts = row.filter(({ text }) => text === "now" || text === "1 BC");
      expect(starts.length).toBeLessThanOrEqual(1);
      if (starts[0]?.text === "now") expect(Math.abs(starts[0].x - 195)).toBeLessThan(2);
      if (starts.length > 0) expect(starts[0].text === "now").toBe(spp > 4383);
      // While one goes and the other comes, there are still two to read.
      expect(read(row).length).toBeGreaterThanOrEqual(2);
    }
  });

  test("labels never touch, whatever the depth and zoom", () => {
    for (const width of [320, 390, 874]) {
      for (const center of [NOW, year(-9_000), year(-150_000), year(-66_000_000), year(-4_567_890_123), add(BIG_BANG, 380_000 * YEAR), add(BIG_BANG, 1.1e9 * YEAR)]) {
        for (let spp = 0.000025; spp < 4e7 * YEAR; spp *= 1.17) {
          const row = ticks({ center, secPerPx: spp, width }, LA, "en-US").labels;
          for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeGreaterThan((wide(row[i]) + wide(row[i - 1])) / 2 + 3);
        }
      }
    }
  });

  test("two labels can be read at every zoom, place, and width, and one beside the light", () => {
    const places = [
      NOW, year(1000), year(1), year(-9_000), year(-150_000), year(-66_000_000), year(-4_567_890_123), year(-11_145_179_248),
      year(3_000_000), year(2_100_000_000), BIG_BANG, ...[1, 380_000, 6e7, 4e8].map((years) => add(BIG_BANG, years * YEAR)),
    ];
    for (const [width, step] of [[320, 1.9], [360, 2.3], [390, 1.5], [568, 2.3], [667, 2.9], [874, 4]]) {
      let views = 0;
      const few: string[] = [];
      for (const [i, place] of places.entries()) {
        for (let spp = 0.000025 * (1 + i / 100); spp < 8.2e7 * YEAR; spp *= step) {
          for (let px = 0; px < width; px += width / 5) {
            const center = add(place, px * spp);
            const since = sinceWeight(center, spp);
            // Where one way of counting fades into the other, neither shows for a moment. And far ahead "in 10 billion years"
            // leaves only one on the narrowest screens.
            if ((since > 0 && since < 1) || diffSeconds(center, NOW) > (width < 390 ? 1e9 : 13.7e9) * YEAR) continue;
            const light = width / 2 - secondsSince(center) / spp;
            const row = named(center, spp, LA, width);
            views++;
            if (read(row, width).length < (light < 0 ? 2 : 1)) few.push(`${words(row)} at ${spp} s/px, ${px} px after ${JSON.stringify(place)}, ${width} wide`);
          }
        }
      }
      // On the narrowest, the longest numbers of years have a zoom or two with one.
      if (width >= 390) expect(few).toEqual([]);
      else expect(few.length / views).toBeLessThan(0.002);
    }
  }, 20_000);

  /** Every way a place can lie on the screen, over a stretch of zooms in small steps. */
  const fewest = (place: Moment, [from, to]: readonly [number, number], width: number) => {
    let least = Infinity;
    for (let spp = from; spp < to; spp *= 1.02) {
      for (let px = 0; px <= width; px += width / 12) least = Math.min(least, read(named(add(place, (px - width / 2) * spp), spp, LA, width), width).length);
    }
    return least;
  };
  test.each([320, 360, 390, 568, 667, 874])("nor is there a narrow place with one where a count turns over, %d px wide", (width) => {
    // "1 BC" gives way to "now".
    expect(fewest(NOW, [2400 * YEAR, 6000 * YEAR], width)).toBeGreaterThanOrEqual(2);
    // A year counted from the Big Bang ends in half a stretch of days, and its own name is long.
    for (const years of [380_000, 6e7]) expect(fewest(add(BIG_BANG, years * YEAR), [300, 40_000], width)).toBeGreaterThanOrEqual(2);
    // The middle of a month, the turn of it, and the middle of the next.
    for (const month of ["03", "04", "05", "07", "10", "12"]) expect(fewest(at(`2026-${month}-01T08:00Z`), [900, 12_000], width)).toBeGreaterThanOrEqual(2);
  }, 20_000);

  test("an upright phone has about three words, and never more than six but for a moment", () => {
    let views = 0;
    let all = 0;
    let crowded = 0;
    for (let spp = 0.0001; spp < 1e6 * YEAR; spp *= 1.05) {
      for (const px of [0, 90, 210]) {
        const count = named(add(NOW, px * spp), spp).filter(({ x, opacity }) => x > 0 && x < 390 && opacity >= 0.3).length;
        views++;
        all += count;
        if (count > 6) crowded++;
        expect(count).toBeLessThanOrEqual(7);
      }
    }
    expect(all / views).toBeLessThan(3.15);
    expect(crowded / views).toBeLessThan(0.005);
  });

  test("those that can be read stand in even steps, but while some make way for others", () => {
    for (const [from, to] of [[1 / 400, 1 / 7], [1 / 7, 9], [9, 220], [0.01 * YEAR, YEAR]]) {
      let views = 0;
      let uneven = 0;
      for (let spp = from; spp < to; spp *= 1.01) {
        // The middle of an hour, and far from the years around 1 BC.
        const row = read(named(at("2020-06-15T22:30:20Z"), spp, UTC)).filter(({ x }) => x > 0 && x < 390);
        const steps = row.slice(1).map((l, i) => l.x - row[i].x);
        views++;
        if (Math.max(...steps) > 1.1 * Math.min(...steps)) uneven++;
      }
      expect(uneven / views).toBeLessThan(0.08);
    }
  });

  test("what can be read is no speck, and nothing stays long that cannot", () => {
    let views = 0;
    let faint = 0;
    for (let spp = 0.0001; spp < 1e6 * YEAR; spp *= 1.02) {
      const row = named(NOW, spp).filter(({ x }) => x > 20 && x < 370);
      for (const { opacity, size } of row) if (opacity >= 0.3) expect(size * LABEL_PX).toBeGreaterThan(7.7);
      views++;
      if (row.some(({ size, opacity }) => size * LABEL_PX < 10 && opacity > 0.05 && opacity < 0.45)) faint++;
    }
    expect(faint / views).toBeLessThan(0.1);
  });

  test("only tiers with labels are worked out past the edges", () => {
    let asked = 0;
    const counting: Zone = { offsetAt: (moment) => (asked++, LA.offsetAt(moment)) };
    // Days 20 px apart without labels, under weeks with them. As far out as those it was 386.
    ticks({ center: NOW, secPerPx: 86_400 / 20, width: 390 }, counting, "en-US");
    expect(asked).toBeLessThan(330);
  });

  test("no two labels on the screen say the same number of years", () => {
    for (const place of [year(-66_000_000), year(-4_567_890_123), year(-11_145_179_248), year(2_100_000_000), add(BIG_BANG, 4e8 * YEAR), add(BIG_BANG, 1.05e9 * YEAR)]) {
      for (let spp = 0.05 * YEAR; spp < 8e7 * YEAR; spp *= 1.03) {
        // Either side of "now", the same number is two different times.
        const said = words(named(place, spp).filter(({ x }) => x >= 0 && x <= 390));
        if (said.includes("now")) continue;
        if (new Set(said).size < said.length) throw new Error(`${said} at ${spp / YEAR}`);
      }
    }
  });

  test("a drag moves labels and changes neither which there are nor their size", () => {
    for (let spp = 0.0001; spp < 1e9; spp *= 1.3) {
      const before = new Map<string, number>();
      for (let px = 0; px < 390; px += 13) {
        for (const { at, x, text, size } of named(add(NOW, px * spp), spp)) {
          if (x < 40 || x > 350) continue;
          const key = `${spp} ${at.day} ${at.sec} ${text}`;
          // One that is new under a finger comes from past the edge.
          if (px > 0 && !before.has(key)) expect([key, x > 350 - 13 - 1e-6]).toEqual([key, true]);
          expect(size).toBeCloseTo(before.get(key) ?? size, 9);
          before.set(key, size);
        }
      }
    }
  });

  /** The ones in the middle of ten, and the quarters of an hour, a minute, and a half day or year. */
  const makesWay = (text: string) => /5[0,.]*\D*$|^(hour )?(3|9)( [ap]m)?$|^hour (15|21)$|^(Apr|Oct)$/.test(clean(text));

  test("a label grows all the way in, but for those that make way, and is the same coming and going", () => {
    const wrong: string[] = [];
    for (const place of [NOW, year(-66_000_000), add(BIG_BANG, 380_000 * YEAR)]) {
      let last = new Map<string, RulerLabel>();
      for (let spp = 0.000025; spp < 8e7 * YEAR; spp *= 1.01) {
        const since = sinceWeight(place, spp);
        const row = ticks({ center: place, secPerPx: spp, width: 390 }, LA, "en-US").labels.filter(({ x }) => x > 60 && x < 330);
        const shown = new Map(row.map((l) => [`${l.at.day} ${l.at.sec}`, l]));
        if (since === 0 || since === 1) {
          for (const [key, l] of shown) {
            const closer = last.get(key);
            // "1 BC" gives way to "now", in the same place.
            if (!closer || l.text === "now" || l.text === "1 BC") continue;
            // Beside one that gains room itself, as at the end of a year, it can lose a hair.
            const grows = l.size <= closer.size + 0.005 && l.opacity <= closer.opacity + 0.015;
            const seen = Math.max(l.opacity, closer.opacity) > 0.03;
            const good = l.text === closer.text && (grows || makesWay(l.text)) && (!seen || Math.abs(Math.log(closer.size / l.size)) < Math.log(1.15))
              && Math.abs(closer.opacity - l.opacity) < 0.15;
            if (!good) wrong.push(`${closer.text} ${closer.size} ${closer.opacity} to ${l.text} ${l.size} ${l.opacity} at ${spp}`);
          }
          // What comes or goes does so faint and small.
          for (const [one, other] of [[shown, last], [last, shown]] as const) {
            for (const [key, l] of one) {
              if (l.x < 70 || l.x > 320 || other.has(key) || last.size === 0) continue;
              if (l.opacity >= 0.15) wrong.push(`${l.text} ${l.opacity} at ${spp}`);
            }
          }
        }
        last = since === 0 || since === 1 ? shown : new Map();
      }
    }
    expect(wrong).toEqual([]);
  }, 20_000);

  test("beside a long number a label comes little by little", () => {
    const place = add(BIG_BANG, 380_000 * YEAR);
    let last = new Map<number, number>();
    let most = 0;
    for (let spp = 75; spp > 35; spp /= 1.01) {
      const hours = new Map(named(place, spp).filter(({ text, x }) => text.startsWith("hour") && x > 40 && x < 350).map(({ at, opacity }) => [at.day * 86_400 + at.sec, opacity]));
      for (const [key, opacity] of hours) if (last.size > 0) most = Math.max(most, opacity - (last.get(key) ?? 0));
      last = hours;
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(0.11);
  });

  test("the present and the past always show a tick, at every zoom", () => {
    for (const center of [NOW, year(-66_000_000), moment(BIG_BANG.day + 1e6, 0)]) {
      for (let spp = 0.000025; spp < 3.6e7 * YEAR; spp *= 1.5) {
        const drawn = rule(center, spp).filter((t) => t.x >= 0 && t.x <= 390);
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
    expect(words(named(year(0), 5 * YEAR, UTC, 1000))).toEqual(["2000 BC", "1000 BC", "1 BC", "1000", "2000"]);
    // The tick of 1 BC is the larger one that stands there.
    expect(years(0, 5, 1000)).toEqual([-1999, -999, 1000, 2000]);
    expect(words(named(year(0), 0.1 * YEAR, UTC, 420))).toEqual(["20 BC", "10 BC", "1 BC", "10", "20"]);
    expect(words(named(year(0), 0.01 * YEAR, UTC, 420))).toEqual(["3 BC", "2 BC", "1 BC", "1", "2"]);
  });

  test("larger ticks stand where smaller ones do", () => {
    for (const center of [-10_000, -1999, 0, 3000]) {
      const view = rule(year(center), YEAR, UTC, 1200);
      const row = view.filter((t) => t.labelTier);
      const larger = view.filter((t) => t.rank > row[0].rank);
      expect(larger.length).toBeGreaterThan(0);
      for (const { at } of larger) {
        const { year } = civilFromDays(at.day);
        expect((year > 0 ? year : year - 1) % 100 === 0 || year === 0).toBe(true);
      }
    }
  });
});

describe("local clocks", () => {
  const hour = (t: Tick, zone: Zone) => toLocal(t.at, zone).sec / 3600;

  test("hour ticks are real hours through a spring change: 2 am never comes", () => {
    expect(words(named(at("2026-03-08T10:00Z"), 36))).toEqual([intl("2026-03-08", { weekday: "short", day: "numeric" }), "1 am", "3 am", "4 am"]);
  });

  test("and through a fall change: 1 am comes twice, an hour apart", () => {
    const ones = named(at("2026-11-01T09:00Z"), 36).filter(({ text }) => clean(text) === "1 am");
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
    // The first of them begins the day, and the second is only an hour.
    const row = words(named(at("2019-11-03T04:30Z"), 30, havana));
    expect(row).toContain(intl("2019-11-03", { weekday: "short", day: "numeric" }));
    expect(row.filter((text) => text === "12 am")).toHaveLength(1);
    for (const spp of [112, 225, 450]) expect(words(named(at("2019-11-03T04:30Z"), spp, havana))).not.toContain("12 am");
  });

  test("the second midnight stays the smaller tick after the first has left the screen", () => {
    const havana = namedZone("America/Havana")!;
    const second = at("2019-11-03T05:00Z");
    const ranks = [80, 100].map((x) => {
      const center = moment(second.day, second.sec + (195 - x) * 20);
      return rule(center, 20, havana).find((t) => compare(t.at, second) === 0)?.rank;
    });
    expect(ranks[0]).toBeDefined();
    expect(ranks[0]).toBe(ranks[1]);
  });

  test("a day lived twice keeps its ticks both times", () => {
    // Kwajalein crossed the date line at the end of September 30, 1969.
    const row = rule(at("1969-10-01T00:00Z"), 110, namedZone("Pacific/Kwajalein")!).filter((t) => t.interval >= 10_800);
    row.sort((a, b) => a.x - b.x);
    expect(row.length).toBeGreaterThanOrEqual(4);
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
    const row = named(at("2018-11-04T03:00Z"), 900, paulo);
    const sunday = intl("2018-11-04", { weekday: "short", day: "numeric" });
    expect(row.find(({ text }) => clean(text) === sunday)?.at).toEqual(at("2018-11-04T03:00Z"));
  });

  test("a skipped day gets no second tick", () => {
    const apia = namedZone("Pacific/Apia")!;
    const row = rule(at("2011-12-30T10:00Z"), 900, apia).filter((t) => t.interval >= 86_400).sort((a, b) => a.x - b.x);
    const day = (iso: string) => intl(iso, { weekday: "short", day: "numeric" });
    const said = words(named(at("2011-12-30T10:00Z"), 900, apia));
    expect(said).not.toContain(day("2011-12-30"));
    expect(said).toContain(day("2011-12-31"));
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
    return ticks({ center: add(NOW, shift * spp), secPerPx: spp, width }, LA, "en-US").labels.filter(({ text }) => text.startsWith("in 20")).map(({ opacity }) => opacity);
  };
  for (const width of [320, 390]) {
    const spp = (13.787e9 * YEAR) / (width / 2 - 28);
    expect(words(named(NOW, spp, LA, width))).toEqual(expect.arrayContaining(["10 billion years ago", "now"]));
  }
  // "in 20 billion years", its tick 47 px past the edge at 390.
  for (const width of [320, 390]) for (const opacity of strengths(width)) expect(opacity).toBe(0);
  expect(strengths(390, 30)[0]).toBeGreaterThan(0.05);
  expect(strengths(390, 60)[0]).toBeGreaterThan(0.5);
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
    expect(passed.every(({ x, opacity }) => x > 100 && x <= 220 && opacity >= 0.12)).toBe(true);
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
