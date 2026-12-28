import { expect, test } from "bun:test";
import { earlier } from "./index";

/** The names in order, after moving the one at `index`. */
function after(places: [id: string, place: number][], index: number) {
  const photos = places.map(([id, place]) => ({ id, place }));
  for (const [photo, place] of earlier(photos, index)) photo.place = place;
  return [...photos].sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1)).map(({ id }) => id).join("");
}

test.each<[string, [string, number][], number, string, number]>([
  ["between two", [["a", 1], ["b", 2], ["c", 3]], 2, "acb", 1],
  ["to the front", [["a", 1], ["b", 2]], 1, "ba", 1],
  ["past one with the same place", [["a", 1], ["b", 1]], 1, "ba", 1],
  ["behind two with the same place", [["a", 1], ["b", 1], ["c", 2]], 2, "acb", 1],
  ["when three share a place", [["a", 1], ["b", 1], ["c", 1]], 2, "acb", 2],
  ["when five do, in the middle", [["a", 7], ["b", 7], ["c", 7], ["d", 7], ["e", 7]], 2, "acbde", 5],
  ["where no number is left between", [["a", 1], ["b", 1 + Number.EPSILON], ["c", 3]], 2, "acb", 2],
  ["at the lowest place there can be", [["a", -1e9], ["b", 0]], 1, "ba", 2],
])("a photo moves one earlier %s", (_, places, index, order, moves) => {
  expect(after(places, index)).toBe(order);
  expect(earlier(places.map(([, place]) => ({ place })), index)).toHaveLength(moves);
});

test("the first one has nowhere to go", () => {
  expect(earlier([{ place: 1 }], 0)).toEqual([]);
});
