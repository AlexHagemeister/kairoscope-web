import { MAX_NAME_LENGTH } from "@/core/entry";

/**
 * What someone wrote in the few words, and where it goes. What outgrows them was never a title, so
 * all of it goes to more, as it is: nothing is split, and no line break is made up. When something
 * is in more already it stays where it is, however long, and nothing of it is dropped.
 */
export function settle(text: string, words: string): { name: string; words: string; moved: boolean } {
  // A line that ends says what Return says: on to more.
  const line = text.replace(/\n+$/, "");
  const fits = !line.includes("\n") && !isTooLong(line);
  if (words || fits) return { name: line, words, moved: line !== text };
  return { name: "", words: text, moved: true };
}
export const isTooLong = (name: string) => name.length > MAX_NAME_LENGTH;

/** Where the caret goes when words are taken out of a title: it stays at its letter, or stands where they were. */
export function caretIn(left: string, title: string, at: number): number {
  let before = 0;
  while (before < left.length && left[before] === title[before]) before++;
  let after = 0;
  while (after < left.length - before && left[left.length - 1 - after] === title[title.length - 1 - after]) after++;
  if (at <= before) return at;
  return at >= title.length - after ? left.length - (title.length - at) : before;
}
