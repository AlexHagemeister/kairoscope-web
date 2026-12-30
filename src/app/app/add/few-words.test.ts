import { expect, test } from "bun:test";
import { caretIn, settle } from "./few-words";

const LONG = "We walked up the hill before the fog had gone and the whole bay was white. ".repeat(3).trim();

test("a few words stay a title", () => {
  expect(settle("Rain", "")).toEqual({ name: "Rain", words: "", moved: false });
  expect(settle("x".repeat(200), "")).toMatchObject({ name: "x".repeat(200), moved: false });
});

test("writing that outgrows them goes to more in one piece", () => {
  expect(LONG.length).toBeGreaterThan(200);
  expect(settle(LONG, "")).toEqual({ name: "", words: LONG, moved: true });
  expect(settle("x".repeat(201), "")).toEqual({ name: "", words: "x".repeat(201), moved: true });
});

test("typed letter by letter, it moves once and every letter is there in order", () => {
  let [name, words, moves] = ["", "", 0];
  for (const letter of LONG) {
    if (words) words += letter;
    else {
      const next = settle(name + letter, words);
      if (next.moved) moves++;
      ({ name, words } = next);
    }
  }
  expect({ name, words, moves }).toEqual({ name: "", words: LONG, moves: 1 });
});

test("several lines are more than a few words, and keep their own breaks", () => {
  expect(settle("The hill\n\nWe walked up.", "")).toEqual({ name: "", words: "The hill\n\nWe walked up.", moved: true });
  expect(settle("The hill\n", "")).toEqual({ name: "The hill", words: "", moved: true });
});

test("with something in more, nothing moves and nothing is dropped", () => {
  expect(settle(LONG, "Later.")).toEqual({ name: LONG, words: "Later.", moved: false });
  expect(settle("One\nTwo", "Later.")).toEqual({ name: "One\nTwo", words: "Later.", moved: false });
});

test("the caret stays at its letter when a date is taken out", () => {
  const all = "married on June 5, 2010 in Rome";
  const left = "married in Rome";
  expect([0, 3, 7, 14, all.length - 4, all.length].map((at) => caretIn(left, all, at))).toEqual([0, 3, 7, 8, left.length - 4, left.length]);
  expect(caretIn("born", "born March 3rd, 1984", 20)).toBe(4);
  expect(caretIn("we moved", "In 2015 we moved", 10)).toBe(2);
  expect(caretIn("the wedding was in 2015", "the wedding was in 2015", 9)).toBe(9);
});
