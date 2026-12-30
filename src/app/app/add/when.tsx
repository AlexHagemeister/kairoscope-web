import { formatGiven, isSpan, type EntryTiming, type GivenDate } from "@/core/time";
import {
  canBeAround, covers, current, justNow, leaveOpen, place, reshape, say, toggleAround, turnTo, unsaid, type Giving, type Side, type WhenContext,
} from "@/core/when";
import styles from "./add.module.css";
import { isRepeat } from "./deliberate";
import { Disc } from "./disc/disc";
import { AroundIcon, NowIcon, StretchIcon } from "./icons";
import { Says, type Live } from "./live";

/** What the field says while its words have no place on the line. */
export const UNPLACED = {
  unclear: "About when was it?",
  ahead: "That is still to come.",
  birth: "Kairoscope does not know when you were born. About when was it?",
};

interface Props {
  giving: Giving;
  context: WhenContext;
  live: Live;
  onChange(next: Giving): void;
}

/** Saying when in words, over the disc. Both change the same answer. */
export function InWords({ giving, said, context, live, onChange }: Props & {
  /** Something is being said at the foot of the screen, so it is not said here too. */
  said: boolean;
}) {
  const { timing, side, words, unread, unplaced } = giving;
  const { locale } = context;
  const stretch = isSpan(timing);
  const date = current(giving);
  // What was read from their words. What they turned to needs no telling.
  const plainly = date && words && covers(date, locale);
  return (
    <div className={styles.when}>
      {stretch && (
        <div className={styles.ends} role="group" aria-label="which end">
          {(["start", "end"] as const).map((one) => (
            <button key={one} type="button" aria-pressed={side === one} onClick={() => onChange(turnTo(giving, one))}>
              <span>{one === "start" ? "began" : "ended"}</span> <b><Says live={live} says={(now) => endWords(now.timing, one, locale)}>{endWords(timing, one, locale)}</Says></b>
            </button>
          ))}
        </div>
      )}
      <input
        className={styles.said}
        type="text"
        value={words}
        maxLength={200}
        autoComplete="off"
        autoCapitalize="off"
        enterKeyHint="done"
        aria-label={stretch ? (side === "start" ? "when it began, in your words" : "when it ended, in your words") : "when, in your words"}
        placeholder={stretch ? "or say it, like “2003 to 2007”" : "or say it, like “around 2009”"}
        onChange={(event) => onChange(say(giving, event.target.value, context))}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
      <p className={styles.read} role="status">
        {/* That it has no place yet can be seen: over the field it says "when?". */}
        {unplaced && unread ? !said && <span className={unread === "unclear" ? styles.spoken : ""}>{UNPLACED[unread]}</span> : plainly}
      </p>
    </div>
  );
}

/** The disc, and the few signs for what a disc cannot say. The sign that puts it up stands among them, right over it. */
export function OnDisc({ giving, context, live, canBeNow, onSetAside, onChange, children }: Props & {
  /** Nobody has to say when: it is something new, from just now. */
  canBeNow: boolean;
  /** Words for an end that turned out to have no date. They go with the rest of what they wrote. */
  onSetAside(words: string): void;
  children: React.ReactNode;
}) {
  const { timing, side, words, unplaced } = giving;
  const stretch = isSpan(timing);
  const date = unplaced ? null : current(giving);
  const about = date && !date.said && canBeAround({ ...date, said: undefined });

  function open(as: "unknown" | "ongoing") {
    if (unplaced) onSetAside(words.trim());
    onChange(leaveOpen(giving, side, as));
  }
  /** What a finger said. "Around" stays with a time that is as exact as before. */
  function turned(date: GivenDate): Giving {
    const before = unplaced ? null : current(giving);
    const isAlike = before?.about && !date.to && !before.to && canBeAround(date) && Object.keys(before.from).length === Object.keys(date.from).length;
    return place(giving, isAlike ? { ...date, about: true } : date);
  }

  return (
    <>
      <div className={styles.signs}>
        <div>
          <button type="button" aria-label="a stretch of time" aria-pressed={stretch} onClick={() => onChange(reshape(giving, !stretch, context))}><StretchIcon /></button>
          {about && <button type="button" aria-label="around then" aria-pressed={date.about} onClick={() => onChange(toggleAround(giving))}><AroundIcon /></button>}
        </div>
        {children}
        <div>
          {!stretch && (giving.chosen || unplaced || !canBeNow) && (
            <button type="button" aria-label="just now" onClick={() => onChange(canBeNow && !giving.unread ? unsaid(giving, context) : place(giving, justNow(context)))}><NowIcon /></button>
          )}
          {/* It slides to where the other was once that is tapped. */}
          {stretch && side === "end" && (
            <button type="button" aria-label="still going" aria-pressed={timing.end === "ongoing"} onClick={(event) => !isRepeat(event.nativeEvent) && open("ongoing")}><NowIcon /></button>
          )}
          {/* Where it starts, so it is only there to go back to. */}
          {stretch && (timing[side] !== "unknown" || unplaced) && (
            <button type="button" aria-label="I don’t remember" onClick={() => open("unknown")}><span className={styles.unknown}>?</span></button>
          )}
        </div>
      </div>
      <Disc
        giving={giving}
        context={context}
        onReading={(date) => live.set(date && turned(date))}
        onSay={(date) => {
          if (date) onChange(turned(date));
          else if (stretch) open("unknown");
          else if (canBeNow) onChange(unsaid(giving, context));
        }}
      />
    </>
  );
}

function endWords(timing: EntryTiming, side: Side, locale: string): string {
  const end = timing[side];
  if (end === "ongoing") return "still going";
  if (end === "unknown" || end === null) return "not sure";
  return formatGiven(end, locale);
}

