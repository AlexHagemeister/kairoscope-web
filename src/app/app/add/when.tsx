import { useRef, useState } from "react";
import { formatGiven, formatTiming, isSpan, type EntryTiming, type GivenDate } from "@/core/time";
import {
  canBeAround, current, goOn, justNow, leaveOpen, place, reshape, say, toggleAround, toldOf, turnTo, unsaid, type Giving, type Side, type WhenContext,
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

/**
 * Saying when in words: the date that stands there is the field. The disc under it changes the same
 * answer and writes it here. Of a stretch, the end that is being said is the field.
 */
export function InWords({ giving, text, said, context, live, onChange }: Props & {
  /** What stands there for a moment. */
  text: string;
  /** Something is being said at the foot of the screen, so it is not said here too. */
  said: boolean;
}) {
  const { timing, side, unread, unplaced } = giving;
  const { locale } = context;
  /** The shape holds while they write, so that the field stays under the caret. "2003 to 2007" is two ends after that. */
  const [writing, setWriting] = useState<{ isStretch: boolean; before: Giving; typed: string; isMore: boolean } | null>(null);
  /** The tap that came here is over. */
  const isHere = useRef(false);
  const isStretch = writing ? writing.isStretch : isSpan(timing);

  const date = current(giving);
  const isUnsaid = isSpan(timing) ? timing.start === "unknown" && timing.end === "unknown" : !giving.chosen;
  const note = unplaced ? (unread && !said ? UNPLACED[unread] : null) : date && giving.chosen ? toldOf(date, context) : null;
  const endSays = (now: Giving, end: Side) => (now.unplaced && now.side === end ? now.words.trim() : endWords(now.timing, end, locale));
  const stands = isStretch ? endSays(giving, side) : text;
  /** What stands there goes dim, and is there again if they write nothing. So it is replaced whole, and one more tap brings it back to be changed. */
  const value = writing ? writing.typed : stands;
  function write(typed: string) {
    if (!writing) return;
    onChange(typed.trim() || writing.isMore ? say(writing.typed && giving !== writing.before ? giving : goOn(giving, context), typed, context) : writing.before);
    setWriting({ ...writing, typed });
  }
  const typed = (
    <span className={styles.said} data-writing={writing !== null || undefined} data-waits={unplaced || undefined}>
      <span aria-hidden="true"><b>{writing ? value || stands : <Says live={live} says={(now) => (isStretch ? endSays(now, side) : formatTiming(now.timing, locale, context.zones))}>{stands}</Says>}</b></span>
      <input
        id="when-in-words"
        type="text"
        value={value}
        placeholder={stands}
        maxLength={200}
        autoComplete="off"
        autoCapitalize="off"
        enterKeyHint="done"
        aria-label={!isStretch ? "when, in your words" : side === "start" ? "when it began, in your words" : "when it ended, in your words"}
        onFocus={() => setWriting({ isStretch, before: giving, typed: "", isMore: false })}
        onClick={() => {
          if (isHere.current && writing && !writing.typed && giving.chosen && (date || unplaced)) setWriting({ ...writing, typed: stands, isMore: true });
          isHere.current = true;
        }}
        onBlur={() => {
          isHere.current = false;
          setWriting(null);
        }}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()}
      />
    </span>
  );
  return (
    <>
      {!isStretch ? typed : (
        <div className={styles.ends} role="group" aria-label="which end">
          {(["start", "end"] as const).map((end) => {
            const name = <span>{end === "start" ? "began" : "ended"}</span>;
            return side === end ? <div key={end}>{name} {typed}</div> : (
              <button key={end} type="button" onClick={() => onChange(turnTo(giving, end))}>{name} <b>{endWords(timing, end, locale)}</b></button>
            );
          })}
        </div>
      )}
      <p className={styles.hint} role="status">
        {/* A tap on it writes too. */}
        {note ?? (isUnsaid && !unplaced && !writing?.typed && (
          <label htmlFor="when-in-words" aria-hidden="true">or type it, like {isStretch ? "“2003 to 2007”" : "“around 2009”"}</label>
        ))}
      </p>
    </>
  );
}

/** The disc, and the few signs for what a disc cannot say. The sign that puts it up stands among them, right over it. */
export function OnDisc({ giving, context, live, canBeNow, onSetAside, onChange: onAnswer, children }: Props & {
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

  /** A tap on any of it is the end of typing. */
  function onChange(next: Giving) {
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && field.type === "text") field.blur();
    onAnswer(next);
  }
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

