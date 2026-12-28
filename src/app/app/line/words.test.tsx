import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HELP_TEXT, INTRO_CARDS } from "./words";

// Alex's words, against the prototype he wrote them in. Delete with the prototype.

const prototype = await Bun.file(`${import.meta.dir}/../../../../index.html`).text();

/** The words and their tags, without attributes. */
const plain = (html: string) =>
  html.replace(/<(\w+)[^>]*>/g, "<$1>").replace(/&middot;/g, "·").replace(/>\s+</g, "><").trim();

test("the intro cards are the prototype's, with their timing", () => {
  const cards = [...prototype.matchAll(/\{ head: '(.*?)', rest: '(.*?)', hold: (\d+) \}/g)];
  expect(cards).toHaveLength(4);
  expect(INTRO_CARDS.map((c) => [renderToStaticMarkup(c.head), renderToStaticMarkup(c.rest), c.hold])).toEqual(
    cards.map(([, head, rest, hold]) => [plain(head), plain(rest), Number(hold)]),
  );
});

test("the help text is the prototype's", () => {
  const text = prototype.match(/<div id="helpText">(.*?)<\/div>/s)?.[1] ?? "";
  expect(text).toContain("<h2>");
  expect(renderToStaticMarkup(HELP_TEXT)).toBe(plain(text));
});
