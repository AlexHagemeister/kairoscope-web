// Runs in CI, where there is no Mac: what the iPhone app runs of the web's code is bundled as the app's build does it, and
// then used as Swift uses it. A change on the web that breaks the app fails here, and not on a phone.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createContext, runInContext } from "node:vm";
import type { Calls } from "./entry";
import type {} from "./native";
import { OP } from "./recorder";

const folder = mkdtempSync(path.join(tmpdir(), "kairoscope-core-"));
let script = "";
beforeAll(() => {
  const out = path.join(folder, "core.js");
  const { success, stderr } = Bun.spawnSync([process.execPath, path.join(import.meta.dir, "build.mjs"), out]);
  if (!success) throw new Error(stderr.toString());
  script = readFileSync(out, "utf8");
});
afterAll(() => rmSync(folder, { recursive: true }));

const [WIDTH, HEIGHT] = [393, 852];
const LINE = HEIGHT / 2;

/** What Core.swift is to the bundle: a clock, a ruler for words, and ears. */
function phone() {
  const told: [what: string, about: string][] = [];
  const logged: string[] = [];
  const clicks: number[] = [];
  const copies = new Set<string>();
  let now = 1000;
  const context = createContext({
    native: {
      clock: () => now,
      measure: (text: string, font: string) => text.length * parseFloat(/([\d.]+)px/.exec(font)?.[1] ?? "12") * 0.45,
      sizeOf: (id: string) => (copies.has(id) ? [270, 360] : [0, 0]),
      tell: (what: string, about: string) => told.push([what, about]),
      click: (ring: number) => clicks.push(ring),
      log: (text: string) => logged.push(text),
    },
  });
  runInContext(script, context);
  const core = (context as { kairoscope: Calls }).kairoscope;
  const run = (ms: number) => {
    for (const end = now + ms; now < end;) core.frame((now += 1000 / 60));
  };
  const touch = (kind: number, x: number, y = LINE) => core.touch(kind, 1, x, y, now, true, false);
  core.resize(WIDTH, HEIGHT, 190, 120, []);
  return {
    core, told, logged, clicks, copies, run,
    now: () => now,
    last: (what: string) => told.findLast(([one]) => one === what)?.[1],
    tap(x: number, y = LINE) {
      touch(0, x, y);
      run(50);
      touch(2, x, y);
      run(1500);
    },
    drag(from: number, to: number, x = 200) {
      touch(0, x, from);
      for (let i = 1; i <= 15; i++) {
        run(16);
        touch(1, x, from + ((to - from) * i) / 15);
      }
      touch(2, x, to);
      run(1200);
    },
  };
}
/** Reads a drawing as Painter.swift does, and says which images it shows that were never sent. `has` counts how often each was. */
function unsent(numbers: Float64Array, length: number, has: Map<number, number>): number[] {
  const missing: number[] = [];
  const paint = (at: number) => (numbers[at] === 0 ? 5 : 2 + [0, 4, 6, 3][numbers[at]] + 1 + 5 * numbers[at + 2 + [0, 4, 6, 3][numbers[at]]]);
  for (let at = 0; at < length;) {
    const op = numbers[at++];
    if (op === OP.concat || op === OP.set) at += 6;
    else if (op === OP.fill || op === OP.stroke || op === OP.clip) {
      at += 1 + numbers[at] + (op === OP.stroke ? 2 : 0);
      if (op !== OP.clip) at += paint(at);
    } else if (op === OP.text) at += 9;
    else if (op === OP.image) {
      if (!has.has(numbers[at])) missing.push(numbers[at]);
      at += 10;
    } else if (op === OP.photo) at += 10;
    else if (op === OP.define) {
      has.set(numbers[at], (has.get(numbers[at]) ?? 0) + 1);
      at += 4 + numbers[at + 3];
    } else if (op !== OP.save && op !== OP.restore) throw new Error(`No such drawing: ${op}`);
  }
  return missing;
}
const day = (year: number, month: number, date: number, hour = 12) => ({ v: 1, from: { year, month, day: date, hour, minute: 5 }, about: false });
const at = (start: object) => ({ start, end: null });

const empty = '{"entries":[],"photos":[]}';
/** Further out, as often as that, with two fingers. */
function pinch({ core, run }: ReturnType<typeof phone>, times: number, [from, to] = [170, 20], x = WIDTH / 2) {
  for (let i = 0; i < times; i++) {
    const put = (kind: number, apart: number) => [-1, 1].forEach((side, id) => core.touch(kind, id + 1, x + side * apart, 600, 0, id === 0, false));
    put(0, from);
    for (let step = 1; step <= 15; step++) {
      run(16);
      put(1, from + ((to - from) * step) / 15);
    }
    run(150);
    put(2, to);
    run(600);
  }
}

