import { afterEach, expect, spyOn, test } from "bun:test";
import { given, say } from "@/core/when";
import { contextAt, zoneNow } from "./context";

const real = Intl.DateTimeFormat.prototype.resolvedOptions;
const phone = spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
afterEach(() => phone.mockRestore());

test("a clock time is in the zone the phone is in now, not the one the page was opened in", () => {
  const at = Date.UTC(2026, 5, 15, 12);
  const said = () => say(given({ start: "unknown", end: null }, false), "June 10 2026 at 3 PM", contextAt(at, zoneNow(), new Map(), "")).timing.start;
  for (const timeZone of ["America/Los_Angeles", "Asia/Tokyo"]) {
    phone.mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...real.call(this), timeZone };
    });
    expect(said()).toMatchObject({ from: { hour: 15, tz: timeZone } });
  }
});
