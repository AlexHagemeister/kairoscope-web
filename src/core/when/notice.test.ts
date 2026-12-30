import { describe, expect, test } from "bun:test";
import { formatTiming, fromUnixMs } from "../time";
import { intlZones, namedZone } from "../time/intl-zones";
import { given, holds, justNow, notice, say, takeName, told, type WhenContext } from "./index";

// Sunday, December 27, 2026, 12:00:05 in Los Angeles.
const now = fromUnixMs(Date.parse("2026-12-27T20:00:05.400Z"));
const context: WhenContext = { now, zones: { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named }, tz: "America/Los_Angeles", locale: "en-US" };
const begin = () => given({ start: justNow(context), end: null }, false);
const shows = (timing: Parameters<typeof formatTiming>[0]) => formatTiming(timing, "en-US");
/** What is offered, and the title once it is taken. */
const offers = (title: string, more?: Partial<WhenContext>) => {
  const found = notice(begin(), title, { ...context, ...more });
  if (!found) return null;
  const after = told(found.giving, found.title);
  // What is offered is what they get.
  expect(after.giving.timing).toEqual(found.timing);
  return `${after.title} | ${shows(found.timing)}`;
};

const SPLIT: [string, string][] = [
  ["born March 3rd, 1984", "born | March 3, 1984"],
  ["Born March 3rd, 1984.", "Born | March 3, 1984"],
  ["Lisbon in summer 2009", "Lisbon | summer 2009"],
  ["Lisbon summer 2009", "Lisbon | summer 2009"],
  ["Lisbon June 2009", "Lisbon | June 2009"],
  ["graduated May 2012", "graduated | May 2012"],
  ["Graduated May 2012", "Graduated | May 2012"],
  ["Moved March 2015", "Moved | March 2015"],
  ["Born May 1984", "Born | May 1984"],
  ["she graduated May 2012", "she graduated | May 2012"],
  ["moved to Oakland in the rain, March 2015", "moved to Oakland in the rain | March 2015"],
  ["Lisbon (summer 2009)", "Lisbon | summer 2009"],
  ["Lisbon (in June 2009).", "Lisbon | June 2009"],
  ["Lisbon in summer 2009 🌊", "Lisbon 🌊 | summer 2009"],
  ["Lisbon in summer 2009. 👩‍👧🇵🇹", "Lisbon 👩‍👧🇵🇹 | summer 2009"],
  ["Lisbon, May 2009", "Lisbon | May 2009"],
  ["Lisbon in May 2009", "Lisbon | May 2009"],
  ["the parade in March 2017", "the parade | March 2017"],
  ["lunch may 3 2017", "lunch | May 3, 2017"],
  ["moved to Oakland in 2015", "moved to Oakland | 2015"],
  ["In 2015 we moved to Oakland", "we moved to Oakland | 2015"],
  ["March 2015 moved to Oakland", "moved to Oakland | March 2015"],
  ["married on June 5, 2010 in Rome", "married in Rome | June 5, 2010"],
  ["got the dog around 2009", "got the dog | around 2009"],
  ["new kitchen late 2019", "new kitchen | late 2019"],
  ["college 2008 to 2012", "college | 2008 to 2012"],
  ["college from 2008 to 2012", "college | 2008 to 2012"],
  ["living in Oslo since 2015", "living in Oslo | since 2015"],
  ["we lived by the lake in the 1990s", "we lived by the lake | the 1990s"],
  ["first concert 6/14/1998", "first concert | June 14, 1998"],
  ["dinner with Sam yesterday", "dinner with Sam | December 26, 2026"],
  ["Dinner with Sam last night.", "Dinner with Sam | the night of December 26, 2026"],
  ["ran the long loop three days ago", "ran the long loop | December 24, 2026"],
];
const WHOLE: [string, string][] = [
  ["March 3, 1984", "March 3, 1984 | March 3, 1984"],
  ["summer 2009", "summer 2009 | summer 2009"],
  ["summer 2009 🌊", "summer 2009 🌊 | summer 2009"],
  ["(June 2009)", "(June 2009) | June 2009"],
  ["Lisbon (with Ana, June 2009)", "Lisbon (with Ana, June 2009) | June 2009"],
  ["home for christmas 2019", "home for christmas 2019 | christmas 2019"],
  ["the wedding was in 2015", "the wedding was in 2015 | 2015"],
  ["christmas 1998 at grandma's", "christmas 1998 at grandma's | christmas 1998"],
  ["moved to Denver back in June 2018", "moved to Denver back in June 2018 | June 2018"],
];
const NOTHING = [
  // Bare numbers, and years still to come.
  "Blade Runner 2049", "2049", "2009", "1984", "Read 1984", "Wonder Woman 1984", "Lisbon 2009", "Windows 2000", "Windows 98", "2001: A Space Odyssey", "Class of 2009",
  "Death Race 2000", "Highway 61", "Apollo 11", "Area 51", "Flight 1549", "party in 2030", "trip in June 2031", "Summer 2042", "room 1912", "1,984 steps", "the crash of 2008",
  "one in 2000", "1 in 2000", "in 1500 words", "In 2000 steps", "around 2000 people", "python 3.10.12", "9 to 5", "nine to five",
  // Names with a time in them.
  "Theresa May 2019", "Aunt May 2019", "Ted May 2019", "Fred May 2019", "Protest March 2017", "graduated may 2012", "Dune (1984)", "Lisbon (2009) 🌊", "Lisbon in June 2009?",
  "book about June 2009", "talk about June 5 1989", "wrote about Christmas 1998", "a protest march 2017", "women's march 2017", "Donna Summer 1979", "Brian May 1985", "Summer of 69", "Summer of '69", "bad fall 2009",
  "a dog called June 2015", "June", "April", "dinner with April", "coffee with May", "may", "I may", "as soon as I may", "march", "march on", "Long March", "sunday", "Sunday roast", "Bloody Sunday",
  "Palm Sunday walk", "Black Friday", "Friday market", "Taco Tuesday", "Ruby Tuesday", "(500) Days of Summer", "Fall semester", "Winter", "winter coat", "Christmas", "White Christmas",
  "Halloween party", "80s night", "90s party", "best of the 90s", "hot day in the 90s", "The Roaring Twenties", "Good Morning", "Saturday Night Fever", "Midnight in Paris",
  // Counted from now, in a name or not about when.
  "Yesterday", "yesterday", "The Beatles, Yesterday", "Yesterday Once More", "a song called yesterday", "Last Christmas", "Last Night in Soho", "last night", "I know what you did last summer", "Now", "Today", "today", "Tomorrow", "tomorrow never dies",
  "just like last year", "Same time last year", "better than last week", "our last night", "early last week", "best of last year", "photos from last night",
  // Clear only to someone who was asked when.
  "in college", "College", "when I was eight", "broke my arm when I was eight", "born in March", "met on Tuesday", "party on March 3rd", "dinner at 7pm", "before 1995", "until 2009", "photos from June 2009",
  "Lisbon in June 2009 or 2010", "not sure if June 2009", "June 2009 for two years",
  // Nothing about when at all.
  "", " ", "?", "a few words", "Moved house", "The day we met",
];

