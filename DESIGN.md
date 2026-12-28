# Kairoscope: design notes

This document explains the choices in `index.html` and what each one is for. Read it before changing the visualization. The code says what happens. This file says why.

Lineage: the concept and the etymology text come from Alex's 2025 iOS attempts (`~/dev/kairoscope` and `~/dev/kairoscope-2.0`, see `kairoscope-2.0/docs/PRD.md`). This web build was made 2026-08-29 so the idea could be shown and touched without Xcode. The refinements below came from an interactive session with Alex that same morning.

## The idea

A kairoscope is an instrument for observing the lived moment. Kairos is the Greek word for the moment as lived, opposed to chronos, time as measured. The screen shows the machinery of chronos (ticks, scales, labels) flowing through a single fixed point of kairos (a gold dot, the present). The instrument's whole job is that contrast.

## The metaphor's laws

These are content rules, not styling. Breaking one breaks the meaning, and each earlier draft that broke one read as wrong to Alex within seconds.

1. **The dot is the present, and it lives on the timeline, not on the screen.** Scrubbing moves your gaze, never the present. Scroll into the past and the dot slides off the right edge and keeps existing there. An earlier draft kept the dot glued to screen center as a cursor. Alex's correction: "when you go back you arent really reversing time, youre just looking backward."
2. **Only the past is drawn.** The horizontal baseline exists to the left of the dot only. Ticks approach from the right as free-floating marks, pass through the dot, and leave the drawn line behind them. The dot is the pen. The future has no line under it.
3. **The present does not alter what passes through it.** Ticks and labels keep full strength through the dot. An early draft dimmed them near the anchor and it read as a rendering bug.

## Design sensibility

The register is contemplative: a dark room, one gold instrument, nothing asking for attention. Every choice below serves calm.