describe("the core of the iPhone app", () => {
  test("draws the line and says what time it is", () => {
    const { core, run, last, logged } = phone();
    core.have('{"entries":[],"photos":[]}');
    run(500);
    expect(core.frame(1e6) & 1).toBe(1);
    const [numbers, length] = core.drawn(1) as [Float64Array, number, number];
    expect(length).toBeGreaterThan(300);
    expect(numbers.length).toBeGreaterThanOrEqual(length);
    expect(last("caption")).toContain(":");
    expect(logged).toEqual([]);
  });

  test("a photo taken from the dot stands on the line, and a tap on it opens it", () => {
    const { core, run, last, tap, copies, logged } = phone();
    core.have('{"entries":[],"photos":[]}');
    run(100);
    expect([core.onDot(WIDTH / 2), core.onDot(WIDTH / 2 - 60)]).toEqual([true, false]);
    tap(WIDTH / 2);
    expect([last("began"), last("when"), last("alone"), last("settled")]).toEqual(["now", "just now", "", ""]);
    core.meant();
    const { timing, taken, x } = JSON.parse(core.took(Date.now()));
    expect(x).toBeGreaterThan(0);
    expect(timing.start.from.second).toBeUndefined();
    expect(taken.from.second).toBeNumber();
    copies.add("p");
    core.land(JSON.stringify({ entry: { id: "e", name: "", timing }, photo: { id: "p", entryId: "e", place: 1, taken, ratio: 0.75 } }));
    run(3000);
    const lies = core.lies("p")!;
    expect(lies.size).toBeGreaterThan(40);
    tap(lies.x, lies.y);
    expect(JSON.parse(last("open")!)).toEqual({ pages: [{ entry: "e", photo: "p" }], at: 0 });
    expect(logged).toEqual([]);
  });

  test("what the web has is said as the web says it, and a date from a newer Kairoscope breaks nothing", () => {
    const { core, run, last, tap, logged } = phone();
    const year = (of: number, about = false) => ({ v: 1, from: { year: of }, about });
    core.have(JSON.stringify({
      entries: [
        { id: "span", name: "The bakery", timing: { start: year(2012, true), end: year(2016, true) } },
        { id: "on", name: "The cello", timing: { start: year(2019), end: "ongoing" } },
        { id: "until", name: "The sea", timing: { start: "unknown", end: year(2010) } },
        { id: "new", name: "From a newer one", timing: { start: { v: 2, somewhere: "else" }, end: null } },
      ],
      photos: [{ id: "p", entryId: "new", place: 1, ratio: 1 }],
    }));
    run(2000);
    expect([core.when("span"), core.when("on"), core.when("until"), core.when("new")]).toEqual(["around 2012 to around 2016", "since 2019", "until 2010", ""]);
    expect(logged).toEqual(["A moment has a date that cannot be read."]);
    // A span lies over the line, in a lane of its own.
    core.visit("span", "");
    run(6000);
    for (let y = LINE - 60; y > 190 && !last("open"); y -= 12) tap(WIDTH / 2, y);
    expect(JSON.parse(last("open") ?? "{}").pages).toContainEqual({ entry: "span" });
  });

  test("a moment of two photos opens with both, in their order, and one of words alone with none", () => {
    const { core, run, last, tap, drag, copies, logged } = phone();
    for (const id of ["p1", "p2"]) copies.add(id);
    core.have(JSON.stringify({
      entries: [{ id: "two", name: "By the lake", timing: at(day(2026, 3, 4)) }, { id: "said", name: "", words: "It rained all day.", timing: at(day(2021, 3, 4)) }, { id: "bare", name: "", timing: at(day(2020, 1, 1)) }],
      photos: [{ id: "p2", entryId: "two", place: 2, ratio: 1 }, { id: "p1", entryId: "two", place: 1, ratio: 1 }],
    }));
    run(300);
    for (let i = 0; i < 12 && !core.lies("p1"); i++) drag(600, 300);
    const lies = core.lies("p1") ?? core.lies("p2");
    expect(lies).not.toBeNull();
    tap(lies!.x, lies!.y);
    const opened = JSON.parse(last("open")!);
    expect(opened.pages).toEqual([{ entry: "two", photo: "p1" }, { entry: "two", photo: "p2" }]);
    // What the words begin with is written on the line, and what says nothing is not there.
    const { strings } = core;
    expect([strings.includes("It rained all day."), strings.includes("a photo")]).toEqual([true, false]);
    expect(core.when("said")).toBe("March 4, 2021 at 12:05 PM");
    // It is at the zoom where its name has room that it is read.
    core.say("said", "Rain", "");
    for (let i = 0; i < 12 && !strings.includes("Rain"); i++) drag(300, 600);
    expect(strings).toContain("Rain");
    core.remove("two");
    run(500);
    expect(core.lies("p1")).toBeNull();
    expect(logged).toEqual([]);
  });

  test("a photo that was just added lies on top of its stack until that is over", () => {
    const { core, run, copies, drag } = phone();
    const seconds = (second: number) => ({ v: 1, from: { year: 2026, month: 3, day: 4, hour: 12, minute: 5, second }, about: false });
    for (const id of ["p1", "p2", "p3"]) copies.add(id);
    core.have(JSON.stringify({
      entries: ["1", "2", "3"].map((n) => ({ id: `e${n}`, name: "", timing: at(day(2026, 3, 4)) })),
      photos: ["1", "2", "3"].map((n) => ({ id: `p${n}`, entryId: `e${n}`, place: 1, ratio: 1, taken: seconds(Number(n)) })),
    }));
    const top = () => ["p1", "p2", "p3"].filter((id) => core.lies(id));
    for (let i = 0; i < 12 && top().length !== 1; i++) drag(600, 300);
    const was = top();
    expect(was).toHaveLength(1);
    for (const id of ["p3", "p2"]) {
      core.top(id);
      run(1000);
      expect(top()).toEqual([id]);
    }
    core.top("");
    run(1000);
    expect(top()).toEqual(was);
  });

  test("the dot can be pressed by someone who does not see it", () => {
    const { core, last } = phone();
    core.have('{"entries":[],"photos":[]}');
    core.addNow();
    expect([last("began"), last("when"), last("settled")]).toEqual(["now", "just now", ""]);
  });

  test("another photo stays on its moment, whatever its own date, and each goes by itself", () => {
    const { core, run, last, tap, drag } = phone();
    const then = at(day(2019, 6, 3));
    core.have(JSON.stringify({ entries: [{ id: "e", name: "A day", timing: then }], photos: [] }));
    run(200);
    expect(core.isLately("e")).toBe(false);
    core.edit("e");
    expect(last("when")).toContain("2019");
    const chosen = JSON.parse(core.chose("2014:02:01 10:00:00", "", ""));
    expect([chosen.timing, chosen.taken.from.year]).toEqual([then, 2014]);
    const taken = JSON.parse(core.took(Date.now()));
    expect([taken.timing, taken.taken.from.year]).toEqual([then, new Date().getFullYear()]);
    core.close();
    for (const [i, id] of ["p1", "p2"].entries()) core.join(JSON.stringify({ id, entryId: "e", place: i + 1, ratio: 1 }));
    core.join(JSON.stringify({ id: "stray", entryId: "nobody", place: 1, ratio: 1 }));
    core.returnToNow();
    run(1000);
    const opened = () => {
      for (let i = 0; i < 12 && !core.lies("p1") && !core.lies("p2"); i++) drag(600, 300);
      const lies = (core.lies("p1") ?? core.lies("p2"))!;
      tap(lies.x, lies.y);
      return JSON.parse(last("open")!).pages;
    };
    expect(opened()).toEqual([{ entry: "e", photo: "p1" }, { entry: "e", photo: "p2" }]);
    core.part("p1");
    run(600);
    expect(opened()).toEqual([{ entry: "e", photo: "p2" }]);
    core.join(JSON.stringify({ id: "p3", entryId: "e", place: 3, ratio: 1 }));
    core.returnToNow();
    run(1000);
    core.visit("e", "p3");
    expect(JSON.parse(last("open")!)).toEqual({ pages: [{ entry: "e", photo: "p2" }, { entry: "e", photo: "p3" }], at: 1 });
    run(1500);
    expect(core.lies("p2") ?? core.lies("p3")).not.toBeNull();
  });

  test("small copies that left the screen go, and are asked for again when they are back", () => {
    const { core, run, copies, drag } = phone();
    for (const id of ["old", "new"]) copies.add(id);
    core.have(JSON.stringify({
      entries: [{ id: "a", name: "", timing: at(day(1990, 6, 3)) }, { id: "b", name: "", timing: at(day(2026, 6, 3)) }],
      photos: [{ id: "old", entryId: "a", place: 1, ratio: 1 }, { id: "new", entryId: "b", place: 1, ratio: 1 }],
    }));
    run(300);
    for (let i = 0; i < 20 && !(core.lies("old") && core.lies("new")); i++) drag(600, 300);
    run(500);
    expect(core.unseen()).toEqual([]);
    for (let i = 0; i < 20 && core.lies("old"); i++) drag(300, 600);
    expect(core.lies("old")).toBeNull();
    expect(core.unseen()).toContain("old");
    core.forget(["old"]);
    expect(core.unseen()).not.toContain("old");
    for (let i = 0; i < 20 && !core.lies("old"); i++) drag(600, 300);
    run(500);
    // Nothing is known of it until it is asked for, so it was.
    drag(300, 600);
    for (let i = 0; i < 20 && core.lies("old"); i++) drag(300, 600);
    expect(core.unseen()).toContain("old");
  });

  test("something in the past is from when it was pointed at, or from when its photo was taken", () => {
    const { core, last, tap, drag } = phone();
    core.have('{"entries":[],"photos":[]}');
    drag(600, 240);
    drag(600, 300);
    tap(100);
    expect(last("began")).toBe("then");
    const { timing } = JSON.parse(core.wrote());
    expect(timing.start.from.year).toBeNumber();
    const { taken } = JSON.parse(core.chose("2019:06:03 16:05:09", "", "-07:00"));
    expect(taken.from).toMatchObject({ year: 2019, second: 9, offsetMin: -420 });
    expect(last("when")).toContain("2019");
  });

  const type = (core: Calls, words: string) => {
    for (let i = 1; i <= words.length; i++) core.type(words.slice(0, i));
  };
  describe("typing when", () => {
    const beside = (text?: string) => JSON.parse(text!) as { note: string; ends: string[] | null; side: string; whole: string | null; isSaid: boolean; waits: boolean };

    test("loose words stay loose, and the disc turns to them without changing them", () => {
      const { core, run, last } = phone();
      core.addNow();
      core.openDisc(353, 310, 3);
      expect(beside(last("beside")).note).toContain("or type it");
      expect(core.startTyping()).toBe("just now");
      type(core, "summer 2009");
      run(2000);
      core.stopTyping();
      expect(last("when")).toBe("summer 2009");
      expect(JSON.parse(core.said(""))).toEqual({ title: "" });
      const { timing } = JSON.parse(core.wrote());
      expect([timing.start.from.year, timing.start.from.month, timing.start.to?.month, timing.end]).toEqual([2009, 6, 8, null]);
      // And a photo that says something else does not change it.
      expect(JSON.parse(core.chosen())).toMatchObject({ hasPlace: true, isSaid: true });
      expect(JSON.parse(core.chose("2014:02:01 10:00:00", "", "")).timing).toEqual(timing);
    });
    test("what happened is the title, unless there is one", () => {
      for (const [title, called, said] of [["", "born", undefined], ["My first day", "My first day", "born March 3rd, 1984"]] as const) {
        const { core, last } = phone();
        core.addNow();
        core.startTyping();
        type(core, "born March 3rd, 1984");
        expect(JSON.parse(core.said(title)).title).toBe(called);
        expect(last("when")!.includes("born")).toBe(said !== undefined);
        const { start } = JSON.parse(core.wrote()).timing;
        expect([start.from.year, start.said]).toEqual([1984, said]);
      }
    });
    test("a stretch has both its ends there, and the one that is being said is the field", () => {
      const { core, last } = phone();
      core.addNow();
      core.startTyping();
      type(core, "2003 to 2007");
      expect(beside(last("beside")).ends).toBeNull();
      core.stopTyping();
      expect(beside(last("beside"))).toMatchObject({ ends: ["2003", "2007"], side: "start" });
      core.turnSide("end");
      expect(core.startTyping()).toBe("2007");
      type(core, "2008");
      core.stopTyping();
      const { start, end } = JSON.parse(core.wrote()).timing;
      expect([start.from.year, end.from.year, beside(last("beside")).whole]).toEqual([2003, 2008, "2003 to 2008"]);
    });
    test("an end before its beginning is said, and is not done with until it is right", () => {
      const { core, last } = phone();
      core.addNow();
      core.startTyping();
      type(core, "2003 to 2007");
      core.stopTyping();
      core.startTyping();
      type(core, "around 2012");
      core.stopTyping();
      expect(beside(last("beside"))).toMatchObject({ note: "That ends before it starts.", waits: true });
      expect(core.said("")).toBe("");
      core.turnSide("end");
      core.startTyping();
      type(core, "2014");
      core.stopTyping();
      expect(beside(last("beside"))).toMatchObject({ waits: false });
      expect(JSON.parse(core.said(""))).toEqual({ title: "" });
    });
    test("words with no place are kept and asked about, and nothing is done with them until they have one", () => {
      const { core, run, last } = phone();
      core.addNow();
      core.openDisc(353, 310, 3);
      core.startTyping();
      type(core, "before 1995");
      core.stopTyping();
      run(3000);
      expect(beside(last("beside"))).toMatchObject({ note: "About when was it?", waits: true, isSaid: false });
      expect([core.said(""), last("when")]).toEqual(["", "before 1995"]);
    });
    test("leaving it changes nothing, and one more tap brings back what stood there", () => {
      const { core, last } = phone();
      core.have(JSON.stringify({ entries: [{ id: "e", name: "A day", timing: at(day(2019, 6, 3)) }], photos: [] }));
      core.edit("e");
      const stood = last("when");
      core.startTyping();
      core.stopTyping();
      expect([last("when"), JSON.parse(core.keep())]).toEqual([stood, at(day(2019, 6, 3))]);
      core.startTyping();
      type(core, "May");
      core.type("");
      expect(last("when")).toBe(stood);
      expect(core.typeMore()).toBe(stood!);
      core.type(stood!.replace("2019", "2018"));
      expect(JSON.parse(core.keep()).start.from.year).toBe(2018);
    });
  });

  describe("several that were chosen together", () => {
    test("each says when it is, and one without a date or from a time to come says nothing", () => {
      const { core } = phone();
      const { timing, taken } = JSON.parse(core.dated("2015:06:13 10:20:30", "", "-07:00"));
      expect([timing.start.from.minute, timing.start.from.second, taken.from.second]).toEqual([20, undefined, 30]);
      expect(JSON.parse(core.dated("", "", ""))).toEqual({ timing: null, taken: null, isAhead: false });
      expect(JSON.parse(core.dated("2150:01:01 00:00:00", "", ""))).toEqual({ timing: null, taken: null, isAhead: true });
    });
    test("a place that was tapped is for those without a date, and never counts as said", () => {
      const { core, run, last, tap, drag } = phone();
      const own = () => JSON.parse(core.chose("2014:02:01 10:00:00", "", "")).timing.start.from.year;
      const isSaid = () => JSON.parse(core.chosen()) as { hasPlace: boolean; isSaid: boolean };
      drag(600, 240);
      run(1000);
      tap(100);
      run(1000);
      expect([last("began"), isSaid()]).toMatchObject(["then", { hasPlace: true, isSaid: false }]);
      // Looked at on the disc and done with, it is still only tapped. So is another place that is tapped then.
      core.openDisc(353, 310, 3);
      run(1000);
      tap(160);
      run(1000);
      core.said("");
      core.closeDisc();
      expect(isSaid()).toMatchObject({ hasPlace: true, isSaid: false });
      // Nor do words that were taken back, whatever came between.
      for (const words of ["May", "birthday"]) {
        core.openDisc(353, 310, 3);
        core.startTyping();
        type(core, words);
        run(300);
        core.type("");
        core.stopTyping();
        run(3000);
        core.closeDisc();
        expect(isSaid()).toMatchObject({ hasPlace: true, isSaid: false });
      }
      core.startTyping();
      core.typeMore();
      core.type("");
      core.stopTyping();
      expect(isSaid()).toMatchObject({ isSaid: false });
      expect(own()).toBe(2014);
      // One that did not go up in the end leaves its date as little.
      expect(isSaid()).toMatchObject({ isSaid: false });
      core.startTyping();
      type(core, "2009");
      core.stopTyping();
      expect([isSaid().isSaid, own()]).toEqual([true, 2009]);
      core.close();
      tap(160);
      run(1000);
      expect([isSaid().isSaid, own()]).toEqual([false, 2014]);
    });
    test("done while the disc still turns, it is what it turns to", () => {
      const { core, run } = phone();
      core.ask();
      core.startTyping();
      type(core, "2010");
      core.stopTyping();
      core.openDisc(353, 310, 3);
      run(1500);
      let turned = 0;
      for (const x of [60, 90, 120, 240, 270, 300]) {
        core.turn(0, 1, x, 90, 0);
        core.turn(2, 1, x, 90, 20);
        run(100);
        core.said("photos");
        const said = JSON.parse(core.wrote()).timing;
        run(4000);
        expect(JSON.parse(core.wrote()).timing).toEqual(said);
        if (said.start.from.year !== 2010) turned++;
      }
      expect(turned).toBeGreaterThan(0);
    });
    test("one that comes late waits while what is said cannot be kept", () => {
      const { core } = phone();
      core.addNow();
      core.startTyping();
      type(core, "2003 to 2007");
      core.stopTyping();
      core.startTyping();
      type(core, "2012");
      expect(core.chose("2014:02:01 10:00:00", "", "")).toBe("");
      core.stopTyping();
      core.startTyping();
      type(core, "2004");
      expect(JSON.parse(core.chose("2014:02:01 10:00:00", "", "")).timing).toMatchObject({ start: { from: { year: 2004 } }, end: { from: { year: 2007 } } });
    });
    test("one photo that is dated in the future does not take the line there", () => {
      const { core } = phone();
      core.addNow();
      const { timing, taken } = JSON.parse(core.chose("2150:01:01 00:00:00", "", ""));
      expect([timing.start.from.year, taken]).toEqual([new Date().getFullYear(), null]);
    });
    test("the line eases out until all that came are in view, and they can go at once", () => {
      const { core, run } = phone();
      const some = (...years: number[]) => JSON.stringify({
        entries: years.map((year) => ({ id: `e${year}`, name: "", timing: at(day(year, 6, 3)) })), photos: years.map((year) => ({ id: `p${year}`, entryId: `e${year}`, place: 1, ratio: 1 })),
      });
      core.arrive(some(2021), true, true);
      run(3000);
      core.arrive(some(2009, 2015), false, true);
      run(4000);
      for (const year of [2009, 2015, 2021]) {
        const lies = core.lies(`p${year}`)!;
        expect(lies.x).toBeGreaterThan(0);
        expect(lies.x).toBeLessThan(WIDTH);
      }
      core.removeAll(["e2009", "e2021"]);
      expect(core.newest()).toEqual(["p2015"]);
    });
    test("where the library opens: at what is pointed at or said, and nowhere for just now", () => {
      const { core } = phone();
      core.addNow();
      expect(core.near()).toBeNull();
      core.startTyping();
      core.type("June 2015");
      expect(new Date(core.near()!).toISOString().slice(0, 7)).toBe("2015-06");
    });
    test("it opens at the point that was tapped, also where the date is a whole decade", () => {
      const { core, last, tap, drag } = phone();
      const year = () => new Date(core.near()!).getUTCFullYear();
      for (let i = 0; i < 12 && !/^the \d{3}0s$/.test(last("when") ?? ""); i++) {
        core.close();
        drag(600, 420);
        tap(120);
      }
      expect(last("when")).toMatch(/^the \d{3}0s$/);
      const years: Record<string, number[]> = {};
      for (let x = 60; x < 190; x += 3) {
        core.close();
        tap(x);
        if (/^the \d{3}0s$/.test(last("when")!)) (years[last("when")!] ??= []).push(year());
      }
      for (const [decade, all] of Object.entries(years)) {
        const from = Number(decade.slice(4, 8));
        expect([all.every((one) => one >= from && one <= from + 10), all]).toEqual([true, [...all].sort()]);
      }
      expect(Math.max(...Object.values(years).map((all) => new Set(all).size))).toBeGreaterThan(2);
    });
    test("those without a date are asked about, and just now is an answer", () => {
      const { core, last } = phone();
      core.ask();
      expect([last("when"), core.said("")]).toEqual(["when?", ""]);
      core.unsay();
      expect([core.said("") !== "", JSON.parse(core.chosen()).hasPlace]).toEqual([true, true]);
    });
  });

  test("the disc turns to another time and clicks on its way", () => {
    const { core, run, last, clicks } = phone();
    core.have(JSON.stringify({ entries: [{ id: "e", name: "A day", timing: at(day(2019, 6, 3)) }], photos: [] }));
    run(100);
    core.edit("e");
    core.openDisc(353, 310, 3);
    run(500);
    expect(core.turn(0, 1, 120, 90, 2000)).toBe(true);
    for (let i = 1; i <= 15; i++) {
      run(16);
      core.turn(1, 1, 120 + i * 9, 90, 2000 + i * 16);
    }
    core.turn(2, 1, 255, 90, 2260);
    run(3000);
    expect(clicks.length).toBeGreaterThan(2);
    expect(last("when")).not.toContain("2019");
    const timing = JSON.parse(core.keep());
    expect(timing.start.from.year).not.toBe(2019);
    // It moves once it is written down, and stays if it cannot be.
    expect(core.when("e")).toContain("2019");
    core.close();
    expect(core.when("e")).toContain("2019");
    core.land(JSON.stringify({ entry: { id: "e", name: "A day", timing } }));
    expect(core.when("e")).not.toContain("2019");
  });

  /** Turns the disc, and takes one of so many of its frames. */
  function turned(every: number) {
    const { core, run } = phone();
    core.have(JSON.stringify({ entries: [{ id: "e", name: "A day", timing: at(day(2019, 6, 3)) }], photos: [] }));
    run(100);
    core.edit("e");
    core.openDisc(353, 310, 3);
    const has = new Map<number, number>();
    const missing: number[] = [];
    for (let i = 0; i < 300; i++) {
      const time = 2000 + i * 16;
      if (i % 60 === 0) core.turn(0, 1, 120, 90, time);
      if (i % 60 < 20) core.turn(1, 1, 120 + (i % 60) * 9, 90, time);
      if (i % 60 === 20) core.turn(2, 1, 300, 90, time);
      run(16);
      if (i % every > 0) continue;
      const [numbers, length] = core.drawn(2) as [Float64Array, number, number];
      missing.push(...unsent(numbers, length, has));
    }
    expect(has.size).toBeGreaterThan(50);
    return { missing: missing.length, most: Math.max(...has.values()) };
  }
  test("the disc loses no word when its painters are too busy for some of its frames", () => {
    expect(turned(3).missing).toBe(0);
  });
  test("and sends each image once when they are not", () => {
    expect(turned(1)).toEqual({ missing: 0, most: 1 });
  });

  test("what was written is kept by the web's rules", () => {
    const { core } = phone();
    const reads = (title: string, more: string) => JSON.parse(core.reads(title, more));
    expect(reads(" The lake ", "Cold.\n")).toEqual({ name: "The lake", words: "Cold." });
    expect(reads("  ", " ")).toEqual({ name: "" });
    expect(reads("a".repeat(201), "")).toEqual({ name: "", words: "a".repeat(201) });
    expect(reads("a".repeat(201), "more")).toEqual({ problem: "That name is too long." });
  });

  describe("someone's life has just come", () => {
    const hoursAgo = (hours: number) => {
      const at = new Date(Date.now() - hours * 3_600_000);
      return { start: { v: 1, from: { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate(), hour: at.getHours(), minute: at.getMinutes() }, about: false }, end: null };
    };
    const life = (...ages: number[]) => JSON.stringify({
      entries: ages.map((age, i) => ({ id: `e${i}`, name: `Thing ${i}`, timing: hoursAgo(age) })),
      photos: ages.map((_, i) => ({ id: `p${i}`, entryId: `e${i}`, place: 1, ratio: 1 })).filter((_, i) => i % 2 === 0),
    });

    test("the line eases out once until the newest are in view, and now stays in the middle", () => {
      const { core, run, last } = phone();
      core.have(life(900, 90, 70, 50, 30, 40, 80));
      run(200);
      const before = last("caption");
      core.easeOut();
      run(4000);
      expect(last("caption")).not.toBe(before);
      expect(last("away")).not.toBe("yes");
      expect(core.onDot(WIDTH / 2)).toBe(true);
      expect(core.newest()).toEqual(["p4", "p2", "p6", "p0"]);
      const caption = last("caption");
      core.easeOut();
      run(2000);
      expect(last("caption")?.split(" at ")[0]).toBe(caption!.split(" at ")[0]);
    });

    test("no further than where most of them stand apart, however long ago another one was", () => {
      const { core, run, last } = phone();
      core.have(life(9, 3, 90_000, 6, 30_000));
      run(200);
      core.easeOut();
      run(4000);
      // The third of three that stand one finger from each other.
      const left = WIDTH / 2 - (core.lies("p0")?.x ?? NaN);
      expect(left).toBeGreaterThan(100);
      expect(left).toBeLessThan(WIDTH / 2);
      expect(last("away")).not.toBe("yes");
    });

    test("what hangs under the line makes way for a question there, and comes back", () => {
      const { core, run } = phone();
      core.have(life(3, 6, 9));
      run(200);
      core.easeOut();
      run(4000);
      const drawn = () => (core.drawn(1) as [Float64Array, number, number])[1];
      const before = drawn();
      core.asks(true);
      run(2000);
      expect(drawn()).toBeLessThan(before);
      core.asks(false);
      run(2000);
      expect(drawn()).toBe(before);
    });

    test("a touch stops it, and adds nothing", () => {
      const { core, run, told, last, tap } = phone();
      core.have(life(90_000, 80_000, 70_000, 60_000, 50_000));
      run(200);
      core.easeOut();
      run(150);
      tap(100);
      const caption = last("caption");
      run(3000);
      expect(told.some(([what]) => what === "began")).toBe(false);
      expect(last("caption")?.slice(0, 6)).toBe(caption!.slice(0, 6));
    });

    test("several that one tap may mean are told by their names, and the chosen one opens", () => {
      const { core, run, last, tap } = phone();
      // More spans than there are lanes for.
      core.have(JSON.stringify({ entries: Array.from({ length: 14 }, (_, i) => ({ id: `e${i}`, name: `Thing ${i}`, timing: { ...hoursAgo(50 + i), end: "ongoing" } })), photos: [] }));
      core.easeOut();
      run(4000);
      for (let y = 190; y < HEIGHT - 100 && !last("choose"); y += 10) if (Math.abs(y - LINE) > 90) tap(WIDTH - 40, y);
      const all = JSON.parse(last("choose")!) as { entry: string; name: string; when: string }[];
      expect(all.length).toBeGreaterThan(1);
      expect(all[0].name).toStartWith("Thing");
      expect(all[0].when).not.toBe("");
      core.pick(all[0].entry);
      expect(JSON.parse(last("open")!)).toEqual({ pages: [{ entry: all[0].entry }], at: 0 });
    });
  });

  describe("the world's history", () => {
    /** Taps down the column until something of it opens. */
    function openOne(one: ReturnType<typeof phone>, x = WIDTH / 2 - 30) {
      for (let y = LINE - 105; y > 190 && !one.last("read"); y -= 10) one.tap(x, y);
      return JSON.parse(one.last("read") || "null") as { id: string; name: string; when: string; words: string; source: { title: string; url: string } } | null;
    }

    test("it shows from some way out on, without an account, and says so once", () => {
      const one = phone();
      one.core.have(empty);
      one.run(500);
      expect(one.last("seen")).toBeUndefined();
      pinch(one, 12);
      expect(one.told.filter(([what]) => what === "seen")).toHaveLength(1);
      expect(one.logged).toEqual([]);
    });

    test("a tap on it opens it with its source, one beside it closes it, and nothing is added", () => {
      const one = phone();
      one.core.have(empty);
      pinch(one, 11);
      const read = openOne(one)!;
      expect(read.name).not.toBe("");
      expect(read.when).not.toBe("");
      expect(read.words).not.toBe("");
      expect(read.source.url).toStartWith("https://");
      // On the line too, since something is open.
      one.tap(WIDTH / 2 - 60);
      expect(one.last("read")).toBe("");
      expect(one.last("began")).toBeUndefined();
    });

    test("it closes when the line carries it off, when it is turned off, and when something is added without a finger", () => {
      for (const close of [
        (one: ReturnType<typeof phone>) => pinch(one, 3, [20, 170]),
        ({ core }: ReturnType<typeof phone>) => core.history(false),
        ({ core }: ReturnType<typeof phone>) => core.addNow(),
      ]) {
        const one = phone();
        one.core.have(empty);
        pinch(one, 11);
        expect(openOne(one)).not.toBeNull();
        close(one);
        expect(one.last("read")).toBe("");
      }
    });

    test("turned off it is not there and cannot be tapped, and comes back", () => {
      const one = phone();
      one.core.history(false);
      one.core.have(empty);
      pinch(one, 11);
      expect(openOne(one)).toBeNull();
      expect(one.last("seen")).toBeUndefined();
      one.core.history(true);
      one.run(1000);
      expect(one.last("seen")).toBe("");
      expect(openOne(one)).not.toBeNull();
    });

    test("near the beginning the time in view has a name, said only when it changes", () => {
      const one = phone();
      one.core.have(empty);
      pinch(one, 14);
      expect(one.last("age")).toBeUndefined();
      // Around the light, which the pinch holds.
      pinch(one, 7, [20, 100], 52);
      expect(JSON.parse(one.last("age")!)).toEqual({ name: "blinding light, everywhere", strength: 1 });
      const said = one.told.length;
      one.run(1000);
      expect(one.told.length).toBe(said);
    });

    test("it is listed with what is one's own where a tap may mean either, and each opens as what it is", () => {
      const one = phone();
      one.core.have(JSON.stringify({ entries: [{ id: "e", name: "A day", timing: at(day(2019, 6, 3)) }], photos: [] }));
      one.core.pick("e");
      expect(JSON.parse(one.last("open")!).pages).toEqual([{ entry: "e" }]);
      one.core.pick("big-bang");
      expect(JSON.parse(one.last("read")!).name).toBe("The Big Bang");
      // What is their own takes its place.
      one.core.pick("e");
      expect(one.last("read")).toBe("");
      // And both by their names.
      one.core.pickOf(["e", "big-bang"]);
      expect(JSON.parse(one.last("choose") ?? "[]").map(({ entry }: { entry: string }) => entry)).toEqual(["e", "big-bang"]);
    });
  });

  describe("the light at the beginning", () => {
    /** The first second, around which a pinch has closed. */
    function atTheLight(isReady = true) {
      const one = phone();
      one.core.have(empty);
      if (isReady) one.core.lights(true);
      pinch(one, 14);
      pinch(one, 7, [20, 100], 52);
      return one;
    }
    /** How often it is to be drawn in a second. */
    function drawn(one: ReturnType<typeof phone>) {
      let times = 0;
      for (let i = 0; i < 60; i++) {
        one.run(16);
        if (one.core.frame(one.now()) & 4) times++;
        one.core.light();
      }
      return times;
    }

    test("none of it is there at home, and it is asked for once, when it is near", () => {
      const one = phone();
      one.core.have(empty);
      one.run(1000);
      expect(one.last("light")).toBeUndefined();
      pinch(one, 14);
      expect(one.told.filter(([what]) => what === "light")).toHaveLength(1);
    });

    test("until it can be drawn the line is plain there, and not dim in a fog that nobody sees", () => {
      const one = atTheLight(false);
      expect(drawn(one)).toBe(0);
      expect(one.core.light()[0]).toBe(0);
    });

    test("fog stirs, unless the phone asks for less motion, and the widest view rests", () => {
      const one = atTheLight();
      expect(drawn(one)).toBeGreaterThan(50);
      one.core.calm(true);
      // The line comes to rest for three seconds and more, at last by less than anyone sees. How long depends on the time of day.
      one.run(6000);
      one.core.light();
      expect(drawn(one)).toBe(0);
      const wide = phone();
      wide.core.have(empty);
      wide.core.lights(true);
      pinch(wide, 14);
      wide.core.light();
      expect(wide.core.light()[0]).toBe(1);
      expect(drawn(wide)).toBe(0);
    });

    test("how far it reaches is said with the stars too, where the light itself is out of view", () => {
      const one = phone();
      one.core.have(empty);
      one.core.lights(true);
      pinch(one, 14);
      const reach = one.core.light()[4];
      expect(reach).toBeGreaterThan(HEIGHT * 0.25);
      // Into the stars, away from the light.
      pinch(one, 1, [50, 100], 76);
      for (let times = 0; times < 8 && one.core.light()[0] > 0; times++) {
        for (let step = 0; step <= 15; step++) {
          one.core.touch(step ? 1 : 0, 1, 370 - 20 * step, 600, one.now(), true, false);
          one.run(16);
        }
        one.run(100);
        one.core.touch(2, 1, 70, 600, one.now(), true, false);
        one.run(600);
      }
      const [light, stars] = [one.core.light()[0], one.core.light()[32]];
      expect([light, stars, one.core.light()[4]]).toEqual([0, 1, reach]);
    });

    test("on the way home it fades behind the line, and then it is gone", () => {
      const one = atTheLight();
      one.core.returnToNow();
      one.run(8000);
      expect(one.core.light()[0]).toBe(0);
      expect(one.core.light()[32]).toBe(0);
      expect(drawn(one)).toBe(0);
    });

    test("what it is drawn from is beside the core: clouds, how it thins out, its grain, and 12 numbers for each grain of a star", () => {
      const stars = statSync(path.join(folder, "light.bin")).size / 4 - (256 * 256 + 261 + 1024);
      expect(stars).toBeGreaterThan(12 * 230);
      expect(stars % 12).toBe(0);
    });
  });

  test("as long as the present is in the middle, the caption says now, however far out", () => {
    const { core, run, last, drag } = phone();
    core.have('{"entries":[],"photos":[]}');
    run(100);
    for (let i = 0; i < 2; i++) {
      drag(700, 250);
      run(600);
    }
    const today = last("caption");
    // A little to the side, which is less than what counts as leaving.
    for (const [kind, x] of [[0, 200], [1, 230], [1, 198.5], [2, 198.5]]) {
      core.touch(kind, 1, x, 700, performance.now(), true, false);
      run(100);
    }
    run(1000);
    expect(last("away")).not.toBe("yes");
    expect(last("caption")).toBe(today);
  });
});
