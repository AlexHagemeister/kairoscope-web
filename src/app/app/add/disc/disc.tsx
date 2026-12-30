import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { daysFromCivil, type GivenDate } from "@/core/time";
import {
  dateAt, discAt, engraved, isBlank, isLit, limitsOf, loosen, markAt, RINGS, standing, stops, tapped,
  type Giving, type Grain, type Stand, type WhenContext,
} from "@/core/when";
import { player } from "../../player";
import styles from "./disc.module.css";
import { createFaces } from "./faces";
import { createWheel, type Wheel } from "./wheel";

const NAMES: Record<Exclude<Grain, "minute">, string> = {
  far: "decade, or further back", year: "year", season: "season", month: "month", day: "day", part: "part of the day", hour: "hour",
};
const CUTS = RINGS.flat();
/** The jewel clicks for every mark that goes by, lowest on the widest ring and higher on each finer one, so a finger hears how fine a ring is. In semitones. */
const PITCHES = [-4, -2, 0, 2, 4];
/** Before the year 1 the finer rings say nothing. */
const FIRST = { day: daysFromCivil(1, 1, 1), sec: 0 };
/** After a pause or a slow frame it goes on from where it was. */
const LONGEST_FRAME = 0.05;

/**
 * Saying when by turning a disc. It is a view of the answer: only a finger on it, a key, or a voice makes
 * a date of where it stands, and an answer that comes some other way turns it there.
 */