describe("a date in a title", () => {
  test.each([...SPLIT, ...WHOLE])("offered: %s", (title, expected) => expect(offers(title)).toBe(expected));
  test.each(NOTHING)("nothing is offered: %s", (title) => {
    const known = [{ name: "College", timing: { start: { v: 1 as const, from: { year: 2008 }, about: false }, end: null } }, { name: "Born", timing: { start: { v: 1 as const, from: { year: 1990 }, about: false }, end: null } }];
    expect([offers(title), offers(title, { known }), offers(title, { dayFirst: true })]).toEqual([null, null, null]);
  });

  test("a number before a day belongs to either", () => {
    expect(offers("apollo 11 july 1969")).toBeNull();
    // Where the day comes first, this is how it is written.
    expect(offers("lunch 3 may 2017", { dayFirst: true, locale: "en-GB" })).toBe("lunch | May 3, 2017");
  });
  test("taken, the date is the one the field for when would give", () => {
    for (const title of ["born March 3rd, 1984", "Lisbon in summer 2009", "college from 2008 to 2012", "dinner with Sam yesterday"]) {
      const field = told(say(begin(), title, context), "");
      const found = notice(begin(), title, context)!;
      expect([found.title, found.timing]).toEqual([field.title, field.giving.timing]);
    }
  });
  test("taken, the title is theirs whatever they say about when after that", () => {
    const { title, giving } = notice(begin(), "born March 3rd, 1984", context)!;
    expect([title, giving.words, giving.name]).toEqual(["born", "", undefined]);
    for (const words of ["", "2009", "moved to Oslo in 2015"]) {
      expect(told(say(say(giving, "19", context), words, context), title).title).toBe("born");
    }
    expect(shows(say(say(giving, "2009", context), "", context).timing)).toBe("March 3, 1984");
  });
  test("a title from an earlier day has another yesterday", () => {
    expect(notice(begin(), "dinner with Sam yesterday", context, true)).toBeNull();
    expect(notice(begin(), "born March 3rd, 1984", context, true)?.title).toBe("born");
  });
  test("it is held only as long as its words are there", () => {
    for (const [title] of [...SPLIT, ...WHOLE]) expect([title, holds(title, notice(begin(), title, context)!)]).toEqual([title, true]);
    const born = notice(begin(), "born March 3rd, 1984", context)!;
    expect(["born March 3rd, 198", "born March 3rd, 19845", "born", "born March 3rd, 1984 in Rome"].map((title) => holds(title, born))).toEqual([false, false, false, true]);
  });
  test("a title that stays whole is not said again by the date", () => {
    const { giving } = notice(begin(), "the wedding was in 2015", context)!;
    expect([giving.timing.start, giving.words]).toEqual([{ v: 1, from: { year: 2015 }, about: false }, ""]);
  });
  test("what was said about when is left alone", () => {
    const title = "born March 3rd, 1984";
    expect(notice(given({ start: justNow(context), end: null }, true), title, context)).toBeNull();
    expect(notice(say(begin(), "2009", context), title, context)).toBeNull();
    expect(notice(say(begin(), "by the lake", context), title, context)).toBeNull();
    expect(notice(takeName(notice(begin(), title, context)!.giving), title, context)).toBeNull();
  });
  test("a thumb left on the space bar does not hold up the screen", () => {
    const start = performance.now();
    for (const title of [`Lisbon${" ".repeat(190)}June`, `Lisbon ${"🌊 ".repeat(60)}June`]) offers(title);
    expect(performance.now() - start).toBeLessThan(300);
  });
  test("letter by letter it does not run through dates", () => {
    for (const [title] of [...SPLIT, ...WHOLE]) {
      const seen = new Set([...title].flatMap((_, i) => offers(title.slice(0, i + 1))?.split(" | ")[1] ?? []));
      expect([title, seen.size <= 2]).toEqual([title, true]);
    }
  });
});
