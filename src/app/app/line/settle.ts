import type { Hang, Layout, Mark, Speck, Stack } from "@/core/layout";

export const NO_LAYOUT: Layout = { marks: [], dashes: [], hangs: [], stacks: [], specks: [], more: null, rise: 0 };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Closer than this, two things are in the same place. */
const SAME_PX = 2;
/** What was just placed gets its name over the last part of its way, past the other names. */
const NAMED_FROM = 0.75;
const lateFrom = (t: number) => Math.max(0, (t - NAMED_FROM) / (1 - NAMED_FROM));

/**
 * Part of the way from one layout to another of the same view, after an entry was added, changed, or
 * deleted. What is in both slides to its new lane, and the rest fades. The one that was just placed
 * sinks to its lane from the line itself. `t` runs from 0 to 1.
 */
export function between(from: Layout, to: Layout, t: number, placed: string | null = null): Layout {
  if (t >= 1) return to;
  const fade = <T extends { readonly opacity: number }>(thing: T, share: number): T => ({ ...thing, opacity: thing.opacity * share });

  const before = new Map(from.marks.map((mark) => [mark.item.id, mark]));
  const marks = to.marks.map((mark): Mark => {
    const was = before.get(mark.item.id);
    // One whose date has changed is somewhere else in time, and does not slide through the years.
    if (!was || Math.abs(was.center - mark.center) > SAME_PX) {
      if (mark.item.id !== placed) return fade(mark, t);
      return { ...fade(mark, t), y: mark.y * t, name: mark.name && fade(mark.name, lateFrom(t)) };
    }
    before.delete(mark.item.id);
    return { ...mark, y: mix(was.y, mark.y, t), opacity: mix(was.opacity, mark.opacity, t), size: mix(was.size, mark.size, t), name: nameBetween(was.name, mark.name, t) };
  });

  const hung = new Map(from.hangs.map((hang) => [hang.item.id, hang]));
  const hangs = to.hangs.map((hang): Hang => {
    const was = hung.get(hang.item.id);
    if (!was || Math.abs(was.x - hang.x) > SAME_PX) return placed !== null && (hang.item.id === placed || hang.also.some(({ id }) => id === placed)) ? { ...fade(hang, lateFrom(t)), y: hang.y * t } : fade(hang, t);
    hung.delete(hang.item.id);
    const [left, y, size, width, opacity] = (["left", "y", "size", "width", "opacity"] as const).map((key) => mix(was[key], hang[key], t));
    return { ...hang, left, y, size, width, opacity };
  });
  const faintly = (dash: Layout["dashes"][number], share: number) => ({ ...fade(dash, share), parts: dash.parts.map((part) => fade(part, share)) });

  const lying = [...from.stacks];
  const faint = (stack: Stack, share: number): Stack =>
    ({ ...stack, counted: stack.counted * share, hair: stack.hair * share, name: stack.name && fade(stack.name, share), sheets: stack.sheets.map((sheet) => fade(sheet, share)) });
  const stacks = to.stacks.map((stack): Stack => {
    // The same picture on top: photos came or went under it.
    const i = lying.findIndex((was) => was.sheets[0].picture.id === stack.sheets[0].picture.id && Math.abs(was.x - stack.x) < stack.size);
    if (i < 0) {
      const came = faint(stack, t);
      return stack.sheets[0].picture.entryId === placed ? { ...came, y: stack.y * t, name: stack.name && fade(stack.name, lateFrom(t)) } : came;
    }
    const [was] = lying.splice(i, 1);
    // The row can move and its pictures change in size, when a first entry comes to a lane over them.
    const size = mix(was.size, stack.size, t);
    const grown = size / stack.size;
    const name = nameBetween(was.name, stack.name, t);
    return {
      ...stack, x: mix(was.x, stack.x, t), y: mix(was.y, stack.y, t), size, cover: stack.cover * grown, sheets: stack.sheets.map((sheet) => ({ ...sheet, width: sheet.width * grown })),
      name: name && { ...name, y: mix((was.name ?? name).y, (stack.name ?? name).y, t) }, counted: mix(was.counted, stack.counted, t), hair: mix(was.hair, stack.hair, t),
    };
  });

  return {
    marks: [...[...before.values()].map((mark) => fade(mark, 1 - t)), ...marks],
    dashes: [...from.dashes.map((dash) => faintly(dash, 1 - t)), ...to.dashes.map((dash) => faintly(dash, t))],
    hangs: [...[...hung.values()].map((hang) => fade(hang, 1 - t)), ...hangs],
    stacks: [...lying.map((stack) => ({ ...faint(stack, 1 - t), passing: true, ranges: [] })), ...stacks],
    specks: specksBetween(from.specks, to.specks, t),
    more: moreBetween(from.more, to.more, t),
    rise: mix(from.rise, to.rise, t),
  };
}

/** They have no names to know them by. One that stays where it is does not blink as others come and go. */
function specksBetween(was: readonly Speck[], is: readonly Speck[], t: number): Speck[] {
  const left = [...was];
  const came = is.map((speck): Speck => {
    const i = left.findIndex(({ x, width }) => Math.abs(x - speck.x) < 1 && Math.abs(width - speck.width) < 1);
    if (i < 0) return { ...speck, opacity: speck.opacity * t };
    const [old] = left.splice(i, 1);
    return { ...speck, x: mix(old.x, speck.x, t), crowd: mix(old.crowd, speck.crowd, t), dense: mix(old.dense, speck.dense, t), moment: mix(old.moment, speck.moment, t), opacity: mix(old.opacity, speck.opacity, t) };
  });
  return [...left.map((speck) => ({ ...speck, opacity: speck.opacity * (1 - t) })), ...came];
}

/** The words for how many more there are. In another place they go here before they come there, since there is one of them. */
function moreBetween(was: Layout["more"], is: Layout["more"], t: number): Layout["more"] {
  if (was && is && Math.hypot(is.left - was.left, is.y - was.y) > SAME_PX) return t < 0.5 ? { ...was, opacity: was.opacity * (1 - 2 * t) } : { ...is, opacity: is.opacity * (2 * t - 1) };
  return is ? { ...is, opacity: is.opacity * (was ? 1 : t) } : was && { ...was, opacity: was.opacity * (1 - t) };
}

function nameBetween<T extends NonNullable<Mark["name"]>>(was: T | null, is: T | null, t: number): T | null {
  if (!was || !is) {
    const name = is ?? was;
    return name && { ...name, opacity: name.opacity * (is ? t : 1 - t) };
  }
  return { ...is, left: mix(was.left, is.left, t), width: mix(was.width, is.width, t), size: mix(was.size, is.size, t), opacity: mix(was.opacity, is.opacity, t) };
}
