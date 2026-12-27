import { describe, expect, test } from "bun:test";
import { civilFromDays, daysFromCivil, type LocalTime } from "./civil";
import { deviceZone, namedZone } from "./intl-zones";
import { add, diffSeconds, fromUnixMs, moment, type Moment } from "./moment";
import { BIG_BANG } from "./ticks";
import { fixedZone, toLocal, toMoment, type Zone } from "./zone";

const zone = (id: string): Zone => {
  const found = namedZone(id);
  if (!found) throw new Error(`No zone ${id}`);
  return found;
};
const LA = zone("America/Los_Angeles");
const local = (y: number, mo: number, d: number, h = 0, mi = 0): LocalTime =>
  moment(daysFromCivil(y, mo, d), h * 3600 + mi * 60);
const utc = (iso: string) => fromUnixMs(Date.parse(iso));
const clock = (at: Moment, z: Zone) => {
  const l = toLocal(at, z);
  const { month, day } = civilFromDays(l.day);
  return `${month}/${day} ${Math.floor(l.sec / 3600)}:${String(Math.floor(l.sec / 60) % 60).padStart(2, "0")}`;
};

describe("local time to a moment", () => {
  test("plain times", () => {
    expect(toMoment(local(2026, 7, 1, 12), LA)).toEqual(utc("2026-07-01T19:00Z"));
    expect(toMoment(local(2026, 1, 1, 12), LA)).toEqual(utc("2026-01-01T20:00Z"));
    expect(toMoment(local(2026, 1, 1), fixedZone(14 * 3600))).toEqual(utc("2025-12-31T10:00Z"));
  });

  test("a time the clocks skip shifts forward by the gap", () => {
    expect(toMoment(local(2026, 3, 8, 2, 30), LA)).toEqual(utc("2026-03-08T10:30Z"));
    expect(clock(toMoment(local(2026, 3, 8, 2, 30), LA), LA)).toBe("3/8 3:30");
  });

  test("a time that happens twice means the first one", () => {
    expect(toMoment(local(2026, 11, 1, 1, 30), LA)).toEqual(utc("2026-11-01T08:30Z"));
    expect(toMoment(local(2026, 11, 1, 2), LA)).toEqual(utc("2026-11-01T10:00Z"));
  });

  test("midnight itself can be skipped or repeated", () => {
    expect(clock(toMoment(local(2018, 11, 4), zone("America/Sao_Paulo")), zone("America/Sao_Paulo"))).toBe("11/4 1:00");
    expect(toMoment(local(2019, 11, 3), zone("America/Havana"))).toEqual(utc("2019-11-03T04:00Z"));
  });

  test("a whole day can be skipped: Samoa had no December 30, 2011", () => {
    const apia = zone("Pacific/Apia");
    expect(toMoment(local(2011, 12, 30), apia)).toEqual(toMoment(local(2011, 12, 31), apia));
    expect(diffSeconds(toMoment(local(2012, 1, 1), apia), toMoment(local(2011, 12, 31), apia))).toBe(86400);
  });

  test("agrees with Date through every hour of a year, in a zone with DST", () => {
    const before = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      for (let h = 0; h < 366 * 24; h++) {
        const l = add(local(2026, 1, 1, 0, 30), h * 3600);
        const { year, month, day } = civilFromDays(l.day);
        const expected = new Date(year, month - 1, day, Math.floor(l.sec / 3600), 30).getTime();
        expect(toMoment(l, LA)).toEqual(fromUnixMs(expected));
        expect(toMoment(l, deviceZone)).toEqual(fromUnixMs(expected));
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

describe("the zones JavaScript carries", () => {
  test("keep the odd seconds of the time before standard time", () => {
    expect(LA.offsetAt(utc("1850-01-01T00:00Z"))).toBe(-(7 * 3600 + 52 * 60 + 58));
  });

  test("hold the edge value outside Date's range", () => {
    expect(LA.offsetAt(BIG_BANG)).toBe(LA.offsetAt(utc("1850-01-01T00:00Z")));
    const far = moment(daysFromCivil(1_000_000, 7, 1), 0);
    expect(LA.offsetAt(far)).toBe(LA.offsetAt(moment(100_000_000, 0)));
  });

  test("give the same offset within a second as at its start", () => {
    expect(LA.offsetAt(utc("2026-03-08T09:59:59.999Z"))).toBe(-8 * 3600);
    expect(LA.offsetAt(utc("2026-03-08T10:00:00.000Z"))).toBe(-7 * 3600);
    expect(LA.offsetAt(utc("1969-12-31T23:59:59.500Z"))).toBe(-8 * 3600);
  });

  test("the device's zone and the named one agree, seconds and all", () => {
    const before = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      for (const iso of ["1850-01-01T00:00Z", "1950-06-01T00:00Z", "2026-01-01T00:00Z", "2026-07-01T00:00Z"]) {
        expect(deviceZone.offsetAt(utc(iso))).toBe(LA.offsetAt(utc(iso)));
      }
      expect(deviceZone.offsetAt(BIG_BANG)).toBe(LA.offsetAt(BIG_BANG));
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  test("a name nobody knows gives nothing", () => {
    expect(namedZone("Mars/Olympus_Mons")).toBeUndefined();
  });
});