export function Disc({ giving, context, canBeNow, onReading, onSay }: {
  giving: Giving;
  context: WhenContext;
  /** It can go back to nobody having said when. */
  canBeNow: boolean;
  /** What it says while it turns, or null once it rests. As often as every frame. */
  onReading(date: GivenDate | null): void;
  /** Null when nothing is said any more. */
  onSay(date: GivenDate | null): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wheel = useRef<Wheel | null>(null);
  const sliders = useRef(new Map<Grain, HTMLInputElement>());

  /** What each ring stands at, for a voice. Straight to the page, since it is no part of what React draws. */
  function tell() {
    const { disc, stand } = wheel.current!;
    for (const [grain, slider] of sliders.current) {
      const isDead = isBlank(stand, grain);
      const cut = grain as (typeof CUTS)[number];
      slider.min = String(grain === "far" ? 0 : grain === "year" ? 1 - disc.deep.length : markAt(disc, grain, FIRST));
      slider.max = String(markAt(disc, grain, stops(disc, grain, {}).to));
      slider.value = String(isDead ? 0 : markAt(disc, grain, stand.at));
      slider.ariaDisabled = String(isDead);
      const { text, small = "" } = isDead ? { text: "nothing this far back" } : engraved(disc, cut, Number(slider.value));
      slider.setAttribute("aria-valuetext", isDead ? text : `${text} ${small}`.trim() + (isLit(stand, grain) ? "" : ", not said"));
    }
  }
  const said = useEffectEvent((stand: Stand) => {
    onSay(dateAt(wheel.current!.disc, stand));
    tell();
  });
  const reads = useEffectEvent((stand: Stand | null) => onReading(stand && dateAt(wheel.current!.disc, stand)));
  const begin = useEffectEvent(() => {
    const disc = discAt(context);
    return { disc, limits: limitsOf(giving, canBeNow), stand: standing(disc, giving) };
  });

  useLayoutEffect(() => {
    const [element, surface] = [root.current!, canvas.current!];
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const isCalm = () => calm.matches;
    const css = getComputedStyle(document.documentElement);
    const fonts = { words: `${css.getPropertyValue("--font-cormorant")}, Georgia, serif`, plain: `${css.getPropertyValue("--font-jost")}, system-ui, sans-serif` };
    const faces = createFaces(surface, fonts, isCalm);
    let frame = 0;
    let before = 0;
    const draw = (time: number) => {
      frame = 0;
      const seconds = before ? Math.min(LONGEST_FRAME, Math.max(0.001, (time - before) / 1000)) : 1 / 60;
      before = time;
      turning.tick(seconds);
      if (faces.draw({ disc: turning.disc, gears: turning.gears, at: turning.at, stand: turning.stand, px: turning.px, leads: turning.leads }, seconds) || turning.isMoving) wake();
      else before = 0;
    };
    // Nothing is drawn while it rests.
    const wake = () => void (frame ||= requestAnimationFrame(draw));
    const turning = (wheel.current = createWheel(begin(), isCalm, { onReading: reads, onRest: said, click: (ring, loud, late) => player.click(PITCHES[ring], loud, late), onMove: wake }));

    const lay = () => {
      faces.lay(element.clientWidth, element.clientHeight, innerWidth > innerHeight && innerHeight < 520);
      wake();
    };
    const sizes = new ResizeObserver(lay);
    sizes.observe(element);
    lay();
    tell();
    void Promise.all([`italic 500 18px ${fonts.words}`, `300 18px ${fonts.plain}`].map((font) => document.fonts.load(font))).then(() => {
      faces.forgetWords();
      wake();
    });

    const at = (event: PointerEvent) => {
      const { left, top } = element.getBoundingClientRect();
      return [event.clientX - left, event.clientY - top] as const;
    };
    let grain: (typeof CUTS)[number] = "year";
    const over = new AbortController();
    const { signal } = over;
    element.addEventListener("pointerdown", (event) => {
      player.unlock();
      const [x, y] = at(event);
      const hit = faces.hit(x, y);
      if (turning.isHeld || event.button > 0 || !hit || isBlank({ at: turning.at, said: null }, hit)) return;
      grain = hit;
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && field.type === "text") field.blur();
      // A finger may leave it and still turn it.
      element.setPointerCapture(event.pointerId);
      turning.down(event.pointerId, hit, faces.along(hit, x, y), x, y, event.timeStamp);
    }, { signal });
    element.addEventListener("pointermove", (event) => {
      const [x, y] = at(event);
      if (turning.isHeld) turning.move(event.pointerId, faces.along(grain, x, y), x, y, event.timeStamp);
    }, { signal });
    for (const [type, isTaken] of [["pointerup", false], ["pointercancel", true]] as const) element.addEventListener(type, (event) => {
      player.unlock();
      turning.up(event.pointerId, event.timeStamp, isTaken);
    }, { signal });
    // Neither the page nor the phone's own swipes take a finger that turns.
    for (const type of ["touchstart", "touchmove", "contextmenu"]) element.addEventListener(type, (event) => event.preventDefault(), { signal, passive: false });
    // What they do next is about what it will say, so it is there before that.
    for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, (event) => {
      if (!element.contains(event.target as Node)) turning.finish();
    }, { signal, capture: true });

    if (process.env.NODE_ENV === "development") Object.assign(window, { disc: { wheel: turning, faces, element } });
    return () => {
      over.abort();
      sizes.disconnect();
      cancelAnimationFrame(frame);
      wheel.current = null;
    };
  }, []);

  // --- an answer that came some other way ---

  const { timing, side, chosen, unplaced, at } = giving;
  const answer = JSON.stringify([timing, side, chosen, unplaced, at]);
  const turnToAnswer = useEffectEvent(() => {
    const turning = wheel.current!;
    const next = begin();
    turning.set(next);
    const { told: stand } = turning;
    // It said that itself, wherever inside its mark it came to rest, and may be on its way to the next thing.
    if (next.stand.said && next.stand.said === stand.said && JSON.stringify(dateAt(next.disc, next.stand)) === JSON.stringify(dateAt(next.disc, stand))) return;
    turning.go(next.stand);
    tell();
  });
  useEffect(() => turnToAnswer(), [answer, context, canBeNow]);

  // --- keys, and a voice ---

  function step(grain: Grain, to: number) {
    const turning = wheel.current!;
    turning.finish();
    const { disc, stand } = turning;
    const here = markAt(disc, grain, stand.at);
    // Where nothing is said yet the first step says where it stands, unless it goes back.
    const i = to > here && !isLit(stand, grain) ? here : to;
    if (isBlank(stand, grain) || (i === here && isLit(stand, grain)) || !tapped(disc, stand, grain, i, limitsOf(giving, canBeNow))) return tell();
    turning.tap(grain, i);
  }
  function press(grain: Grain, event: React.KeyboardEvent) {
    const turning = wheel.current!;
    if (event.key === "Enter" || event.key === " ") {
      turning.finish();
      turning.tap(grain, markAt(turning.disc, grain, turning.stand.at));
    } else if (event.key === "Escape" && turning.stand.said) {
      turning.finish();
      const { said: finest } = turning.stand;
      if (finest === "minute") onSay(dateAt(turning.disc, loosen(turning.disc, turning.stand, limitsOf(giving, canBeNow))!));
      else turning.tap(finest!, markAt(turning.disc, finest!, turning.stand.at));
    } else return;
    event.preventDefault();
  }

  return (
    <div ref={root} className={styles.disc} role="group" aria-label="when, on a disc">
      <canvas ref={canvas} aria-hidden="true" />
      {CUTS.map((grain) => (
        <input
          key={grain}
          ref={(slider) => {
            if (slider) sliders.current.set(grain, slider);
            else sliders.current.delete(grain);
          }}
          type="range"
          step={1}
          aria-label={NAMES[grain]}
          onInput={(event) => step(grain, Number(event.currentTarget.value))}
          onKeyDown={(event) => press(grain, event)}
        />
      ))}
    </div>
  );
}