- **Color.** Warm near-black ground (#050403), champagne gold ticks (#E8C56A), brighter gold for the dot and emphasis (#FFD780), muted gold for labels (#9C8A5E), and a dim tone for hints (#3A3020). Single theme on purpose. The page commits to its own visual world, so there is no light mode and no theme media query.
- **Type.** Cormorant Garamond for the wordmark and the intro (the timeless, bookish voice), Jost for labels and controls (quiet geometric utility). The intro's definition prose sits at the face's light weight in the muted label gold; only headwords are semibold and bright. When Alex asked for "thinner" text that was already at minimum weight, the answer was lowering color contrast, not weight.
- **Motion.** Everything eases. The dot breathes (a 4 percent pulse). Returning to the present glides rather than snaps. Nothing blinks or bounces.
- **The clock caption floors at whole seconds** at every zoom. Milliseconds whizzing by in a readout read as stress, not flow. The sub-second detail lives in the ruler's tick labels, where it is scale information rather than an ambient counter.
- **The glow around the dot is faint** (radius about 1.4x the old ring size, peak alpha 0.10). It marks warmth, not a spotlight. There is no circle around the dot; there was one, and it was clutter.
- **The ruler sits close.** In the 2026-08-29 morning polish session Alex said the first build's timeline "feels a bit far away," so the whole instrument gained roughly 15–20% presence. Later the same morning he asked for one more step of the same ("a bit too small... a little closer to the observer"), landing at: top-tier ticks ~65px, 15px labels, dot radius 6, glow to match, tick strokes 1.8/1.15px. Both times the calibration was a modest step, never a jump. If it ever feels far away again, scale everything together, not one element.
- **Words are restrained.** The final definition card writes "kairoscope" lowercase and italic, styled exactly like the Greek roots before it. Lowercase reads as an established word rather than a product name. The capital-K "Kairoscope" appears only in the wordmark, where being a title is the point.

## The intro

Four dissolving cards on black, then the instrument fades in already running. Sequence: the syllable-dotted headword card (holds about 1.3s), then one card per root, then the assembled definition (each holds 2.2 to 2.5s after fully forming). Tap or click anywhere to advance; the first tap dissolves the current card, so an impatient viewer flips through in a few taps.

Rhythm rule: the bold headword fades in first and sits alone for 1.0s, then the definition blooms in slowly over 2.2s. The mind lands on the word, then receives its meaning. (The linger was 0.7s originally; Alex lengthened it in the morning polish session and took 0.3s off each definition card's hold, now 2.2/1.9/2.2s, so the total runtime stayed put.) Cards dissolve out as one piece, because a staggered exit reads as the sentence decomposing. The full run is about 23 seconds; Alex tuned the holds down from an earlier 28 because "as a user i start to feel a little impatient."

The intro is the only place the etymology appears. The main screen does not repeat it. The instrument explains itself once and gets out of the way.

## The main screen

*This describes the prototype's screen. The app adds the few controls VISION.md's Core needs (adding something, signing in, turning history off), as few and as quiet as they can be. The laws, colors, type, motion, and sound stand. Hints name touch gestures, since the app is for a phone.*

Top to bottom: wordmark, then the moment caption directly under it (the nameplate over the dial), the stream across the vertical center, and one guidance row at the bottom. Nothing else.

The guidance row always shows the one useful next action, never two things at once:

- At the present: "Pinch or scroll to zoom · drag to travel".
- Away from the present (more than 30px of offset): "double-click to return to the present moment", as quiet underlined text, not a filled button. Double-click or double-tap anywhere works; the text is also clickable.

The row never teaches the return gesture while you are at the present, because you do not need it there.

## The tick system

Continuous zoom from about 16 milliseconds across the screen to about 3,000 years. One state variable, `secPerPx`, drives everything.

Travel stops at 250,000 years either side of 1970 (`DATE_REACH`), measured to the screen's edge, so the caption tops out near 248,500 years from today. JavaScript's Date ends at about 273,000 years from 1970, and past that edge the date formatters throw and the animation loop dies (found 2026-10-19 by dragging at full zoom-out). This is a guard in the prototype, not a design choice. The app has its own year arithmetic (`src/core/time`), so its line has no such stop and runs to the Big Bang.

- **Tiers.** A ladder of intervals (`UNIFORM` for fixed spans up to a week, plus calendar-aligned month, year, decade, century, millennium tiers). A tier is live when its pixel spacing sits between the cull floor (7px) and a generous ceiling (40,000px). The ceiling is high so a lone landmark tick, such as the single year boundary visible at a month zoom, survives until genuinely off-screen.
- **Fade, not pop.** A tier's opacity ramps from 0 at 7px spacing to 1 at 20px, so tick ranks emerge and dissolve smoothly while zooming.
- **Height encodes rank.** Taller means a larger unit. Height comes from the tier's index among currently live tiers.
- **Calendar honesty.** Sub-day intervals align to local midnight so hour ticks land on real clock hours. Month, year, decade, century, and millennium ticks come from real Date arithmetic, not fixed spans, so a month tick is the actual first of the month. Years at or before year 1 label as BC.
- **Occupancy suppression.** Tiers draw largest first. A smaller tier's tick landing within about 4px of an already-drawn larger tick is skipped. This exists because the tiers do not all nest (a week is not a whole number of months, the 3-day grid drifts against the week grid), and near-coincident tall ticks smudge into doubles. A suppressed tick that carries a label still draws its label, so midnight stays named under the day tick. Same-tier neighbors never suppress each other.
- **One label row.** All tick labels sit on a single baseline computed each frame from the tallest live tick. Per-tier label heights let tall ticks stab through neighboring labels; the shared row is the fix.
- **Label tier.** Exactly one tier gets labels: the densest tier with at least 86px spacing. Its ticks draw in the brighter gold.

The app's ruler (`src/core/time`) keeps all of this and differs in seven ways:

- **The ladder goes on** past millennia, by tens, to 10 billion years. The new tiers rank above the old ones once they are live, so from about a century across a phone screen outward, millennium ticks are shorter than the prototype drew them.
- **Deep years.** Tiers up to 100,000 years count in BC ("100,000 BC"). From a million years up they read "66 million", "65.999 million", and "in 2 million", single years read "65,999,900", and the tick at the present reads "now". The caption says "years ago". Where even that has no room for two, the words around the number go, and at a few zooms a number of billions takes a fourth decimal ("4.5405 billion") or gives only its last six digits ("…890,400"), which never come twice on a screen. Long labels keep only every second, fifth, or tenth tick's label, so they never touch. Only the widest view has room for "10 billion years ago", which always keeps its label, because it gives that view its scale.
- **Two labels can always be read** *(to judge)*, on a phone 390 px wide, at every zoom and place but a few narrow ones just after the Big Bang, where the second runs partly off the edge. The label tier's own ticks can be most of a screen apart, and then the prototype showed one label or none. There, a smaller tier labels its rounder ticks instead: the even years, every fifth, the quarters of a year. No tick changes its height, strength, or color for it, and the row is as strong as the label tier's. Where two labels already had a sure place, nothing changed. It goes by the zoom and not by what is on the screen, so a drag does not make labels come and go, except in the rare place where the words grow longer on the way, such as from "9000 BC" to "10,000 BC". The line opens at such a zoom: it used to say the time every 5 seconds, about one label on the screen, and now says it every 2. Where the Big Bang is on the screen it is one of the two.
- **BC ticks stand on round BC years.** The prototype's stood a year off, on 1001 BC. The tick between the two sides reads "1 BC".
- **Days and weeks start at local midnight,** and clock ticks use the offset in force at their own date.
- **Labels slide off the edge** of the screen instead of vanishing when their tick crosses it, and fade as they go, so no stray piece of a word is left.
- **Near the Big Bang the ruler counts forward from it** ("500,000 years", "3 minutes", "day 12"), and so does the caption ("380,000 years after the Big Bang"). How long ago it was is uncertain by 20 million years. How long after it things happened is known far better. This holds within the first 1.25 billion years, once less than about 4 billion years are on a phone's screen. Where the two ways of counting meet, one ruler fades out and the other fades in (`since.ts`).

## Where the app's line differs

The app (`/app`, `src/app/app/line`) carries over the prototype's drawing, sound, intro, and gestures. It differs in these ways. The ones marked *to judge* are the crew's first answers, waiting for Alex's hands and eyes.

- **The whole of time.** The widest zoom fits the Big Bang between the left edge and the dot, on any screen. When a pinch ends all the way out, the present glides to the middle, so all of time is in view. Travel stops with the Big Bang in the middle of the screen, and as far ahead of the present as the Big Bang is behind it.
- **The beginning** *(to judge)* has its own section below.
- **The line glides on** when a drag or a pinch lifts while still moving, and settles in about a second. The prototype stops dead. Settled: Alex, 2026-12-27, "this is a nice touch". One constant, `GLIDE_MS` in `instrument.ts`, turns it off. It is off when the phone asks for reduced motion.
- **A pinch holds what is under the fingers,** so two fingers also drag. The prototype only zoomed. The one exception is a pinch that means the light at the beginning (below).
- **A double-tap is two taps.** Two quick swipes no longer count as one. A tap never stops a return, only a drag or a pinch does.
- **The return takes the same time at any frame rate.** The prototype's took twice as long on a phone in Low Power Mode.
- **From very far, the return is a journey** *(to judge)*. More than 100,000 px from the present, the glide would be seconds of blank line. So the gaze draws out until both ends are in view, crosses, and closes in on the dot, in 1.5 to 4 seconds. From the first second that is all of time, with the light on one side and the dot on the other. It arrives as closely as one was looking, and never closer than one second every 60 px, where the line opens, so one comes home to a clock. Nearer than that the return is the glide Alex tuned, unchanged. `journey.ts` in `src/core/view` holds the numbers.
- **When the phone asks for reduced motion, the return eases in place:** the line fades out where it was, and in at the present.
- **The hints name touch only:** "Pinch to zoom", "drag to travel", and "double-tap to return to the present moment", which sits on two even lines.
- **The intro plays once on each device.** After that the line fades in from black. Sound still needs a first touch, and swells in from it.
- **Muting is remembered** on the device.
- **The caption names the year** when you are zoomed in on another one: "Dec 21, 1226 at 4:02 PM". The prototype leaves it out there, and any past reads as this year. A million years off or more it never names a day or a year, however close one looks: "11.145 billion years ago". Nobody knows them that well.
- **Signing in and out** is small text at the top left, across from the sound, and its messages appear under the caption, below the name of the time in view. The bottom left corner is for adding something.
- **Controls look the same and take a touch 44 px wide or more.**

## The beginning

Alex on the first version, a haze over the far end (2026-12-27): "It doesn't look quite fitting going to haze," and "make it more of an indication that it's the Big Bang. Or that it's like the birth of the universe in whatever form it happened." This is the answer to that, and it waits for his eyes *(to judge)*.

**Time opens from a point.** At the Big Bang there is a hair of white light, and everything there is widens out from it to the right. Its height grows with the square root of the distance, so the shape is the same at every zoom, from all of time to the first second. No tick is taller than what has opened. **Left of it there is nothing:** no light, no line, no ticks. Time starts there, so the edge is exact.

**What is inside is what happened,** each part at its true time, so zooming in reveals it:

| After the Big Bang | What you see |
|---|---|
| the first seconds | the brightest fog, nearly white |
| to about 380,000 years | the same fog, billowing and cooling from pale to deep gold. No light could cross it. |
| about 380,000 years | a bright torn wall where the fog ends. This is the oldest light there is. |
| to about 5 million years | that first light, dim, clear, and even, sinking through amber into the dark |
| to about 100 million years | the long dark: only the ruler |
| from 100 million years on | the first stars, a few at first, then small galaxies. They thin out by 3 billion years, and the ruler goes on alone. |

- **The fog is the veil.** VISION.md says the line fades into a veil of uncertainty. The line is lost in the fog because nothing from before the wall can ever be seen by its own light. The veil now stands where it truly is.
- **The glow at the point is sized in px,** like the dot's, and not in time. In the widest view the whole story above is 40 px wide, and the glow and the first stars make it read as a birth. It has no pulse and it is smaller than the dot, which stays the one thing that is alive.
- **The colors are the line's own:** gold, amber, and a warm white. The oldest light really was a warm glow, at 3000 K. The fog stays dim enough to read over, and words and ticks over it go pale so they stay readable.
- **The fog moves with time.** Drag, and it goes with the ruler. Zoom, and it grows. Left alone it churns slowly, and it is still when the phone asks for reduced motion. Everywhere else the light is worked out once and rests. When something leaves the fog in one frame, its light fades out over about half a second. On the journey home from very far (above) the fog is smooth, because the clouds of every power of ten would flash past.
- **Here the gaze rests on a time.** Elsewhere the past flows by as you look back. Near the beginning that would carry the first second off the screen in a second, so where the ruler counts from the Big Bang, the view holds still (`rest` in `src/core/view`).
- **A pinch that starts near the light holds on to it** *(to judge)*. In the widest view the light is 28 px from the edge, and two fingers cannot close around it, so an ordinary pinch would push it off the screen. Near is within 44 px of the light, a touch's width. While the whole first billion years is narrower than a touch, it is within 44 px of the closest that fingers get to the edge, about 60 px. Left of the light it is always near, since nothing else is there. As the fingers open, the light eases in to stand between them, a quarter to half of the way across. It moves only as they do. Which it is gets decided when the second finger lands, so a pinch never changes its mind, and a pinch on the first galaxies goes to the galaxies as soon as they stand a touch away. Every other pinch is as it was (`light.ts` in `src/core/view`).
- **A line in italics under the caption names the time in view:** "the long dark, before any star", "a glowing fog no light can cross". It says what that time was like, and history below the ruler says what happened then, so the two never repeat each other. It appears only within the first billion years, and fades out between one name and the next. The figures and names are in `src/core/beginning`, with their sources.
- **Something happens at almost every zoom.** History has moments from the first protons, about a hundred-thousandth of a second in, to the first billion years, spread so that zooming in on the light keeps meeting one more. Each is dated by how long after the Big Bang it was, as loosely as that is known, and says so when opened: "about 380,000 years after the Big Bang". One stands apart only once it is 8 px from the light. Before that it is as good as the Big Bang, and stays away. The protons, the hearts of hydrogen atoms, are too early for that at any zoom, so they stand beside the light over the last stretch.
- **A finger there means what it covers.** Where the ruler counts from the Big Bang, holding the line stores the stretch under the finger, down to the millisecond, so what a person places stands right above what happened then. Its words are kept with it, so they come from the stretch that is stored: the nearest tick a finger can tell apart, in one unit where that is close enough and in more where it is not ("2 years", "1 hour 30 minutes", "0.005 seconds"). Too close to the light to tell from it, they say "up to 1 hour".
- **What is only a guess is not placed on the line.** A burst of growth before the first instant (inflation) is in the Big Bang's own words, with "perhaps".
- **It keeps to about the middle half of the screen's height,** leaving room for entries and history above and below.
- **The other answer** is at `/app?beginning=edge`: time starts as a wall of light the height of the instrument, like a door ajar or the edge of a sunrise. It is more dramatic up close, and says "edge" where the opening says "birth". Once Alex picks, delete the `Shape` type in `beginning.ts` and what it switches.

A third take bent the ticks into arcs around the Big Bang. It was dropped because it bent the tick at the present too, and the ruler should not change near what it measures.

## What is on the line

How entries and history look and answer a finger in the app. All of it is the crew's first answer, *to judge*. Where things go is worked out in `src/core/layout`, whose header explains the rules and whose `tuning.ts` holds the numbers. The colors and strengths are in `draw-things.ts`.

- **Yours above, the world's below.** A person's own entries stand above the ruler: shapes in the dot's gold (#FFD780), names in champagne gold (#E8C56A), 13px Jost. History stands below the ruler's labels in their muted gold (#9C8A5E), smaller and thinner.
- **An event is a small dot, and a span is a thin line.** A loose date is never an edge: a loose event is a soft stretch, strongest in the middle, and a span's vague end fades out. A span still being lived runs into the dot. Nothing is drawn to the right of the dot.
- **A number stands for entries there is no room for,** at their place on the line. One alone is a plain dot. Tapping a number goes closer until what it holds comes apart. Where no zoom would part them, it lists them. Zoomed out until a whole life is one number, a short gold stretch under it shows how much of the line that life is.
- **Zoomed out, a life reads as its chapters.** With about 20 years or more across the phone, long stretches come before moments in every lane, the longest first, so nearly all of the ten longest show, most by name. The moments wait in the numbers. Closer in, moments get room again, one lane after another, and the top lane is theirs first. What is still going keeps to the lower three unless a higher lane is free, and stretches that are over may stand higher, among the moments of their time.
- **"and 3 more"**, in muted gold above the rest, counts what belongs at this zoom and has no lane left. When it is only one, it gives its name: "and The studio". Tapping it opens them. What you are far inside of, at least three screens wide, leaves without a word, and comes back as you zoom out.
- **A loose moment gives way** once it is wider than the screen and something else needs its lane, and leaves at twice the screen's width. "Around 2021" is a bar from edge to edge by then, and says nothing about when. Something dated to the day stays.
- **Opening something lights its place on the line.** The rest dims, its stretch of time glows on the line itself, and its words come up under the ruler where history was, in the intro's voice: the name in bold gold, then when, then the words in the light face. There is no box. Tapping anywhere closes it, and the guidance row says so. Under a person's own things stand their photos, and "change" and "delete" as quiet words. The line still moves under the fingers, and closes it by carrying it off the screen.
- **When** reads exactly as loosely as it was given, or in the person's own words. A span still going is "since August 2017". An end nobody knows is left out: "from 2007", "until 1999". A clock time from another time zone says so, since the ruler beside it is in the phone's own: "3:32 PM, Auckland time", or "3:32 PM, 19 hours ahead of here" when only the offset is known, as in most photos.
- **Long words scroll up over the line,** and the line makes way for them.
- **A touched thing glows at once.** It opens a moment later, once it is clear that no second tap is coming. A tap that catches a moving line opens nothing. When a tap could mean two things about equally near, both light up and their names are listed to choose from.
- **Everything eases.** When entries change, the ones that stay slide to their new lanes and the others fade. Only signing out is sudden: that person's entries are gone at once.
- **At the beginning** the light is the Big Bang's own mark, so it has a name under it, at every zoom, and no dot or stretch. How long ago it was is uncertain by 20 million years, but the line starts there, so the name stays with the light. A vague date that reaches back past the start of time is drawn from the start on. Names over the light go pale, like the ruler's.
- **History is turned off and on** by a small ringed planet above the "?", drawn like the sound icon and struck through when off. It says "history off" beside itself for a moment, because at the closest zooms there is no history to see leave. It is remembered on the device.
- **The first hint is "Pinch to see all of time"** until this device has shown some history once. The line opens at one second, where nothing shows that the past is full. After that it is "Pinch to zoom". The first hint is in the muted label gold and not the dim hint tone, so that a newcomer can read it.

## Adding something

How a person puts their life on the line. All of it is the crew's first answer, *to judge*. How dates are read, stepped through, and pointed at is in `src/core/when`, and the screen is in `src/app/app/add`.

- **Two ways in.** The "+" in the bottom left corner, a thin gold ring like the "?" and a little larger. And holding the line: after half a second the time under the finger lights up and the caption names it, sliding adjusts it, lifting adds there, and sliding well up or down lets it go. Half a second, a drag, a second finger, a moving line, or a finger on something that is there already never adds.
- **Until a finger has rested on the line once,** the second hint reads "hold the line to add there", for someone signed in who has seen the past.
- **The "+" always means just now,** wherever the person is looking, since holding the line covers "there". Settled by the crew, *to judge*. The other answer is the time in the middle of the screen: one line, `PLUS_ADDS_THERE` in `adding.tsx`.
- **Closing without keeping gives the view back,** as it was before. If the line was on its way somewhere, such as back to the present, it ends there.
- **How far you are zoomed in sets how exact a finger is:** the smallest unit at least 26 px wide, from a minute to billions of years. Long ago it is told in thousands of years. Near the Big Bang it says what the ruler says, such as "380,000 years after the Big Bang". Nothing can be put before it, or after now.
- **The instrument glides up and keeps running,** and what is being added stands under it in the voice of an opened thing: the name in bold gold, when, a few words, photos. There is no box, no label beside a field, and no filled button. The line shows where the answer falls, exactly as loosely as it was given, and moves only when that cannot be seen already. Touching it says when.
- **Saying when is one answer reached three ways.** Tapping steps down from a decade to an hour, and every step is an answer already, so a person stops where their memory does. Their own words do the same: "around 2009", "yesterday evening", "2003 to 2007", "in college". And so does a finger on the line. Nothing has to be filled in, and no date is made up.
- **Words that cannot be read are kept** and shown as they are. The person only shows about when. A year in them is used: "spring break 2008" is in 2008. "Before 1995" is no date, so the steps open at the 1990s and the person says. "Tomorrow" is answered with what the line holds: what has happened. Words for an end that is "still going" or not remembered go below, with the rest of what they wrote. Words that would be wrong later, such as "yesterday", become the date they meant.
- **A moment or a stretch of time** are two quiet words under the answers, so nobody has to choose before they have said when, and "2003 to 2007" picks the second by itself. Turning one into the other makes no date up: "the 90s" becomes "from the 90s", and turning back undoes it. An end can be "still going". It starts as "not sure", and "I don't remember" goes back to that.
- **When it is saved the instrument glides back,** and the thing rises from its place on the line to its lane, lit for a moment. Something from just now would be out of sight at the closest zooms, so the line draws back a little. What has no lane at this zoom opens instead.
- **A photo's date is offered and never used by itself.** It stands under "just now" in bright gold. A photo with no date says so, and where it will go. Photos chosen do not outlive the page, so what comes back after a reload says they have to be chosen again.
- **What cannot be taken back answers only a tap of its own.** What loses nothing stands where the finger already is, and for six tenths of a second the other fades in and does nothing (`deliberate.tsx`). So a double-tap on "close", "delete", or "delete photo" throws nothing away.
- **Deleting takes two taps.** The first is answered with what it means: "This erases it for good. Nobody can open it any more." It never says more than that about how soon storage forgets.
- **One quiet line above the "+"** says what is not on the line yet: photos on their way, one that was not added, or something typed and not kept, by name, and how many more there are. What was typed while the phone could not tell whose it is goes unnamed, and is shown only to whoever says that it is theirs. Tapping it goes there, wherever on the line that is.
- **Photos** stand in a row under the words, as small copies. When they do not all fit, the row fades where it goes on and says how many there are. One opened fills the screen, and only then does the full-size file load. One still on its way can be tapped and left out.

## Sound

Added in the 2026-08-29 morning polish session, restoring a feature Alex loved from the original iOS app. Every parameter below was tuned by his ear across five listening rounds that session; change them only with him listening.

- **The tick is the present's heartbeat, not the ruler's.** One soft tick on every whole second, at every zoom level, always. Alex's ruling: "the tick sound should always tick seconds, regardless of zoom level. its just that they should remain synced when you zoom in and see them pass through the dot." Second boundaries land exactly on the drawn 1-second ticks, so the sync with ticks passing the dot falls out for free when zoomed in. An earlier design tied the sound to the densest drawn tier (slowing and silencing it as you zoomed out); Alex heard the resulting gaps as a bug, and the misread was conceptual: the sound belongs to kairos, not chronos.
- The tick is band-passed noise (1450 Hz center, Q 4.5, low-passed at 2300 Hz), a dull woody tap with a 14 ms attack, gone 82 ms after it begins, peak gain 0.213. On 2026-12-27 Alex compared nine sounds in the app's own place on the line and kept this one, with the attack shortened from 22 ms to 14 ms. The noise is the same every time the app opens, since each random draw is a slightly different and differently loud tick. One constant sound: an alternating tick-tock pitch existed and Alex rejected it. The hollow, tube-like quality of an early draft was the bandpass being too narrow (Q 8), fixed by widening, not by pitch alone.
- Web Audio synthesis in-file, no samples, so the artifact CSP never sees it. Browsers gate audio behind a first tap; the intro tap satisfies it.
- Silent until the intro has fully dissolved ("the ticking shouldnt start till the timeline actually appears"), then it swells in over 4 seconds. The same swell applies whenever ticking restarts, including unmute.
- The toggle is a thin-stroke gold speaker icon, upper right, in the muted label gold, brightening on hover; muting fades the waves out and a slash in. It began as dim "sound on/off" text bottom-right and Alex asked for the icon.

## The help overlay

Added 2026-08-29, later the same morning. A small "?" in a thin gold circle sits bottom right (mirroring the sound chip top right). It opens "Where does this go from here?", Alex's short text on the shape difference between a feed and the line, and where the instrument is headed: notes and photos dropped on the dot or placed back on the line, recurring marks, optional photo and calendar sync. The copy is Alex's, word for word; change it only at his direction.

Presentation follows the intro's register: Cormorant prose in the muted label gold, left-aligned at a ~30em measure, on a near-opaque scrim with the instrument still running beneath. Tap anywhere or press Escape to return ("tap anywhere to return" in the hint style is the only chrome). The document-level double-click-to-return gesture is suppressed while the overlay is open. This is the one place the product's future is described; the main screen still says nothing about it.

## What is deliberately absent

- A "N units across the screen" scale readout (existed, removed as noise).
- The etymology on the main screen (moved wholly into the intro).
- A visible ring around the present dot.
- A grab-hand or pointer-hand cursor. The canvas, intro, and help scrim use the plain arrow (Alex, 2026-09-22: the hand looked "cheap and weird"). Only the small chips keep `pointer`, since they are buttons.
- Sub-second digits in the moment caption.
- Any second accent color, filled buttons, or persistent chrome beyond the four elements listed above.

When adding anything, the bar is: does it serve observing the moment, or does it serve the interface? The second kind loses.

## Practical notes

- These notes describe the prototype in `index.html`. The full app keeps the design and not the one-file shape.
- Single self-contained file. Fonts come from Google Fonts (the one external host the Claude artifact CSP allows); everything else is inline. Canvas 2D, one `requestAnimationFrame` loop, no libraries.
- Canonical home since 2026-09-22: this repo, deployed at https://kairoscope.alexhagemeister.dev. The original Claude artifact (https://claude.ai/artifact/FN6fMXDwoAzztx2bhsGXnG) is a mirror.
- Local run: open the file, or serve the folder with any static server. No build step.
