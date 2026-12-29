import { useEffect, useRef, useState } from "react";
import { formatGiven, isSpan, type EntryTiming } from "@/core/time";
import {
  back, canBeAround, covers, current, leaveOpen, offers, place, reshape, say, toggleAround, trail, turnTo,
  type Giving, type Offer, type Side, type WhenContext,
} from "@/core/when";
import styles from "./add.module.css";
import { isRepeat } from "./deliberate";

const NAMES: Record<Offer["kind"], string> = {
  recent: "just now, or a day or so ago", decades: "decades", years: "years", seasons: "seasons", months: "months", days: "days",
  parts: "parts of the day", hours: "hours", minutes: "minutes",
};

/** What the field says while its words have no place on the line. */
export const UNPLACED = {
  unclear: "About when was it?",
  ahead: "That is still to come.",
  birth: "Kairoscope does not know when you were born. About when was it?",
};

/** Saying when, by tapping or in words. Both change the same answer, and every tap is an answer. */
export function When({ giving, said, context, onSetAside, onChange }: {
  giving: Giving;
  /** Something is being said at the foot of the screen, so it is not said here too. */
  said: boolean;
  context: WhenContext;
  /** Words for an end that turned out to have no date. They go with the rest of what they wrote. */
  onSetAside(words: string): void;
  onChange(next: Giving): void;
}) {
  const { timing, side, at, words, unread, unplaced } = giving;
  const { locale } = context;
  const stretch = isSpan(timing);
  const [page, setPage] = useState(0);
  const after = side === "end" && typeof timing.start === "object" ? timing.start : undefined;
  const steps = at ? trail(at, context) : [];
  const next = offers(at, context, { page, after });
  const date = current(giving);
  // What was read from their words. What they tapped needs no telling.
  const plainly = date && words && covers(date, locale);

  function change(to: Giving) {
    setPage(0);
    onChange(to);
  }

  function open(as: "unknown" | "ongoing") {
    if (unplaced) onSetAside(words.trim());
    change(leaveOpen(giving, side, as));
  }

  // The step that was tapped is gone, and what a voice was reading with it. It goes on from the answer.
  const panel = useRef<HTMLDivElement>(null);
  const stands = `${side} ${JSON.stringify(at)} ${page}`;
  const stood = useRef(stands);
  useEffect(() => {
    if (stood.current === stands) return;
    stood.current = stands;
    const { activeElement } = document;
    if (activeElement?.matches("input, textarea") || panel.current?.contains(activeElement)) return;
    panel.current?.querySelector<HTMLElement>("[aria-current], [data-steps] button")?.focus({ preventScroll: true });
  }, [stands]);

  return (
    <div ref={panel} className={styles.when}>
      {stretch && (
        <div className={styles.ends} role="group" aria-label="which end">
          {(["start", "end"] as const).map((one) => (
            <button key={one} type="button" aria-pressed={side === one} onClick={() => change(turnTo(giving, one))}>
              <span>{one === "start" ? "began" : "ended"}</span> <b>{endWords(timing, one, locale)}</b>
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
        placeholder={stretch ? "say it, like “2003 to 2007”" : "say it, like “around 2009”"}
        onChange={(event) => change(say(giving, event.target.value, context))}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
      <p className={styles.read} role="status">
        {/* That it has no place yet can be seen: over the field it says "when?". */}
        {unplaced && unread ? !said && <span className={unread === "unclear" ? styles.spoken : ""}>{UNPLACED[unread]}</span> : plainly}
      </p>

      {stretch && (
        <div className={styles.open}>
          {side === "end" && (
            // It slides to where "I don't remember" was once that is tapped.
            <button type="button" aria-pressed={timing.end === "ongoing"} onClick={(event) => !isRepeat(event.nativeEvent) && open("ongoing")}>
              still going
            </button>
          )}
          {/* Where it starts, so it is only there to go back to. */}
          {(timing[side] !== "unknown" || unplaced) && (
            <button type="button" onClick={() => open("unknown")}>I don’t remember</button>
          )}
        </div>
      )}

      {(steps.length > 0 || page > 0) && (
        <div className={styles.trail}>
          <button type="button" aria-label="go back" onClick={() => (page > 0 ? setPage(page - 1) : change(back(giving, context)))}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6l-6 6 6 6" /></svg>
          </button>
          {steps.map((step, i) => (
            <button
              key={step.label}
              type="button"
              aria-label={step.spoken}
              // While their words wait for a place, the step they had taken is no answer yet, and tapping it makes it one.
              aria-current={i === steps.length - 1 && !unplaced ? "step" : undefined}
              onClick={() => (i < steps.length - 1 || unplaced) && change(place(giving, step.date))}
            >
              {step.label}
            </button>
          ))}
          {date && canBeAround({ ...date, said: undefined }) && !date.said && (
            <button type="button" className={styles.around} aria-pressed={date.about} onClick={() => change(toggleAround(giving))}>
              around {steps.at(-1)?.label}
            </button>
          )}
        </div>
      )}
      {next.map(({ kind, columns, steps: some, weekdays, skip = 0 }) => (
        <div key={kind} data-steps role="group" aria-label={NAMES[kind]} className={styles.steps} style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
          {weekdays?.map((letter, i) => <i key={i} aria-hidden="true">{letter}</i>)}
          {some.map((step, i) => (
            <button key={step.label} type="button" aria-label={step.spoken} style={i === 0 ? { gridColumnStart: skip + 1 } : undefined} onClick={() => change(place(giving, step.date))}>
              {step.label}
            </button>
          ))}
        </div>
      ))}
      {!at && !after && (
        <button type="button" className={styles.earlier} onClick={() => setPage(page + 1)}>earlier than that</button>
      )}

      {/* After the answers: nobody has to decide this before they have said when. */}
      <div className={styles.shape} role="group" aria-label="moment or stretch">
        <button type="button" aria-pressed={!stretch} onClick={() => change(reshape(giving, false, context))}>a moment</button>
        <button type="button" aria-pressed={stretch} onClick={() => change(reshape(giving, true, context))}>a stretch of time</button>
      </div>
    </div>
  );
}

function endWords(timing: EntryTiming, side: Side, locale: string): string {
  const end = timing[side];
  if (end === "ongoing") return "still going";
  if (end === "unknown" || end === null) return "not sure";
  return formatGiven(end, locale);
}

