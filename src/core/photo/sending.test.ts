import { describe, expect, test } from "bun:test";
import { arrived, begun, cameBack, emptyBook, failed, goingOn, goneOn, left, missed, nextUp, queued, stopped, type Book, type Miss } from "./sending";

const S = 1000;
const picked = (count: number, at = 0) => queued(emptyBook(), Array.from({ length: count }, (_, i) => `p${i}`), at);
/** Sends whatever may be sent, and what comes of each. */
function play(book: Book, at: number, fate: (key: string) => Miss | "ok" | "bad" | null): { book: Book; sent: string[] } {
  const sent: string[] = [];
  for (let key = nextUp(book, at); key !== null; key = nextUp(book, at)) {
    sent.push(key);
    book = begun(book, key, at);
    const became = fate(key);
    if (became === "ok") book = arrived(book, key, at);
    else if (became === "bad") book = failed(book, key, at);
    else if (became) book = missed(book, key, became, at);
  }
  return { book, sent };
}
/** From one try to the next, until nothing is tried any more or `until`. */
function run(book: Book, fate: (key: string, at: number) => Miss | "ok" | "bad" | null, until = 1e9) {
  const sent: string[] = [];
  let at = 0;
  for (;;) {
    const step = play(book, at, (key) => fate(key, at));
    book = step.book;
    sent.push(...step.sent);
    if (book.lookAt === null || book.lookAt > until) return { book, sent, at };
    at = book.lookAt;
  }
}
const says = (book: Book) => {
  const { going, keys } = goingOn(book);
  return [going, keys.length];
};

test("two at a time, in the order they were picked", () => {
  const { book, sent } = play(picked(5), 0, () => null);
  expect([sent, says(book)]).toEqual([["p0", "p1"], ["on", 5]]);
  expect(run(picked(5), () => "ok").sent).toEqual(["p0", "p1", "p2", "p3", "p4"]);
});

describe("what does not arrive", () => {
  test("half a second of trouble stops nothing for good, and all of them get there", () => {
    const { book, sent } = run(picked(60), (_, at) => (at < 500 ? "unavailable" : "ok"));
    expect([says(book), sent.length]).toEqual([["on", 0], 62]);
  });

  test("a storage that is full is asked four times in 15 seconds, and then not again", () => {
    const { book, sent, at } = run(picked(60), () => "not_stored");
    expect([sent.length, at, says(book), book.no]).toEqual([4, 15 * S, ["refused", 60], "not_stored"]);
  });

  test("silence never stops it, and it looks again less and less often, a different one each time", () => {
    const { book, sent, at } = run(picked(4), () => "silence", 200 * S);
    expect([at, says(book)]).toEqual([(5 + 10 + 20 + 40 + 60 + 60) * S, ["waiting", 4]]);
    expect(sent.slice(2)).toEqual(["p0", "p1", "p0", "p1", "p0", "p1"]);
  });

  test("one that is stuck does not hold up the others, and is not sent again for each that arrives", () => {
    const { book, sent } = play(picked(8), 0, (key) => (key === "p0" ? "unavailable" : "ok"));
    expect([sent.length, says(book)]).toEqual([8, ["waiting", 1]]);
    expect(run(book, () => "ok").book.turns.size).toBe(0);
  });

  test("while they wait, the first to get through brings the rest", () => {
    const down = play(picked(10), 0, () => "silence").book;
    expect([says(down), nextUp(down, 4 * S)]).toEqual([["waiting", 10], null]);
    const looking = begun(down, nextUp(down, 5 * S)!, 5 * S);
    expect([nextUp(looking, 100 * S), says(looking)[0]]).toEqual([null, "waiting"]);
    expect(says(arrived(looking, "p0", 6 * S))).toEqual(["on", 9]);
  });

  test("one that failed for good hides none of the others, and stays until somebody saw to it", () => {
    const { book } = play(picked(5), 0, (key) => (key === "p0" ? "bad" : null));
    expect([says(book), book.turns.get("p0")]).toEqual([["on", 4], "failed"]);
    expect(goneOn(stopped(book, 0), 0).turns.get("p0")).toBe("failed");
  });
});

describe("refused", () => {
  const full = run(picked(6), () => "not_stored").book;

  test("coming back sends one, and a no leaves it at that", () => {
    const { book, sent } = play(cameBack(full, 60 * S), 60 * S, () => "not_stored");
    expect([sent.length, says(book)]).toEqual([1, ["refused", 6]]);
    // Not the same one the next time.
    expect(play(cameBack(book, 90 * S), 90 * S, () => null).sent).not.toEqual(sent);
  });

  test("once one gets through, all of them do", () => {
    expect(play(cameBack(full, 60 * S), 60 * S, () => "ok").book.turns.size).toBe(0);
  });

  test("a new photo is tried, and if it is refused too it waits with the others", () => {
    const { book, sent } = play(queued(full, ["new"], 20 * S), 20 * S, () => "not_stored");
    expect([sent, says(book)]).toEqual([["new"], ["refused", 7]]);
  });
});

describe("stopped", () => {
  const halted = stopped(play(picked(6), 0, () => null).book, 0);

  test("nothing is sent, also when they come back, until they say so", () => {
    expect([says(halted), nextUp(halted, 1e9), nextUp(cameBack(halted, S), S)]).toEqual([["stopped", 6], null, null]);
    expect(play(goneOn(halted, S), S, () => "ok").book.turns.size).toBe(0);
  });

  test("a photo added later goes up, and those that were stopped stay so and are told after it", () => {
    const more = queued(halted, ["new"], S);
    expect([says(more), nextUp(more, S)]).toEqual([["on", 1], "new"]);
    expect(says(play(more, S, () => "ok").book)).toEqual(["stopped", 6]);
  });
});

test("after one that missed, nothing new begins before the other one is through", () => {
  const { book } = play(picked(5), 0, () => null);
  const one = missed(book, "p0", "not_stored", 0);
  expect([nextUp(one, 0), nextUp(missed(one, "p1", "not_stored", 0), 0), nextUp(arrived(one, "p1", 0), 0)]).toEqual([null, null, "p2"]);
});

test("nothing outlives the photos it was about", () => {
  const halted = stopped(play(picked(3), 0, () => null).book, 0);
  const full = run(picked(3), () => "not_stored").book;
  const down = play(picked(3), 0, () => "silence").book;
  for (const book of [halted, full, down]) {
    const none = left(book, ["p0", "p1", "p2"], S);
    expect(none).toMatchObject({ misses: 0, refusals: 0, looks: 0, lookAt: null });
    expect(nextUp(queued(none, ["new"], S), S)).toBe("new");
  }
  // Those that missed are dropped, and the ones that had not been tried go up at once.
  const rest = left(play(picked(5), 0, () => "silence").book, ["p0", "p1"], S);
  expect([says(rest), nextUp(rest, S)]).toEqual([["on", 3], "p2"]);
});
