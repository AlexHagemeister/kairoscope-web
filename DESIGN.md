# Kairoscope: design

How Kairoscope looks, sounds, and moves, and why. The screens in `src/app` will be thrown away when the native app comes. This file and `src/core` are what it inherits, so together they have to be enough to build the same thing.

**Every behavior is marked.**

- *Settled* means Alex ruled on it, on the date given. Changing it is his call. What came from the prototype, `index.html`, he tuned by eye and ear in an interactive session on 2026-08-29.
- *To judge* means it is the crew's first answer. The other answer stands beside it. When Alex picks, mark it *settled* with the date and delete the other answer.
- *Kept for now* means Alex was shown both answers and left ours in place, on the date given, until something bothers him in use. The other answer stays written down.

Where the rules live in `src/core`, this file says what they are for and names the module. The numbers are in [Values](#values) at the end. Sizes are in px on a phone 390 wide and 844 tall, where the screen's size matters. Where this file is silent about something the prototype has, the prototype decides. The files it names in `src/app` go when the screens do.

## The idea

A kairoscope is an instrument for observing the lived moment. Kairos is the Greek word for the moment as lived, opposed to chronos, time as measured. The screen shows the machinery of chronos (ticks, scales, labels) flowing through a single point of kairos (a gold dot, the present). The instrument's whole job is that contrast.

## The metaphor's laws

*Settled (Alex, 2026-08-29).* These are content, not styling. Each early draft that broke one read as wrong to Alex within seconds.

1. **The dot is the present, and it lives on the timeline, not on the screen.** Travel moves your gaze, never the present. Go into the past and the dot slides off the right edge and keeps existing there. An early draft kept the dot at the middle of the screen as a cursor. Alex's correction: "when you go back you arent really reversing time, youre just looking backward."
2. **Only the past is drawn.** The line exists to the left of the dot only. Ticks come from the right as free-floating marks, pass through the dot, and leave the drawn line behind them. The dot is the pen.
3. **The present does not alter what passes through it.** Ticks and labels keep full strength through the dot. An early draft dimmed them there, and it read as a rendering bug.

## Design sensibility

*Settled (Alex, 2026-08-29).* The register is contemplative: a dark room, one gold instrument, nothing asking for attention. Every choice serves calm.

- **Color.** Warm near-black ground, champagne gold ticks, a brighter gold for the dot and emphasis, muted gold for labels, and a dim tone for hints. One dark theme on purpose, and no light mode.
- **Type.** Cormorant Garamond for the wordmark and the intro (the timeless, bookish voice), Jost for labels and controls (quiet geometric utility). Prose is in the light weight and the muted gold. Only headwords are semibold and brighter. When Alex asked for "thinner" text that was already at minimum weight, the answer was lowering color contrast, not weight.
- **Motion.** Everything eases. The dot breathes. Nothing blinks or bounces.
- **The caption is never finer than whole seconds.** Milliseconds whizzing by in a readout read as stress, not flow. They live in the ruler's labels, where they are scale and not a counter.
- **The glow around the dot is faint.** It marks warmth, not a spotlight. There was a circle around the dot, and it was clutter.
- **The ruler sits close.** Alex said the first build's timeline "feels a bit far away," and later that it was still "a bit too small... a little closer to the observer". Both times the answer was a modest step, 15 to 20 percent the first time. If it ever feels far away again, scale everything together, not one element.
- **Words are restrained.** The last intro card writes "kairoscope" lowercase and italic, like the Greek roots before it, because lowercase reads as an established word and not a product name. On the instrument, the capital K belongs to the wordmark.

## The intro

*Settled (Alex, 2026-08-29).* Four cards dissolve on black, then the instrument fades in already running. The words are Alex's and change only at his direction:

1. **kai·ro·scope (n.)**
2. ***kairos*:** the opportune, lived moment; distinguished from *chronos*, quantitative clock time.
3. ***-scope*:** from *skopein*, to look at, to observe.
4. ***kairoscope*:** an instrument for observing the lived moment.

- **The word, then its meaning.** The headword fades in over 1 s and sits alone. The definition begins to bloom in 1.0 s after the word began, over 2.2 s. Alex lengthened that wait from 0.7 s and took 0.3 s off each definition's hold, so that the whole stayed as long.
- **Holds, once everything is on the screen:** 1.3, 2.2, 1.9, and 2.2 s. The whole runs about 23 seconds. Alex cut it from 28 because "as a user i start to feel a little impatient."
- **A card dissolves in one piece,** over 1 s, and the next begins 0.25 s later. A staggered exit reads as the sentence decomposing.
- **A tap anywhere moves on.** One dissolves the card, and one during the dissolve brings the next. After the last, the black lifts over 1.6 s, and everything on the screen shows through it together.
- **The etymology appears only here.** The instrument explains itself once and gets out of the way.
- **It plays once on each device** *(to judge; the other answer: every time, as in the prototype)*. After that the black simply lifts. Skipping to the end counts as seen, and leaving halfway does not.

## The main screen

From top to bottom: the wordmark, the caption right under it (the nameplate over the dial), the stream across the exact middle, and one guidance row at the bottom. Held sideways that row stands elsewhere, see below. That much is *settled (Alex, 2026-08-29)*, and so is the sound control at the top right. The "?" was settled at the bottom right too, until Alex gave that corner to the "+" (2026-12-29, below). The app adds only the controls that VISION.md's Core needs, each as quiet as these. They are marked one by one.

- **It opens on the present,** at the middle of the screen, with one second every 60 px. *Settled (Alex, 2026-08-29).*
- **The caption tells the time in the middle of the screen.** Up close "Sunday 11:00:03 PM", from 40 s a px "Sun, December 27 at 11:00 PM", and from 20,000 s a px "December 27, 2026". `caption` in `src/core/time` writes it. *Settled (Alex, 2026-08-29).*
- **The caption names the year when you are close in on another one:** "Dec 21, 1226 at 4:02 PM" *(to judge; the other answer: no year, as in the prototype, where any past reads as this year)*.
- **A million years off or more, the caption never names a day or a year,** however close one looks: "11.145 billion years ago" *(to judge; the other answer: a year and a clock time, which nobody knows)*.
- **The guidance row helps with one thing at a time.** At the present it says how to move. More than 30 px away it says how to return, as quiet underlined text and not a filled button. The text can be tapped. It never teaches the return where you do not need it. *Settled (Alex, 2026-08-29).*
- **Held sideways, the guidance row stands beside the caption,** at the right, in two short lines, and takes no room from what is on the line. *Alex, 2026-12-29:* "if I turn my phone into landscape mode, the photos go away and are hidden. But especially for doing actual, like, exploration of the timeline, it is much easier in landscape mode. I think the issue is that the placement of the like instructions to control it like take up space that the photos otherwise would." Where it stands is *to judge; the other answer: no hints there, and only the way back and "close"*. The words keep their size and spacing there, and are set closer only on screens under 844 wide, where they would run into the longest caption. Sideways is a screen up to 440 px tall.
- **Its words name touch only:** "Slide up or down to zoom" over "drag sideways to travel", and "double-tap to return" over "to the present moment" *(to judge; the other answer: the prototype's "Pinch or scroll to zoom" and "double-click to return to the present moment")*. The row names the slide and not the pinch, because people try a pinch without being told *(to judge; the other answer: "Pinch to zoom")*.
- **The first hint is "Pinch to see all of time"** until this device has shown some history once *(kept for now, Alex, 2026-12-28; the other answer: an opening that zooms out by itself)*. The line opens at one second, where nothing shows that the past is full. Until then both lines of the row are in the label gold and not the dim tone, so that a newcomer can read them.
- **The second hint is "hold the line to add there"** for someone signed in who has seen some history, until a finger has added that way once *(to judge; the other answer: always "drag sideways to travel")*.
- **Signing in and out** is small underlined text at the top left, across from the sound *(to judge; the other answer: out of sight, behind the "?")*. What it has to say appears under the caption, below the name of the time in view. What has happened, such as "Signed out.", leaves by itself after 8 s, and what is still true, such as "Could not reach your entries", stays *(to judge; the other answer: both stay)*. Any history that would stand behind those words fades out while they are there, and so do the ruler's labels on the few screens where two lines reach that far down.
- **The "+"** for adding something is in the bottom right corner. *Settled: Alex, 2026-12-29:* "the + button should be on the bottom right not the left, so its easier for your thumb to reach." It is a thin gold ring like the "?", a little larger *(to judge; the other answer: no button, and only holding the line)*. The "?" has the bottom left corner in exchange, as far in as it was on the right *(to judge; the other answer: at the top, with the sound and the planet)*. A second tap in the same moment opens nothing that has come to stand under the "+". Signed out, it is there too, and answers "Sign in to put your own life on the line."
- **History is turned off and on by a small ringed planet under the sound control,** drawn like it and struck through when off *(to judge; the other answers: above the "?" as before, a word, or a line in the "?" text)*. It is on history's side of the line, and the thumb's part of the screen is left to a person's own things. It says "history off" under itself for 2.5 s, because up close no history leaves the screen to show it. The device remembers.
- **Every control takes a touch at least 44 px wide,** larger than what is drawn *(to judge; the other answer: the prototype's smaller areas)*.

## Moving

One number, the seconds in a px, is the zoom. The gaze is how far the middle of the screen is from now. `src/core/view` holds both, with every way of changing them.

- **Drag to travel, pinch to zoom, double-tap anywhere to return.** *Settled (Alex, 2026-08-29).*
- **One finger sliding up or down zooms too,** beside the pinch, which stays as it is. Alex's direction, 2026-12-28: "That way you can hold your phone with one [hand] and use your thumb to scroll in and out and navigate around the timeline. You might actually feel better than pinch and zoom too." How it does so is `thumb.ts` in `src/core/view`, and is marked one by one:
  - **Up is out, and down is in,** like pushing the line away and drawing it close *(to judge; the other answer is at `/app?up=in`)*.
  - **The first 20 px decide,** and what is unclear is travel. Clearly up or down is a zoom, for as long as the finger is down. A thumb moves in arcs, so neither one ever adds a little of the other. The line follows a drag from the first px, and gives those few px back when it turns out to be a slide *(to judge; the other answer: both at once, so that a finger moving at a slant does some of each)*.
  - **An arc that sets out steeply is still travel.** A thumb pulled in from the far side of the screen starts up and bends sideways. When a zoom bends sideways within its first 140 px, the zoom is given back and the line has gone the whole way the finger did *(to judge; the other answer: it stays a zoom)*.
  - **To go on the other way without lifting,** the thumb stops for a moment and sets out clearly that way *(to judge; the other answers: only lifting changes it, or any sharp turn does, but the end of a long sweep is one)*.
  - **The middle of the screen holds still,** since the caption tells its time and a thumb rests at one side. While the present is within 30 px of the middle, the dot holds still instead, so home stays home *(to judge; the other answer: what is under the thumb holds still, as in a pinch)*. The light holds still when it stands at the middle or up to 44 px left of it, and comes to the middle.
  - **Slow is precise, and a sweep goes far.** From the opening zoom, sweeps of 300 px that lift while moving reach a year across the phone in about two, a life of 80 years in two or three, and all of time in five or six. Moved slowly, a finger's width of 44 px zooms by a factor of less than 1.5 *(to judge; the other answer: one speed, so that the same way back always undoes it)*.
  - **It glides on, for less long than a pinch,** so that a flick adds about half of what the slide itself did *(to judge; the other answer: as long as a pinch, which carries a flick thousands of times further than the finger went)*. And all the way out it brings the present to the middle like one *(to judge, with the pinch's)*.
  - **What the phone takes was not meant.** A slide that starts within 34 px of the top or bottom of the screen only drags, and a slide the phone takes away puts the view back *(to judge; the other answer: it zooms until it is taken)*.
  - **Words that scroll come first.** From the top of an opened thing's words on down, a slide does not zoom when they are too long for their room *(to judge; the other answer: beside the words it zooms)*.
- **A drag that lifts while still moving glides on,** and settles in about a second. The prototype stopped dead. *Settled: Alex, 2026-12-27, "yes this is a nice touch".* The speed is the finger's average over its last 80 ms.
- **A pinch glides on too** *(to judge; the other answer: it stops with the fingers)*.
- **A pinch holds the time between the fingers under them,** so two fingers also drag *(to judge; the other answer: two fingers only zoom, or the dot holds still while it is near the middle)*. A pinch near the light at the beginning is different, below.
- **The widest zoom fits all of time** between the left edge and a dot in the middle, on any screen *(to judge; the other answer: a little wider, with more room on the left to get two fingers around the light)*.
- **A pinch that ends all the way out brings the present to the middle,** the way a return does *(to judge; the other answer: everything stays where the fingers left it, and part of time may be off the screen)*. A wobble does not count, only a pinch of a seventh or more.
- **Travel stops** with the Big Bang in the middle of the screen, and as far ahead of the present as the Big Bang is behind it *(to judge; the other answer: stop ahead at the present, since nothing is there)*.
- **Looking back, the past keeps flowing by,** as in the prototype: the gaze is so long ago, not a date *(to judge; the other answer: the view holds still on a date, as it does near the Big Bang)*.
- **The return glides,** quickly and then slowly, closing 12 percent of the distance every sixtieth of a second. It keeps the zoom. *Settled (Alex, 2026-08-29).*
- **The return takes the same time at any frame rate** *(to judge; the other answer: the prototype's, which took twice as long on a phone in Low Power Mode)*.
- **From very far, the return is a journey** *(kept for now, Alex, 2026-12-28; the other answer: the plain glide, which is seconds of blank line from there)*. More than 100,000 px from the present, the gaze draws out until both ends are in view, crosses, and closes in on the dot, in 1.4 to 3.4 seconds. From near the Big Bang that shows all of time on the way. It arrives as closely as one was looking, and never closer than the line opens at, so one comes home to a clock.
- **A tap never stops a return.** Only a drag or a pinch does *(to judge; the other answer: any touch does, as in the prototype, where the second tap on the return text stopped it short)*.
- **A drag or slide can begin on the return text,** which stands where a thumb rests. A tap there still returns *(to judge; the other answer: the text takes the touch)*.
- **Two quick swipes are not a double-tap,** whichever way they go *(to judge; the other answer: they are, as in the prototype)*.
- **A tap that catches a moving line only stops it,** and opens nothing *(to judge; the other answer: it opens what was passing)*.
- **When the phone asks for reduced motion,** nothing glides. The return fades the line out where it was and in at the present, and going to something is a jump *(to judge; the other answer: the same motion for everyone)*.
- **A scroll wheel zooms and travels,** unmentioned, for looking at it on a computer *(to judge; the other answer: touch only)*.

## The tick system

The ruler is `ticks` in `src/core/time`: a view in, and every tick's place, rank, strength, and label out. *Settled (Alex, 2026-08-29)*, up to the list of what the app changed:

- **Tiers.** A ladder of intervals. In seconds and minutes: 1, 5, 10, 50, 100, and 500 ms, then 1, 5, 15, and 30 s, then 1, 5, 15, and 30 min. Then 1, 3, 6, and 12 hours, a day, a week, a month, a year, and up by tens. A tier is live while its ticks are more than 7 and less than 40,000 px apart, on the screen or not. For that a month counts as 2,629,800 s and a year as 365.25 days. The upper limit is that high so that a lone landmark, like the one new year in a month's view, stays until it is off the screen.
- **Rank.** The live tiers in order of size, from 0 for the smallest to 1 for the largest, evenly spaced: the third of five has rank 0.5.
- **Height encodes rank.** A tick reaches 7 px above and below the line, plus its rank times 65. (On a screen under about 750 px tall, times 8.7 percent of the height.)
- **Strength.** A tier fades in evenly from 0 at 7 px apart to full at 20, so ranks emerge and dissolve while zooming. That is multiplied by 0.35 plus 0.65 times its rank, so small ticks are always fainter.
- **Label tier.** The densest tier whose ticks are at least 86 px apart sets the scale. Its ticks draw in the brighter gold, always, even where a smaller tier carries the labels (below).
- **One label row.** Every label sits centered over its tick on one baseline above the line, 13 px clear of the reach of the tallest live tick. *Settled for the app (Alex, 2026-12-29):* "I think it'd be good if the times and dates were on top of the line rather than below, to leave more room for your own stuff. Also just makes more sense." The prototype has them below, with the same clear space. The row is `labelBaseline` in `src/core/time`. Labels at each tier's own height let tall ticks stab through the words beside them. The row is as strong as the label tier's ticks.
- **What labels say,** in the phone's own style: "3.40s" with as many decimals as the tier needs, "11:00:02 PM", "10:45 PM", "6 am", "Mon 21", "Dec 27" for a week, "Jul", "2026", "1000 BC".
- **Calendar honesty.** Hour ticks land on real clock hours, a month tick is the first of the month, and a year tick is January 1.
- **Larger ticks win.** Tiers draw largest first, and a smaller tier's tick within about 4 px of a drawn one is left out. The tiers do not all nest (a week is no whole part of a month), and near-doubles smudge. A tick left out still draws its label, so midnight stays named under the day tick. Ticks of one tier never hide each other.

To check a build against: the opening screen has seven live tiers, from half a second to five minutes. The half seconds are 30 px apart, reach 7 px, at strength 0.35. The seconds are 60 px apart, reach 18, at 0.46. The fives are 300 px apart, reach 29, at 0.57, and they are the label tier, in bright gold. The labels stand 85 px above the line, on the even seconds.

What the app changed:

- **The ladder goes on past millennia,** by tens, to 10 billion years *(to judge; the other answer: millennia keep the prototype's height)*. The new tiers rank above the old ones as soon as they are live, so from about a century across a phone outward, millennium ticks are shorter than in the prototype.
- **Two labels can always be read** *(kept for now, Alex, 2026-12-28; the other answer: only the label tier's own, as in the prototype, where often one or none was on the screen)*. Where the label tier's ticks stand too far apart to be sure of two, a smaller tier labels its rounder ticks: the even years, every fifth, the quarters of a year. No tick changes for it. It goes by the zoom and not by what is on the screen, so labels do not come and go under a drag. **The opening screen is one of these zooms:** it says the time every 2 seconds, where the prototype said it every 5. Just after the Big Bang there are a few narrow places where the second runs partly off the edge. The Big Bang counts as one of the two when it is on the screen.
- **Deep years are numbers alone:** "66 million", "65.999 million", "65,999,900", and "in 2 million", with "now" at the present *(to judge; the other answer: "66 million years ago" on fewer ticks)*. The caption says "years ago". Up to 100,000 years they count in BC: "100,000 BC". Long labels thin out to every second, fifth, or tenth. Only the widest view has room for "10 billion years ago", which always stays, because it gives that view its scale.
- **Where whole billions do not fit twice,** a label takes a fourth decimal, "4.5405 billion", or at a few zooms gives only its last six digits, "…890,400" *(to judge; the other answer: one label there)*.
- **January says its year** where months stand in for years: "Oct", "2027", "Apr" *(to judge; the other answer: "Jan")*.
- **Close in, deep time still has hours and weekdays on its ticks** *(to judge; the other answer: none, since nobody knows them)*. They show the scale.
- **BC ticks stand on round BC years** *(to judge; the other answer: the prototype's, a year off, on 1001 BC)*. The tick between the two sides reads "1 BC".
- **Days and weeks start at local midnight,** and clock ticks use the offset of their own date *(to judge; the other answer: today's offset everywhere, as in the prototype, which is an hour off across a clock change)*. Weeks turn on Thursday, as in the prototype.
- **Labels slide off the edge of the screen** and fade as they go, gone once a bit under a quarter of the label is past it *(to judge; the other answer: they vanish when their tick crosses it)*.
- **Near the Big Bang the ruler and the caption count forward from it:** "500,000 years", "3 minutes", "day 12", and "380,000 years after the Big Bang" *(to judge; the other answer: "13.7866 billion years ago", which is uncertain by 20 million years)*. This holds within the first 1.25 billion years, once less than about 4 billion years are on a phone's screen. Where the two ways of counting meet, one ruler fades out, then the other fades in. There the ladder goes 1, 5, 10, 50, 100 in days and then in years, up to a billion, the label tier needs only 43 px, and it is never weaker than 0.8, because in the long dark the labels are all there is.

## The beginning

The first version was a haze over the far end. Alex, 2026-12-27: "It doesn't look quite fitting going to haze," and "make it more of an indication that it's the Big Bang. Or that it's like the birth of the universe in whatever form it happened." And: "There's a real opportunity here."

**A light at the start of time replaces the haze.** *Settled: Alex, 2026-12-27, "The new Big Bang is definitely better".* He said it of the whole, and before the pinch that holds the light and the physics moments were built. So the parts are marked one by one.

**Time opens from a point** *(to judge; the other answer is at `/app?beginning=edge`: time starts as a wall of light the height of the instrument, like a door ajar. It is more dramatic up close, and says "edge" where this says "birth")*. At the Big Bang there is a hair of white light, and everything there is widens out from it to the right. Its height grows with the square root of the distance in px, up to the middle half of the screen, so it has the same shape at every zoom. The light thins out toward the top and bottom, and a little past them. No tick is taller than what has opened. **Left of it there is nothing:** no light, no line, no ticks. Time starts there, so the edge is exact. A third take bent the ticks into arcs around the Big Bang. It was dropped because it bent the tick at the present too.

**What is inside is what happened,** each part at its true time, so zooming in reveals it. *Settled with the whole (Alex, 2026-12-27).* The figures and their sources are in `src/core/beginning`.

| After the Big Bang | What you see |
|---|---|
| the first seconds | the brightest fog, nearly white |
| to about 380,000 years | the same fog, billowing and cooling from pale to deep gold. No light could cross it. |
| about 380,000 years | a bright torn wall where the fog ends. This is the oldest light there is. |
| to about 5 million years | that first light, dim, clear, and even, sinking through amber into the dark |
| to about 100 million years | the long dark: only the ruler |
| from 100 million years on | the first stars, a few at first, then small galaxies. They thin out from 1 billion years, are gone by about 3, and the ruler goes on alone. |

- **The fog is VISION.md's veil of uncertainty.** The line is lost in it, because nothing from before the wall can ever be seen by its own light. In the widest view the fog is thinner than a px, so there the line runs at full strength to the light *(kept for now, Alex, 2026-12-28; the other answer: the line also fades out toward the light in the widest view)*.
- **The glow at the point is sized in px and not in time.** In the widest view the whole story above is 40 px wide, and the glow and the first stars make it read as a birth. It has no pulse, so the dot stays the one thing that is alive there. *Settled with the whole (Alex, 2026-12-27).*
- **The colors are the line's own:** gold, amber, and a warm white. The oldest light really was a warm glow, at 3000 K. The fog stays dim enough to read over, and words and ticks over it go pale. *Settled with the whole (Alex, 2026-12-27).*
- **The fog moves with time.** Drag, and it goes with the ruler. Zoom, and it grows. Left alone it churns slowly, but not when the phone asks for reduced motion *(to judge; the other answer: it always lies still)*.
- **On a journey home the fog goes smooth,** and under a swept thumb, because the clouds of every power of ten would flash past, and when a flight leaves the light in one frame, the light fades behind it *(to judge; the other answer: neither)*.
- **Here the gaze rests on a time** *(to judge; the other answer: it flows by as everywhere else, and the first second is gone in a second)*. Wherever the ruler counts from the Big Bang, the view holds still.
- **A pinch that starts near the light holds on to it** *(kept for now, Alex, 2026-12-28; the other answer: an ordinary pinch, which pushes the light off the screen in two goes)*. The glide after it holds on too. In the widest view the light is 28 px from the edge, and two fingers cannot close around it.
  - *Near* means the middle of the two fingers is no more than 44 px right of the light, or anywhere left of it. While the first billion years is narrower than 44 px, it is no more than 44 px right of the closest that fingers get to the edge, 60 px: so within 104 px of the edge. It is decided when the second finger lands, and a pinch never changes its mind.
  - As the fingers open, the light goes where they go and eases in to stand between them, a quarter to half of the way across the screen. It moves only as they do. Pinching out is an ordinary pinch.
- **A line in italics under the caption names the time in view:** "the long dark, before any star", "a glowing fog no light can cross" *(to judge; the other answer: only the caption)*. It says what that time was like, and history, between it and the ruler, says what happened then, so the two never repeat each other. It appears only within the first billion years, and fades between one name and the next. The names are in `src/core/beginning`. Held sideways it stands beside the caption, at the left edge, since history needs the room under it, and is gone while the quiet line about what is not on the line yet has something to say.
- **Physics happens near the Big Bang.** Wanting that is *settled: Alex, 2026-12-27, "I think it'd be cool to have some other events that happen like closer to the Big Bang too, like physics stuff."* Which moments, and how they are said, is *to judge; the other answer: fewer, and only the famous ones*. They run from the first protons, a hundred-thousandth of a second in, to the first billion years, spread so that zooming in on the light keeps meeting one more. Three of them say how small everything we can see once was. Each says how long after the Big Bang it was, as loosely as that is known. All history is in `src/core/history`.
- **A moment stands apart only once it is 8 px from the light** *(to judge; the other answer: names crowd the light)*. The protons are too early for that at any zoom, so they stand beside the light over the last stretch.
- **What is only a guess is not placed on the line.** The burst of growth before the first instant (inflation) is in the Big Bang's own words, with "perhaps" *(to judge; the other answer: its own mark, and one for the forces separating)*.
- **"The Big Bang" stands over the light at every zoom,** with no dot or stretch, because the light is its mark *(to judge; the other answer: a mark 20 million years wide, which is how uncertain the date is)*.

## What is on the line

Where things go is worked out in `src/core/layout`. Its header explains the rules, and `tuning.ts` holds the numbers.

- **A person's own things stand below the ruler, and history above it.** *Alex's direction, 2026-12-28:* "shift it so that all of your events and photos and things end up on the bottom, and like all the historical stuff ends up on the top." His reason, the same day: "it's closer to where your thumb is. It's easier to reach. So it's actually easier to tap on it." So what a person taps of their own belongs in the lower part of the screen, and clear of the "+", the "?", and the edge where a swipe goes home.
- **Nothing ever changes sides,** at any zoom or place. *Settled with the direction above (Alex, 2026-12-28).* A side goes by whose a thing is, and by nothing else. He thought of alternating top and bottom to win room, and was against anything "flipping top and bottom" while zooming. The one kind that cannot flip, each thing keeping a side for good, was tried with a full life and dropped: the side then says nothing, history is pushed further from its line, and half of a person's things are out of the thumb's reach.
- **Things grow as one goes closer and shrink as one draws back.** *Alex, 2026-12-29:* "zooming in and out [...] the way the text appears and disappears is like [...] a dissolve effect. But really to make the imagery feel consistent, it feels like they should shrink and expand. [...] Obviously, there's limits as to like how big we want it to get. And how small we want it to get before it just like disappears entirely. But you know, ideally we want that to kind of look like it's part of the timeline [...] and like responsive to zoom in the same way, so it feels like we're actually zooming." How they do so is `size.ts` in `src/core/layout`, and is marked one by one:
  - **Only the zoom decides the size.** It follows the fingers, stands still when they do, and is the same at one zoom coming and going. So it holds with reduced motion too, since it is the person's own movement *(to judge; the other answer: one size for someone who asked for less motion)*.
  - **It responds at once, in depth.** *Alex, 2026-12-29,* on the first build and a stronger and a weaker one beside it: "the less and more are good except its like... it takes too long to kick in. think about the illusion were trying to create here." The illusion is that things lie at places in time, the far ones small, and that one flies toward them. It breaks where one zooms and a name stands still. So nothing waits: from the first bit of a zoom all names visibly grow or shrink, together and in the same direction. That much is *settled*, and how much is to judge.
  - **All grow by one law,** from where each comes in, at a rate that eases from 0.34 of the zoom to 0.17. Twice as close is about a quarter larger for what has just come in, and an eighth for what has been there long *(to judge; the other answers: steeper, and more names are as large as they get and stand still, or gentler, and one no longer sees it)*. A stretch of time is there for longer, so its growing is spread over all of the way until one goes through it, but never so thin that it seems to stand still. True scale is impossible: a name would be a speck and then a wall within a few swipes. A dot or line grows in the same way, in thickness only: where it is and how long it is are facts.
  - **One goes through what one is far inside of** *(to judge; the other answer is at `/app?inside=stays`: it stays, with its name held at the edge of the screen)*. A chapter, an age, or a day that has become wider than a phone held upright goes on growing as one goes closer, and thins out, and is gone once it is 30 such widths wide. Held sideways the same widths count, so that turning the phone changes nothing: a chapter can begin to go while both its ends are still on the screen. Going back out it returns large and faint, and shrinks into its place. So it is around one, and not a label stuck to the glass. **At home there is only the running line,** and what happened in the last minute. A chapter of three years begins to thin at about 14 months across, is half gone at 3 months, and gone at 5 weeks. The cost is that a week across no longer says where one lives. Wider than 30, and a chapter is read closer in, but grows too slowly to see. What goes on since nobody knows when counts as 30 years long there, though it only stands at the dot.
  - **Every chapter has its name on the line at some zoom,** also in a full life *(to judge; the other answer: it is only counted in "and 3 more")*. One that finds no room until one is inside it comes in there, small, grows, and goes, for a factor of 3 in zoom at the least. If need be it stays past the 30 widths, since closer in the longer ones are gone and their lanes are free, but never closer than an hour across. **Moments pay for it on screens with four lanes or fewer,** which is any phone with photos on it, and a small one without. In a life of 24 chapters with 1 to 10 years across, about a third fewer moments have their name on the screen at four lanes, and about half as many at three or two. They wait in the numbers and are named closer in. With one lane a few more have no name at any zoom, 25 of 275 where it was 9. Only a life with far more chapters at once than lanes leaves some without, and a phone 320 wide with photos, which has one lane.
  - **A thing is there as a speck before it can be read.** Lanes are full, so at any zoom half of what shows came in within the last doubling. So a name has to be readable soon, and is about 10 px by the time the zoom has changed by 2 *(to judge; the other answer: a longer way in from further off, with most names on the screen too small to read)*. Most of its strength comes first, while it is tiny, so that one sees it grow and not fade in. What makes way for a neighbor as one zooms out shrinks back into the line the same way.
  - **What stands still is what is as large as it gets.** For a moment that takes a factor of about 19 in zoom, and there is nothing to go through at a moment, so one that is looked at from very near stands still *(to judge; the other answer: it leaves too, and then a lone moment cannot be looked at closely)*. That is most of what there is to see with a few hours across, up to half of it with a few days across in a life with few entries, and about 1 in 30 names from half a year to a few centuries across. In the ages before history it is about 1 in 6.
  - **What is within 8 px of the dot is as good as now,** and is in the number there, as history that near is gone *(to judge; the other answer: it has its name in a lane from as far as there is room)*. Named from further out, a moment had grown all it could long before one came near it.
  - **Lanes are fitted for the size a name has at each zoom.** It grows more slowly than the room beside it, so names that stand apart stay apart, and nothing changes lanes. While one swells it is smaller than its lane has room for.
  - **Numbers in rings and names under pictures grow by the same law,** to a little over the size they are drawn at, which is what their row holds. The largest number of all stands still while a life is in view, and shrinks as a whole life draws away into the ages *(to judge; the other answer: it stays large, so that a life is easy to find from afar)*. Names under pictures also swell as the room beside them opens. Pictures keep their size, and the ruler's labels and ticks keep their own laws.
- **A number stands in a thin dim ring, right under the ticks** and clear of the tallest, or right under the photos of someone who has any *(to judge; the other answer: under the lanes, nearer the thumb, but then a whole life's number hangs far below its place on the line)*. The ring is the one around the "?". It says that the number holds something, and keeps it from reading as a second row of the ruler. One thing alone is a plain dot with no ring.
- **On both sides the first lane is the one nearest the line** *(to judge; the other answer: fill from the thumb upward)*. Down from the line come their photos if they have any, then the numbers, then a person's lanes, then "and 3 more". Up from it come the ruler's labels, and then history. History is in the same muted gold as the labels, so its nearest name stands further from the dates than from the next name, and has its shape between them *(to judge; the other answer: history closer, and four lanes of it on small phones)*. A person's shapes are the dot's bright gold, with names in champagne gold. History's shapes are thinner. The names grow alike, and stand over their shapes on both sides *(to judge; the other answer: under them, on the lower side)*.
- **An event is a small dot, and a span is a thin line** *(to judge; the other answer: cards on the line)*. A moment with photos is its picture instead (see below). A loose date is never an edge. A loose event is a soft stretch, strongest in the middle, and leaves once it is two screens wide. With a photo it is the picture, and what is left of it there goes at the same two screens: its name, or a photo that knows no time of its own. A span's vague end fades out. A span still being lived runs into the dot. Nothing is dated after now, and no line runs on past the dot. What stands at a time close to now stands around it: a dot, a number, or a picture there reaches past the dot by half of itself. A name in a lane keeps to the left of the dot, but for what it swells by as one goes through its chapter: that hangs over the dot, so that its first letters stay on the screen *(to judge; the other answer: it is pushed off at the left)*.
- **Traveling never changes what shows, only zooming does** *(to judge; the other answer: fill whatever room is on the screen)*. An entry has one lane, and at a zoom it shows there wherever you are, so nothing comes or goes under a drag. One exception: a name under a picture that moves in from the edge of the screen can take the room of the name beside it, which fades as the finger moves. The cost is that a lane can look free while something is missing.
- **A number stands for entries there is no room for,** moments and short stretches alike, at the middle of their places on the line *(to judge; the other answer: leave them out until there is room)*. One alone is a plain dot. Moments that are their pictures are in no number and do not pull at one. Tapping a number goes closer, until what it holds covers 0.6 of the screen and some of it shows, or it has come apart into smaller numbers. Where that would not part them, it lists them. Held sideways a list that goes on fades out over its last 44 px, since only two or three have room.
- **Zoomed out, a life reads as its chapters** *(to judge; the other answer: moments keep some lanes at every zoom)*. With about 20 years or more across the phone, long stretches come before moments in every lane, the longest first, each where its name fits. The moments wait in the numbers, but for a few that find a lane free. Closer in, moments get room again: what is still going leaves the further lanes one after another, at about 30, 20, and 13 years, and what is over leaves only the last one.
- **Only length decides what is big** *(kept until the idea is worked out)*. Alex, 2026-12-28: "not all life events are created equally, some are ones that you'd want to stand out and anchor everything else against." How a person would say so is for him and the crew to work out before a release, so nothing is built for it yet. What is still going keeps to the half of the lanes nearest the line, three of five or six, unless a further one is free. So with months across, a hobby can stand where the house is missing.
- **How long a stretch stays as you go closer:** what is still going gives up its lane at three screens wide, and what is over, in the further lanes, at six, if something else needs it *(to judge; the other answer: 1.5 screens, so the short things of the time take over sooner)*.
- **A loose moment gives way** once it is wider than the screen and something else needs its lane, and leaves at twice the screen's width *(to judge; the other answer: it stays as a bar from edge to edge, which says nothing about when)*. Something dated to the day stays until one is far inside that day.
- **"and 3 more",** in muted gold under the rest, counts the stretches too long to stand at one place in a number, over 44 px, that belong at this zoom and have no lane left *(to judge; the other answer: say nothing)*. When it is only one, it gives its name: "and The studio". Tapping it opens them. A chapter one is far inside of is not counted either, also when its name comes in only closer still: the count lets go of it from 3 screens inside, or 6 for one that is over. It steps aside while the line above the "+" says something, since the two are level there: a long one would run into it, and next to a short one they read as one sentence, "and 2 more adding 1 photo" *(to judge; the other answer: a row for each, and a lane fewer)*. Held sideways it stands beside the "+", level with the last lane, and never says a name: a line runs to the edge there, and on the left the words would read as that line's name *(to judge; the other answer: beside the "?", with the lane beginning after it)*. What you are inside of leaves without a word, and comes back as you zoom out.
- **Zoomed out until a whole life is under 80 px,** it is one number, with a short gold stretch over it as long as that life is on the line, or under it when photos lie over it *(to judge; the other answer: the number alone)*. Moments that are their pictures are not in that number: the stack of photos counts its photos.
- **Opening something lights its place on the line** *(to judge; the other answer: a card or a page of its own)*. The rest dims, its stretch of time glows on the line itself, and its words come up under the ruler, in the intro's voice: the name in bold gold, then when, then the words in the light face. There is no box. Under a person's own things stand their photos. "Change" and "delete" are quiet words at the foot, which stays in reach while the rest scrolls behind it, so asking about a deletion moves nothing.
- **A person's own things make room while something is open or being added** *(to judge; the other answer: they stay, dimmed, behind the words)*. They fade out altogether, and a tap where they were closes. History stays above, dimmed, and can be tapped to go from one thing to the next. While something is being added, the line stands too near the top for history, so it goes too. While a finger only rests on the line, both stay and dim, since they help to find the place.
- **Tapping anywhere closes it,** and the guidance row says so. The line still moves under the fingers, and carrying the thing off the screen closes it too *(to judge; the other answer: a "close" of its own)*.
- **Long words scroll up over the line,** and the line dims to make way, all the way once they have gone a fifth of their room. Once they are halfway over it, nothing on it can be tapped *(to judge; the other answer: they scroll inside the space under the ruler)*. When the phone is turned, a reader keeps their place in the words, and the photo that was in the middle of its row stays in sight.
- **A tap means what was under the finger when it landed,** and what was open then. What comes back into view while the tap is still being told from a double-tap is not meant.
- **A touched thing glows at once and opens 300 ms later,** once it is clear that no second tap is coming *(to judge; the other answer: open at once, and return some other way than by a double-tap)*.
- **When a tap could mean two things about equally near,** both light up and their names are listed to choose from *(to judge; the other answer: open the nearest)*.
- **When something was is said exactly as loosely as it was given,** or in the person's own words. That follows VISION invariant 4. The phrasing is *to judge; the other answer: "2007 to unknown"*: a span still going is "since August 2017", and an end nobody knows is left out, "from 2007", "until 1999".
- **A clock time from another time zone says so,** since the ruler is in the phone's own: "3:32 PM, Auckland time", or "3:32 PM, 19 hours ahead of here" when only the offset is known, as in most photos *(to judge; the other answer: "UTC+12")*.
- **When entries change, the ones that stay slide to their new lanes** and the others fade. Only signing out is sudden: that person's entries are gone at once *(to judge; the other answer: they fade too)*.
- **A failure to reach a person's entries is said only while there is nothing to show** *(to judge; the other answer: always)*.

## Photos on the line

*Alex's direction, 2026-12-28:* "I think photos should show on the line. My thought was that as you zoom out, you'd like the photos would kind of like bunch together. And from there, they kind of would become like a stack. So like once they're overlapping and they become a stack, you can tap on them and kind of like expose them in some way to be able to select from them, even when you're zoomed out a little bit farther. Otherwise, you just zoom in to see them spaced apart so that you can select them individually." So photos gather into stacks as one zooms out, a tap opens a stack, and zooming in parts it. How they do so is `pictures.ts` in `src/core/layout`, and is marked one by one:

- **They are large enough to know a face or a place at arm's length.** *Alex, 2026-12-29:* "with dates moving to the top, does that mean we can make the photos bigger? At least bigger than they are on the currently live version. I just tried it out and the photo is very, very small." They were 42 to 48 px tall, and are now 87 on 390 by 844 and 70 on 390 by 664. They grow until a person's lanes have only half the room left *(the numbers are to judge; the other answers: larger still, where two stacks no longer fit beside each other left of the dot, or smaller, for one lane more)*. All are one size *(to judge; the other answer: a lone picture larger than a stack, which would need the taller row all the same)*.
- **A moment with photos is its picture.** *Alex, 2026-12-29:* "when I added the photo with the like note on it, they're like two separate things. You get like the note as like a dot, and then the photo is like this separate thing." So it has no dot in a lane, and no number counts it. Its name stands right under the picture, and a finger on either means both. Several photos of one moment are one stack with that name, and one without a name is only its picture. Where its photos have faded because nobody knows when in the day they were taken, the day itself comes to a lane in their place, or is counted in "and 3 more" when there is none. Without photos the moment is a dot again.
- **What has no title and no details is called what it is where its picture does not stand for it:** "a photo", or "3 photos". That is in a lane, in the words for how many more there are, and in a list. Under its own picture it still says nothing, and what a person named goes before it in the lanes *(to judge; the other answer: no name)*. It is only shown, never kept, and never stands in the title field.
- **A name is no more exact than its moment.** That follows VISION invariant 4. "Learned to surf", dated only 2009, with a photo from 10:00 on June 3: the photo's time is a fact and the moment's is not. So the picture stays at its time however close one looks, and the name leaves once 2009 is two screens wide *(to judge; the other answer: the name stays with its picture)*. A moment dated to the day keeps its name, as its line in a lane would.
- **A name under a picture shows only where it is clear** of the next picture, name, and number, and fades as they come near *(to judge; the other answer: cut to the picture's width, and always there)*. Of two names that would meet, the one whose pictures stand apart from further out stays, so that a name once there is not taken away by another as one goes closer. At the edge of the screen a name moves in as far as its picture reaches, and goes with it. When different things gather in one stack, their names go. A moment whose photos stand apart is named once, and again only half a screen further on *(to judge; the other answer: under each)*.
- **A stretch of time with photos keeps its line in a lane,** since it covers time, and its photos spread along above it, with no name under them. A finger on either lights both *(to judge; the other answer: its name under its photos too, which says it twice)*.
- **They have a row of their own,** first under the ticks. Under it the numbers and the names of moments share a row, and then come a person's lanes *(to judge; the other answers: the numbers over the photos, which costs the photos 14 px of their height, or photos in the entries' own lanes)*. It is there only for someone who has photos, and costs them two lanes, which their moments with photos no longer need. Pictures never leave it.
- **Held sideways, photos go before lanes.** That they show there is Alex's, 2026-12-29, in his words under "The main screen". They are 82 px tall on 874 by 402, 77 on 844 by 390, and 70 on 667 by 375, and 70 and 65 on the first two where the phone keeps 21 px at its foot. With a browser's bars showing they are smaller, 56 on 844 by 340 and 44 on 667 by 310. One lane stays under them, and what else has no photo is in the numbers, or in "and 3 more" *(to judge; the other answers: no lane, and pictures 87 tall, or two lanes, and pictures under 50)*. Someone without photos has three lanes. **In the lowest rows names, numbers, and dots keep clear of the "+" and the "?"**, and fade as they come near, so nothing to tap is ever under them. A line there runs on to the edge of the screen, past the button, because one that fades out says that nobody knows when. A name moves in beside the button, and where it has no room it fades and its line stays *(to judge; the other answer: smaller pictures, with every row above the buttons)*. **History has one lane there.** On a screen under about 375 tall it reaches up beside the caption and the guidance, and a name fades while it would touch either, its shape staying *(to judge; the other answer: no history there, and then all of time is empty)*.
- **A photo stands at the time it was taken** if that is inside its entry's time, and otherwise at its entry's place *(to judge; the other answer: always when it was taken, and then a scan of an old photo stands at the day it was scanned)*. An end that nobody knows counts as open.
- **A photo with no date never looks as if it had one.** That follows VISION invariant 4. It fades out once the time it may be from is two screens wide, as a loose event does. For a photo that rule holds for a single day too, though the day's own entry takes its place, because a picture is no wider for being vague *(to judge; the other answer: it stays at noon of its day however close one looks)*. Its entry still shows it when opened.
- **A stack is up to three pictures, slightly fanned, the same way every time,** with the number of photos on its corner *(to judge; the other answer: one picture and a number)*. That number lies inside the corner, is in the muted gold of labels, and has no ring, because a gold number in a ring counts entries. As two stacks near each other both slide together, the smaller under the larger, as much of each as shows at that zoom, so the picture on top never changes as they join *(to judge; the other answer: the smaller fades out where it stands, as the numbers do)*.
- **A picture's middle is its time, at every zoom,** and a stack's middle is the mean of its photos' times. Its name is centered on it. Right at the dot half of the picture reaches past the dot, under the ruler. *Alex, 2026-12-29,* when pictures there leaned left of the dot: "I have it zoomed out way far, where really like my whole life is just kind of like a relative like blip on the timeline. But for some reason, the photos are lining up to the left of that. [...] obviously the wrong placement for them. So this kind of jumps out as a kind of dissonance." The second law is not at stake: it is about the line and its ticks, and a photo is still dated before now.
- **A picture is a little dimmed until it is touched,** so that the dot and the line stay the brightest things *(to judge; the other answers: full strength, or dimmer still)*. One that is nearly white, such as a page of paper, is held down a little more. It has a hairline edge, or a night sky would have no end on the black, and under a finger that edge turns gold.
- **A tap on a stack of one moment opens that moment,** with all its photos in a row and the top one in view *(to judge; the other answer: it spreads them out first)*.
- **A tap on any other stack spreads its photos out under the ruler,** where the thumb is, in the order of time, and they come from where the stack lies *(to judge; the other answers: a fan around the stack, or going closer until they part)*. One quiet line says what they belong to: the entry and when, or the two with the most photos "and 27 more". Photos by themselves are only counted there, "The coast · 10 photos", and when there is nothing else, it says when they are from. The stretch of time they cover glows on the line. When there are more than fit they scroll, up over the line as long words do. Held sideways they are a little smaller, and up to six stand side by side, so that a whole row can be seen. When the phone is turned meanwhile they stay open, and go back to where the stack lies then. When it is not on the screen any more, they fade where they are.
- **The spread-out photos begin with the picture that lay on top,** lit for a moment, so that one sees where it went, and go on in time order. The ones before it wait behind the first tile, "248 earlier" *(to judge; the other answer: always from the first photo)*. A tap on it puts them in above, and the photos that are there stay where they are. For 0.4 s after that a tap on the photos does nothing, since a second tap was meant for the tile. Nothing else adds or removes a photo, and scrolling never does. When the top picture is in the first row, one of the first four, or six held sideways, the stack begins at its first photo.
- **What the line has of a photo already flies out of the stack,** and what is still loading waits in its place as an empty frame. Loading begins when the finger lifts from a first tap, which is a moment before it is known not to be a double tap.
- **A tap beside them, or moving the line, puts them back,** also a tap on history. Between two of them it means the nearer one. The words at the bottom say "tap here to close", since most of the screen is photos *(to judge; the other answer: they stay until a tap, whatever the line does)*.
- **Choosing one opens its entry,** with that photo in view and lit for a moment. A tap on a single picture does the same. Seeing it full size is one more tap, and only then does the full-size file load. Closing the entry goes back to the line *(to judge; the other answer: back to the photos that were spread out)*.
- **A picture that is not here yet is a calm empty frame,** and so is one that could not be loaded, which is tried again by itself *(to judge; the other answer: nothing until it is here)*. A photo still on its way to the server is on the line already, from the copy on the phone. The line above the "+" says that it is on its way.
- **Only small copies load,** for what is on the screen, after a moment there, and each one once in a visit. Opening a stack does not wait that moment: what it shows and the next few rows load at once, and the earlier ones once they are asked for.

## Adding something

How dates are read, stepped through, and pointed at is in `src/core/when`.

- **Holding the line adds there** *(to judge; the other answer: a tap does)*. After half a second the time under the finger lights up and the caption names it, sliding adjusts it, lifting adds there, and sliding well up or down lets it go. A drag, a second finger, a moving line, or a finger on something that is there already never adds.
- **A few words, more to say, and photos are each optional, and any one is enough.** *Alex, 2026-12-29:* "it's like forcing me to say something about photos. [...] I'd like to be able to just like add a photo to the line super seamlessly without having to like say what it was or type anything out. Should be optional." And: "You just like throw whatever you want on the timeline." Whoever wants to say more can: "you can like title the thing if you want to. You can also like add more details about the thing if you want to. Those can still be separate fields, but you want it to be like really fast and easy."
- **Say something, and it is one thing with its photos. Say nothing, and each photo stands on the line by itself,** at the time it was taken *(to judge; the other answer: photos picked together become one thing)*. That also answers his "hit plus and like select a bunch of photos and add them to the line" (2026-12-29).
- **Something with no title goes by how its details begin,** on the line and in lists. When it opens, the details stand there alone *(to judge; the other answer: a dot with no name)*.
- **A photo by itself opens as the photo, larger, with when under it,** and "add words" where "change" is otherwise. Deleting that photo deletes all there is of it *(to judge)*. While words for it are being written, or wait to be kept, it stays for them.
- **As few words on the screen as will do.** *Alex, 2026-12-29,* on the text of these screens: too wordy.
- **What happened and when can be said in one breath.** *Settled: Alex, 2026-12-29,* on typing a sentence where it asks when: "my first impulse was just to like write in the thing and when it happened. [...] it said there's nothing to put here, but I already said born. [...] if you say a sentence like that, then I feel like it should like parse it properly. What'll get the date and then get what you said about it." So "born March 3rd, 1984" is "born", on that day, and can go up at once. "March 2015 moved to Oakland" and "college 2008 to 2012" work too. The title appears right under the sentence as it is typed, and follows every letter of it. The joining words go ("on", "in", a comma) and the rest stays as they put it. How it is read is in `src/core/when/read.ts`, how it is carried in `giving.ts`. The crew's answers, *to judge:*
  - **"Spring break 2008" is called "spring break", and was in 2008.** That is what it goes by on the line, and "2008" under it says the rest once *(the other answer: the whole phrase stands where the date does, and it has no title)*. Words that only say when stay the when: "early 90s", "in college", "summer when I was eight".
  - **A title they typed is never written over.** The date then keeps the whole sentence as its own words, so nothing said is lost *(the other answer: what happened goes to "More")*. Going on to write in a title that came from the sentence makes it theirs. The date stays without those words, and the field for when is empty again. Emptied by hand it stays empty, until they say something else about when.
  - **What happened stays with every other way of changing when,** and goes with the sentence: other words take its place, and clearing the field takes it away.
  - **Words with no date in them become the title once they are given one:** "we lived by the lake", in 1998. With "when" before them they only say when.
  - **In doubt nothing is split,** since a wrong date is worse than none: "Friday market", "apollo 11 july 1969", "bad fall in 2009". The words stay whole, and it asks when. What stands beside a time is read with it or nothing is: "got a job in march last year" is March 2025, and "early last week" is asked about. What is said about one end of a stretch does not name the stretch.
  - **A weekday, a month, or a time of day with no year is the last one that has been,** as it is when said alone: "met on Tuesday", "stopped smoking in January", "dinner with Sam at 7pm". The line holds only what has been, and the date shows before it goes up *(the other answer: ask, since "starting a new job in January" may be still to come)*. "June 09" could be a day or a year, so it asks, and so does "on Friday I had dinner with Sam at 7pm", where the day and the hour stand apart.
  - **A sentence about the time itself is the title as it is:** "2015 was a hard year", "yesterday was my birthday", and also "we stayed home for Christmas 2019". In pieces it says nothing *(the other answer: no title, and the sentence stands where the date does)*.
- **A date in the few words is offered, one tap, and never used by itself.** *Settled: Alex, 2026-12-29,* asked whether the few words should notice a date too: "yeah that sounds sensible". "Born March 3rd, 1984" offers "March 3, 1984". A tap takes the date out of the title as the field for when would: "born", on that day. The title is then theirs, so nothing they say about when later takes it away. Not tapping it changes nothing. What is offered is in `src/core/when/notice.ts`. The rest is *to judge:*
  - **It stands beside "just now", where the date would go,** as the date with a small plus, and takes no room, so nothing moves when it comes or goes *(the other answer: a line of its own under "just now", like the date of a photo, which pushes the words down)*. Over a keyboard a long title scrolls under it, so the date is always seen whole, and "More" gives way first. It comes half a second after the last letter, so it does not change with every letter.
  - **It is quieter than the answer,** in the muted gold with no line under it, so that it does not look understood already. Taken, it brightens in the middle, where the answer stands *(the other answer: as bright as "just now", which read as the answer)*.
  - **Once taken, a small arrow back stands in its place.** It gives back the title and "just now" as they were, until something else is written in the title or said about when *(the other answer: no sign, and one types it again)*.
  - **It is much stricter than the field for when,** since nobody asked for a date there. A year needs a month, a season, a day, or a word such as "in" beside it: "Lisbon in 2009" is offered and "Lisbon 2009" is not, because "Wonder Woman 1984" looks just the same *(the other answer: offer that too)*. "May", "march", "spring" and "fall" right after a word need a joining word or a comma, since "Theresa May 2019" is a name. "She graduated May 2012" is told from it by the small letter, and "Graduated May 2012", as a phone writes it, by its ending. "A book about June 2009" is not from then. "Yesterday", "last night" and "three days ago" count at the end of what happened, and not in something kept for later and opened again, which may be from another day. A weekday, a month or a day without its year does not: "party on March 3rd" may be still to come *(the other answer: offer the last one that has been)*.
  - **When taking the date out leaves nothing, or something cut off, the title stays whole** and only the date is used: "the wedding was in 2015", "christmas 1998 at grandma's".
  - **Whatever says when already wins:** a place held on the line, anything said or tapped for when, a photo with a date, also one that is only offered. Then nothing in the title is offered, nor when something on the line is changed *(the other answer: offer it there too, in place of what was said)*.
- **One sign puts it up, right under the words that are being written.** *Settled: Alex, 2026-12-29:* "the button that you click that says put it up is like not where you're typing. It's like down in the bottom corner, which is weird. [...] Like the confirm button should be right where you're already looking and typing, so it feels like a natural flow." And on its words: "I would prefer if we didn't actually have additional words to read. We want to keep the words that you have to read at any time to make sense of what's going on kept to a minimum." There is never a second one. The rest is *to judge:*
  - **It is a thin arrow up,** toward the line, and a check for a change of something that is there already *(the other answer: a check for both)*. While it is on its way the sign breathes. "Close" is an x and "photos" a picture, at the foot. Each has its word for a voice. Words stay where a sign would make people guess, such as "keep it for later" and "throw it away".
  - **It stands under the few words and "More" together,** so that it does not move when a person goes from one to the other *(the other answer: right under the one with the caret. A tap on "More" then puts the sign under that same finger)*. The photos stand over it too. When there is more than fits, it stands between the x and the picture in the row at the foot, which is then right under the words. So it never lies over anything. Once a date is understood in what is typed for when, the steps to tap fold away, so that the sign comes right under it. They stay away after Return too. A tap on the date brings them, and so does a short pause with nothing understood *(the other answer: the steps always stand there)*.
  - **It is there once there is something to put up** *(the other answer: always)*. A date alone is nothing yet. It is dimmer while a tap would only ask when, and what a tap is answered with stands right over it. A tap in the gap between "More" and the sign is for "More", and the second tap of a double-tap on the words does not count for it.
- **It opens like a hand and not a form** *(to judge; the other answers, sketched and set aside: only a caret under the dot with everything else in a strip of icons, or the words beside a mark hanging from the line)*. Under the line stand when, then the words, ready to type, then "More". Right above the keyboard, where the thumb is, stand the signs for close and photos. So a note now is "+", the words, the arrow, and photos are "+", the picture, the arrow. While nothing is there yet the picture is the brightest, and then the arrow is.
- **Saying more never needs looking for.** Return goes from the few words to more, a tap anywhere under the words does too, and deleting back out of an empty "More" returns to the few words. Writing that outgrows the few words, past 200 letters or over several lines, was never a title: all of it moves to "More" in one piece, the caret stays at its letter, and the title is left empty. With something in "More" already it stays where it is and nothing is cut off, and past 200 letters "That name is too long." stands over the sign *(to judge; the other answer: the title takes no more letters)*.
- **Many words get the room.** Past 160 letters they are written from a straight left edge, as they are read once opened. While the keyboard is up the line then moves to the top edge and its labels go, which leaves 8 lines to write in on 390 by 664 and 10 on 390 by 844. They go back under 120, so that a letter more or less does not move them to and fro. The dot and the line stay in sight *(to judge; the other answers: the line keeps its place and there are about 5 lines on the smaller screen, or it leaves while one writes)*.
- **Photos with nothing said stand first,** right under when, and one alone is twice as large *(to judge; the other answer: small, under the empty words)*. When some have no date, only those are shown while it is asked, in one row over the ways to answer *(to judge; the other answer: all of them)*. **More than 12 are a number and no pictures,** "214 photos", with "June 2009 to now" over it, and the line itself shows a small mark at each place they will land, or the soft shape of a loose time such as "2010s", as for one photo *(to judge; the other answers: a row of small pictures, or one gold stretch from the first to the last)*. What is left out is said in a few words: "One video left out." While those without a date are asked about it says "3 photos without a date". Over a keyboard the words come first, and held sideways only the ways to answer are there.
- **When is out of the way until it is wanted.** It is one tap, "just now". The keyboard then makes room for the ways to say it, with a stretch of time among them, and a tap on the words closes them.
- **The "+" always means just now,** wherever the person is looking, since holding the line covers "there" *(kept for now, Alex, 2026-12-28; the other answer: the time in the middle of the screen, `PLUS_ADDS_THERE` in `adding.tsx`)*.
- **How far you are zoomed in sets how exact a finger is:** the smallest unit at least 26 px wide, from a minute to billions of years *(to judge; the other answer: always the day, and refine by hand)*. Nothing can be put before the Big Bang, or after now. A date typed from before it, such as "13,950,000,000 BC", keeps its words and stands at the light, where the line starts *(to judge; the other answer: refuse it)*.
- **Where the ruler counts from the Big Bang, a finger means what it covers,** and counts that way anywhere on the screen *(to judge; the other answer: the exact figure in the middle)*. The stretch under it is stored, and its words come from that stretch: the nearest tick a finger can tell apart, so 380,000 years can read "400,000 years". Closer in the words can grow long, "1 hour 30 minutes". Too close to the light to tell from it, they say "up to 1 hour".
- **The instrument glides up and keeps running,** and what is being added stands under it, in the voice of an opened thing: when, a few words in bold gold, more of them, photos *(to judge; the other answer: a screen of its own)*. There is no box, no label beside a field, and no filled button. The line shows where the answer falls, as loosely as it was given, and moves only when that cannot be seen already. Touching it says when.
- **Saying when is one answer reached three ways** *(to judge; the other answer: a date picker)*. Tapping steps down from a decade to an hour or finer, and every step is an answer already, so a person stops where their memory does. Their own words do the same: "around 2009", "yesterday evening", "2003 to 2007", "in college". And so does a finger on the line. Nothing has to be filled in, and no date is made up.
- **"A moment" or "a stretch of time"** are two quiet words under the answers, so nobody has to choose before they have said when *(to judge; the other answer: no choice at all, where everything starts as a point and dragging its edge makes it a span)*. "2003 to 2007" picks the second by itself. Turning one into the other makes no date up. An end can be "still going", and starts as "not sure".
- **Words that cannot be read are kept** and shown as they are, and the person only shows about when *(to judge; the other answer: ask for a date that can be read)*. A year in them is used: "spring break 2008" is in 2008. While they wait it says "when?" over the field and nothing more. "Before 1995" is no date, so the steps open at the 1990s, and "summers in the 90s" or "February 30, 2020" open them at the decade or the year they name. **Nothing said is dropped:** when one part of it can be read and another cannot, none of it is placed. "2003 for two years" opens the steps at 2003, because 2003 alone would say less than the person did *(to judge; the other answer: place it in 2003, with their words)*. "Early June to early July 2009" is June to July, each in its own words. "Tomorrow" and "party in 2030" are answered with what the line holds: what has happened. Words that would be wrong later, such as "yesterday", become the date they meant. Seasons are the northern ones, and only English is read.
- **A time of day takes from the words beside it what it left out** *(to judge; the other answer: ask for each side in full)*. In "June 3 9am to 11am" both are on June 3, and in "last night 10pm to 2am" the end is the next morning. "9am to 5pm" with no day is the last time that was over. "9am to 5" ends at 5 PM, the first 5 o'clock after it, but "yesterday from 8 to 10" could be either half of the day, so the person is asked. "This morning 8am to 10am" and "9am-11am" are read the same way. "Tonight" ends now, and so does "this morning" while it is morning, since the rest has not happened.
- **Closing without keeping gives the view back,** as it was before *(to judge; the other answer: stay where the line went)*.
- **Closing with something typed asks once:** "throw it away" or "keep it for later" *(to judge; the other answer: always keep it, without asking)*.
- **"Close" always answers,** also while the server is slow to. It then asks as above, and what was sent may still land. Landing late it goes on the line by itself, with its photos if it was kept for later. What was written since stays, as a change of it. Opened again before that, it still has its photos, and when it lands it becomes what is on the line. What is thrown away brings no photos.
- **Throwing away something typed never deletes from the line** *(to judge; the other answer: the app deletes it by itself, which needs a deletion that names the version it means, so that it cannot erase a change made on another device)*. When it was sent and no answer came, closing says so: something new "may be on the line already", and a change "may be kept already", "and then it stays". Something new that shows on the line by then "stays there", and words written after the last try are said to be not kept. Once it is thrown away, the line reads at once, so what landed shows up.
- **When it is saved the instrument glides back,** and the thing sinks from its place on the line to its lane, lit for a moment. Something from just now would be out of sight at the closest zooms, so the line draws back a little *(to judge; the other answer: the line stays, and the new thing cannot be seen)*. What has no lane at this zoom opens instead, once the line has come to rest there *(to judge; the other answer: go closer or further until it shows)*.
- **A photo by itself uses its own date, and says so where "just now" stood.** Several say from when to when. A place held on the line is for all of them. A photo that has no date, or one that has not come yet, is asked about once: "This photo has no date." or "This photo is dated in the future." It is never put at just now without a word. Those without a date hold up nobody: up to 12 photos ask at once, and of more "5 have no date." can be tapped. Unanswered, the rest go up and these wait above the "+" for as long as the page is open, in one pile with one answer, however often some are added to it *(to judge; the other answer: ask before anything goes up)*. The answer is for the photos without a date only, whatever order they were picked in, and the others keep their own. When all of them have a date and the person changes it, that is for all. An answer that is cleared, or whose photos have all been left out, is gone, and the photos' own dates stand there again *(to judge; the other answer: it goes in as just now)*. Someone who picks photos first and then writes keeps the date that stood there, the first photo's *(to judge; the other answer: back to just now, with that date offered)*.
- **For something that is being named, a photo's date is offered and never used by itself** *(kept for now, Alex, 2026-12-28; the other answer: use it, and say so)*. It stands under "just now", "taken June 3, 2009 at 4:05 PM", and a tap takes it. For something new, a photo with no date says so. A moment that is being changed is offered the date of a photo just added to it, or else of the first of its photos with one, unless it has the date of one already. A stretch of time is not.
- **What cannot be taken back answers only a tap of its own** *(to judge; the other answer: at once)*. What loses nothing stands where the finger already is, and for 0.6 s the rest fades in and does nothing. So a double-tap on "close" or "delete" throws nothing away.
- **Deleting takes two taps,** and there is no undo *(kept for now, Alex, 2026-12-28; the other answer: one tap, and a while to undo it)*. The first is answered with what it means: "This erases it for good. Nobody can open it any more." It never says more than that about how soon storage forgets. After the second, nothing offers to keep it, because it cannot be stopped: it says "erasing" until it is gone, also when it is closed and opened again.
- **One quiet line above the "+",** ending where the "+" does at the right, says what is not on the line yet: photos on their way, one that was not added, or something typed and not kept, by name *(to judge; the other answer: a mark on the entry itself)*. Tapping it goes there. Held sideways, up to 440 px tall, photos can stand right over the "+", so it stands beside the caption instead, under "Sign out" and not on the side of the "+", where the guidance row is, in one row with what can be tapped *(to judge; the other answer: nothing is said there while the phone is held so)*.
- **What stops on a lost connection goes on by itself** *(to judge; the other answer: ask for a tap)*. Until then the line above the "+" says "14 photos waiting, stay here".
- **Many photos go up while the line is used.** The quiet line counts down, with "stop" beside it, then "go on" and "leave them out", or "leave it out" when it is one *(to judge; the other answers: no way to stop, or a bar that fills)*. "Stop" is for the ones on their way then: a photo added later goes up, and after it the line speaks of the stopped ones again *(to judge; the other answer: adding one sends them all)*. None of them opens by itself afterwards. While they go up the phone is asked not to sleep.
- **When the server or the storage keeps saying no, it stops and says so:** "They cannot be stored right now." or "Kairoscope is not working right now." A moment of trouble is not enough for that: it takes three refusals over about 15 seconds, and until then it says "61 photos waiting, stay here". After that nothing more is sent until the person comes back to the page or taps "try again" *(to judge; the other answer: keep trying, more and more slowly)*.
- **Nothing they picked goes away in silence.** It is on the line, or it waits, or the line above the "+" says what became of it: "1 video left out, 2 photos could not be read". "Leave them out" never takes a photo off the line, also when it turns out that one had arrived after all: then it shows. Only "delete" does that.
- **The same photo picked again is on the line once.** "18 are on the line already." With words it is a new thing with that photo *(to judge; the other answer: photos already there are left out of that too)*. One that was stopped, refused or failed goes up when it is picked again, with the date they give it now. A page that closed halfway says how many were not added, and a tap leads to picking them again. Picked again by any way, they are no longer in that number, and those still missing are. The first photos on the line, from before a photo could be told by its file, are known again only by when they were taken. Without a date they go up again: a photo that is there twice can be deleted, and one wrongly refused might never be missed.
- **What someone adds before it is known who is signed in waits for its owner** *(to judge; the other answer: nothing can be added until then)*. Photos wait as empty frames, with a sentence saying why. If the phone knows who was signed in last, the words are theirs. If it does not, the next person to sign in is asked "Is it yours?", with when it was written and not a word of it, on each visit until someone says yes. Someone who signs in straight from the words comes back to them.
- **Photos stand in a row under the words,** as small copies in the order they were picked *(to judge; the other answer: in the order they were taken)*. When they do not all fit, the row fades where it goes on and says how many there are. One opened fills the screen, and only then does the full-size file load. It cannot be pinched into.

## Sound

*Settled (Alex, 2026-08-29 and 2026-12-27).* Tuned by his ear, in five rounds the first time and from nine sounds the second. Change it only with him listening.

- **The tick is the present's heartbeat, not the ruler's.** One soft tick on every whole second, at every zoom. Alex's ruling: "the tick sound should always tick seconds, regardless of zoom level. its just that they should remain synced when you zoom in and see them pass through the dot." Whole seconds are where the 1-second ticks are drawn, so that follows by itself. An earlier design tied the sound to the ruler, slowing and silencing it as you zoomed out. Alex heard the gaps as a bug. The sound belongs to kairos, not chronos.
- **A dull woody tap,** gone 82 ms after it begins. Alex's choice, 2026-12-27: "The one now, pitch 0, length 100%, softness 14 ms, volume 100%", which is the tick from before with its attack cut from 22 ms to 14. The recipe is under [The tick](#the-tick).
- **One constant sound.** An alternating tick-tock was tried and Alex rejected it. The hollow, tube-like quality of an early draft came from too narrow a band (Q 8), and widening it fixed that, not pitch alone.
- **The noise is the same every time the app opens,** because each random draw is a slightly different and differently loud tick, and this draw is the one he chose from *(to judge; the other answer: a new draw each time, as in the prototype)*.
- **Silent until the black of the intro has fully lifted** ("the ticking shouldnt start till the timeline actually appears"), then it swells in over 4 seconds. The same swell comes whenever ticking starts again, as after unmuting.
- **The control** is a thin-stroke gold speaker at the upper right. Muting fades the waves out and a slash in. It began as dim "sound on/off" text at the bottom right, and Alex asked for the icon.
- **Muting is remembered on the device** *(to judge; the other answer: it ticks again at the next visit, as in the prototype)*.

On the web a phone allows sound only after a touch, so on a visit without an intro the ticking begins at the first one. That is the web's rule and not a choice.

## The help overlay

*Settled (Alex, 2026-08-29).* A small "?" in a thin gold circle at the bottom left (at the bottom right until 2026-12-29, when the "+" took that corner) opens Alex's short text on the difference between a feed and the line, and where the instrument is headed. It speaks in the intro's register, left-aligned, on a near-opaque ground with the instrument still running beneath. A tap anywhere returns, and "tap anywhere to return" in the hint style is the only chrome. This is the one place the product's future is described. The words are Alex's, and change only at his direction:

> **Where does this go from here?**
>
> Most software shows your life as a feed: a stack with the newest thing on top and everything else sinking. A feed can tell you what is recent. It cannot show you how far apart two moments were, or what a season of your life looked like.
>
> Kairoscope is a different shape. A line instead of a stack. Anything you set down lands on the present moment and moves into the past with everything else, holding its place. Distance on the line is distance in your life.
>
> So the instrument becomes a place to put things. Drop a note or a photo onto the dot as it happens, or reach back and set one on the line where it belongs. Mark what recurs, birthdays and holidays, and watch them approach from the future, pass through the present, and repeat down the years like rings in a tree.
>
> And, if you choose, let the line fill itself: sync with your photos so they land on the line when they were taken, calendar events waiting up ahead. All of that is optional.
>
> Empty, it is still a clock. What it carries is up to you.

## What is deliberately absent

*Settled (Alex, 2026-08-29).*

- An "N units across the screen" readout. It existed, and was noise.
- The etymology on the main screen.
- A ring around the dot.
- Parts of a second in the caption.
- A second accent color, filled buttons, or any lasting control beyond those listed under "The main screen".
- A grab hand or pointer hand over the line, on a computer (Alex, 2026-09-22: the hand looked "cheap and weird").

When adding anything, the bar is: does it serve observing the moment, or does it serve the interface? The second kind loses.

## Values

Read from the code. *Smooth* between a and b means t²(3 − 2t), with t running from 0 at a to 1 at b. "h" is the screen's height.

### Color and type

*Settled (Alex, 2026-08-29).*

| Name | Color | For |
|---|---|---|
| ground | #050403 | behind everything |
| gold | #E8C56A | the line, ticks, headwords in the intro |
| bright gold | #FFD780 | the dot, the wordmark, the label tier's ticks |
| label gold | #9C8A5E | labels, the caption, prose, icons |
| dim | #3A3020 | hints, thin underlines, the ring of the "?" |

| Text | Face and weight | Size | Letter spacing |
|---|---|---|---|
| wordmark | Cormorant Garamond 500 | 28 | 0.32 em |
| caption | Jost 300, digits of one width | 12 | 0.12 em |
| tick labels | Jost 300 | 15 | none |
| hints, uppercase | Jost 300 | 10 | 0.24 em |
| the return, uppercase, underlined 1 px in dim | Jost 300 | 11 | 0.24 em |
| intro cards, centered both ways, 24 in from the sides | Cormorant 300, headword 600, "(n.)" italic at 0.8 em | 19, line height 1.7, at most 26 em wide | 0.04 em |
| help text | Cormorant 300, title 600 italic at 1.25 em in gold | 17, line height 1.75, at most 30 em wide | 0.02 em |
| "?" | Cormorant 500 | 15, in a ring 27 wide | none |

*To judge, like the behaviors they belong to; the other answer for each is another size:*

| Text | Face and weight | Size | Letter spacing |
|---|---|---|---|
| names on the line, numbers, "and 3 more" | Jost 300 | 13, the first two times their size at that zoom | none |
| the name of the time in view | Cormorant 500 italic, label gold | 17 | none |
| an opened thing: name, when, words | Cormorant 600 in bright gold, Jost 300, Cormorant 300 | 24, 13, 19 | 0.02, 0.08, 0.02 em |
| adding: name, when, words | the same faces, "when" in gold | 24, 15, 19 | 0.02, 0.06, 0.02 em |
| "Sign in" | Jost 300, underlined in dim | 12 | 0.06 em |

### Places on the screen

*Settled (Alex, 2026-08-29)*, but for the last four rows, which are *to judge* with their controls.

| What | Where |
|---|---|
| wordmark and sound control, top | 4% of h, or 16 below the safe area, whichever is lower |
| caption | 1.2 em (14 px) under the wordmark |
| the line | exactly h / 2 |
| guidance row (upright), "?", bottom | 5% of h, or 24 above the safe area, whichever is higher |
| guidance row, sides | 64 in, clear of the corners. Two lines, 0.5 em apart. |
| sound, "?", sides | 20 from the right, and the "?" 20 from the left. The sound icon is 19 wide in 6 of padding, and the 20 is to the padding. |
| planet | 14 under the sound control, the same size and as far from the right. Another 24 down on a screen up to 380 wide, clear of a long caption. "history off" is 36 under it. |
| "+" | 18 from the right, its bottom 3 below the row's, a ring 33 wide, gold in a label gold ring |
| "Sign in" | 20 from the left, level with the sound icon |
| the name of the time in view | 0.7 em under the caption |

The icons are drawn in a 24 by 24 box and scaled with it, lines 1.3 of its units thick, with round ends, in label gold (the "+" in gold). Text lines have the faces' own height where none is given. Muted, the waves (and the planet's ring) go and the slash comes, over 0.3 s.

```svg
<!-- sound -->
<path d="M11.5 6.5 8 9.5H5.5v5H8l3.5 3v-11z" /> <path class="wave" d="M14.5 9.8a3.6 3.6 0 0 1 0 4.4" /> <path class="wave" d="M16.8 7.8a6.6 6.6 0 0 1 0 8.4" /> <line class="slash" x1="5" y1="5" x2="20" y2="19" />
<!-- history -->
<circle cx="12" cy="12" r="4.6" /> <path class="wave" d="M16.1 9.7c2.7-.5 4.5-.3 4.8.6.5 1.4-3 3.7-7.8 5.2s-9.2 1.7-9.7.3c-.3-.9 1-2.2 3.4-3.5" /> <line class="slash" x1="5" y1="5" x2="19" y2="19" />
<!-- + -->
<path d="M12 6.5v11M6.5 12h11" />
<!-- while adding, 26 px: up it goes, the change is kept, close, photos -->
<path d="M12 19.5v-14M6 11.5l6-6 6 6" />
<path d="M5 12.8l4.6 4.6L19 7.4" />
<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
<rect x="3.5" y="5.5" width="17" height="13" rx="1.6" /> <circle cx="8.6" cy="10" r="1.5" /> <path d="M4 16.6l4.6-3.4 3 2.2 3.8-4 5 4.6" />
```

### The line, the ticks, the dot

*Settled (Alex, 2026-08-29).* The rules for tiers, height, and strength are under "The tick system".

| What | Value |
|---|---|
| line | gold, 1 px, strength 0.22 |
| tick | gold, or bright gold in the label tier, round ends, at its strength |
| tick width | 1.8 above rank 0.7, else 1.15 |
| label | label gold, at 0.95 of the row's strength, its baseline R + 13 above the line, where R is the reach of the tallest live tick |
| dot | bright gold, radius 6 |
| glow | bright gold, strength 0.10 at the middle to 0 at the edge. Radius 1.4 × (8 + the lesser of 30 and 4.2% of h), so 53. |
| breath | dot and glow radius × (1 + 0.04 sin(π × seconds)): once every 2 s, on the clock |
| opening zoom | 1 s every 60 px |
| closest zoom | 1 ms every 40 px, about 10 ms across a phone |

### Motion

| What | Value | Status |
|---|---|---|
| glide after a drag | speed falls by a factor of e every 250 ms, from 0.05 px a ms or faster | settled (Alex, 2026-12-27) |
| glide after a pinch | the same constant, with 1 in the zoom's natural log counted as 300 px | to judge |
| return | what is left × 0.88 every 1/60 s, done within half a px | settled (Alex, 2026-08-29) |
| away from the present | more than 30 px | settled (Alex, 2026-08-29) |
| hint fades, return text fades | 1.2 s, 0.35 s with 8 px of rise | settled (Alex, 2026-08-29) |
| help fades | 0.9 s, over the ground at 0.94 | settled (Alex, 2026-08-29) |
| double-tap | the second tap lands within 300 ms | settled (Alex, 2026-08-29) |
| double-tap | and within 40 px | to judge |
| tap | within 10 px and 500 ms. Longer is a hold. | to judge |
| slide or drag | decided once past 20 px. A slide when it went up or down more than 1.5 times as far as sideways. | to judge |
| a slide that was a drag | within 140 px of where it was decided from, once it heads more sideways than up and down, seen from a point it pulls 20 px behind it | to judge |
| giving back what was not meant | the line is drawn on its way there for 100 ms, smooth, while the finger already moves it. At once with reduced motion. | to judge |
| turning without lifting | 150 ms within 6 px, then past 24 px, 3 times as far the other way | to judge |
| slide: zoom | a factor of e every 120 px up to 0.2 px a ms, and every 50 px from 1.2, by equal factors and smooth between. The speed is up and down only, an average that forgets by a factor of e every 40 ms. | to judge |
| slide: glide | speed falls by a factor of e every 80 ms, from the zoom's average speed over the last 80 ms. 1 in the zoom's natural log counts as 120 px, so it stops where a drag as fast would | to judge |
| slide: the fog goes smooth | from 0.01 e a ms | to judge |
| pinch all the way out | gathers from 0.15 of natural log outward in one touch | to judge |
| widest zoom | the Big Bang 28 px from the left edge | to judge |
| going to something tapped | 900 ms, smooth, the zoom changing by equal factors (`flight` in `src/core/view`) | to judge |
| return without motion | 700 ms, out and in | to judge |
| journey: starts at | 100,000 px from the present | to judge |
| journey: path | van Wijk and Nuij's, rho² = 4.5, worked out for a screen of 390 | to judge |
| journey: time | (`journey.ts` in `src/core/view`) each leg 500 ms, and 27 ms for every factor of e in zoom. It passes the top at 0.004 e a ms. | to judge |
| holding the light | the light goes to rest + (light − rest) × r^(1/0.6). Here r is the new zoom over the old, in seconds a px, so below 1. Rest is the fingers' middle, kept between 0.25 and 0.5 of the width. Light is where the light was, plus what the fingers' middle moved. All of it at every move. | to judge |

### The tick

*Settled (Alex, 2026-12-27)*, but for the fixed noise and the 10 ms of notice, which are *to judge*.

1. **Noise:** 0.12 s at 48,000 samples a second, 5,760 in all. Start with s = 20261227. For each sample, s = (s × 1664525 + 1013904223) mod 2³², and the sample is s / 2³¹ − 1, from the new s.
2. **Band-pass:** second order (the usual "cookbook" biquad), 1450 Hz, Q 4.5, with a gain of 1 at the middle.
3. **Low-pass:** 2300 Hz, second order. Its Q is 0.5 in Web Audio, which counts a low-pass's Q in decibels, so elsewhere it is 10^(0.5/20) = 1.06.
4. **Envelope:** exponential both ways, a straight line in decibels. From 0.0001 up to the peak in 14 ms, and down to 0.0001 in 68 ms. The peak is 0.213. It was 0.16 with the longer attack, and the higher peak keeps it as loud.
5. **When:** once each time the clock's whole second changes, starting 10 ms after the frame that sees the change, and at its peak 14 ms after that. The notice is there because a busy phone that starts late begins partway up the curve, and sounds louder.
6. **Swell:** the peak × a straight line from 0 to 1 over 4 s, from when ticking starts, read once for each tick. Muting lets a tick under way finish. When the app leaves the screen the sound stops, and coming back swells in again.

### The light

What Alex called better is the whole. The numbers are *to judge; the other answers are other numbers*, and for the shape the edge, where the opening is 0.25 h everywhere and the hair is as tall.

The Big Bang is 13.787 billion years ago. All of it is laid over the ground at its strength, not added to it. For a place d px right of the Big Bang, with a the power of ten of its years after it (d counted as at least 0.5 px):

| What | Value |
|---|---|
| half height of the opening | 0.25 h × tanh((14 √d + 2) / 0.25 h) |
| a tick's reach | at most 0.8 of that |
| hair | #FFF1D6, 1.3 wide, 9 up and 9 down, strength 0.9 fading to 0 at its ends |
| fog F | 1 to 290,000 years, smooth in a to 0 at 380,000 |
| fade G of the first light | 0 at 380,000 years, smooth in a to 1 at 5 million |
| heat H | 1 at the first second or before, straight in a to 0 at 380,000 years |
| light without the glow, B | F × (0.31 + 0.25 H) + (1 − F) × 0.20 (1 − G)^1.6 |
| glow g | (0.72 e^(−d/8) + 0.20 e^(−d/44)), going smoothly to 0 from d = 120 to 240 |
| strength at height y | (B + g (1 − B)) × e^(−1.9 o²), going smoothly to 0 from o = 0.6 to 1.3, where o is y over the opening's half height |
| color | with A = G B / (B + g) and W = 0.8 H F + g, at most 1: red 255 − 40 A, green 178 + 54 W − 56 A, blue 82 + 104 W − 44 A |
| the line in the fog | its strength × (1 − 0.75 F) |
| words and ticks over the light | their color moves toward #FFEBC2 by twice (1 − G)^1.6, at most all the way. A label's strength is then the row's to the power of 1 − half of that. |
| light left behind | fades over 450 ms |

- **Clouds** are soft noise c, from about −1 to 1, none at the light itself and whole from 70 px on. They multiply the fog's light by 1 + 0.62 c, or 1 + 0.37 c where c is above 0. They multiply o by 1 − 0.17 F c. They tear the wall by reading F at a + 0.1 c, and the wall itself adds 0.64 F (1 − F).
- **The noise** is five sizes of soft value noise, 6 to 96 knots across a tile, each 0.52 as strong as the one before. A tile is a stretch of time, a power of two of seconds that covers 640 to 1,280 px, blended with the next larger one, so the clouds stay with the ruler. Two copies drift past each other at about one tile step a second, of 256 to a tile. On a journey c goes to 0, by a factor of e every 90 ms.
- **Stars** are 230 sparks at 100 million × 32^(u^0.8) years, u random from 0 to 1 and the same every time. Those after 280 million years have a 45 percent chance of being a galaxy, five grains in a tilted oval 10 by 3 px. A star's radius is 0.55 to 1.3, white-gold when bright and bright gold when not. The first are at a third of their strength, those from 280 million years on have all of it, they fade out from 1 to 3.2 billion, and they lie anywhere in the opening, most near the line. The widest views show about half, at three quarters of the size.

### Things on the line

*To judge, with the behaviors under "What is on the line"; the other answers are other numbers.* `tuning.ts` says what a larger or smaller one would do. Here R is the reach of the tallest tick, 72, and T is the gap between it and what is first under it, the numbers or the photos: 10, and up to 22 from room that is too little for a lane and that the pictures leave.

| What | Value |
|---|---|
| lanes, yours | as many as fit, at most 6. The shape in lane k stands R + T + 48 + 28 k below the line, k from 0, and lower by the photos' row when there is one: the taller the pictures, the lower. |
| lanes, history | as many as fit, at most 4. The shape in lane k stands R + 43 + 28 k above the line, and up to 10 higher where that costs no lane. Held sideways R + 35. Where a name reaches the words at the top it is gone within 6 of them, and whole at 22. |
| size | a share of the 13 px and the thicknesses here. With u the natural log of how much closer one is than where the thing came in: 0.64 × e^(0.34 u − 0.085 u² / U), up to 1.35 for a moment and 1.3 for a span. U is where it gets there, 2.9 and 2.8 (a factor of 19 and 16). For a span it is where one begins to go through it, if that is later, but at most 4.2 (a factor of 65), and the two rates change so that they still end at 1.3. It is multiplied by 0.5 to 1 while it swells, evenly in the zoom's log over the first factor of 1.7. So it begins at 0.32, about 4 px. |
| what one goes through | goes at 30 times 390 wide, or sooner where its lane is given to something else, or later where it had no room for its name before: at 3, 9, 27, or 81 times that, or with an hour across. It begins to at 2.5 times 390, or 1.5 where it goes sooner, or once it has come in in full where that is later. With v the natural log of how much closer one is than that, its size is multiplied by e^(0.17 v + 0.026 v²), up to 1.8, and its strength is 1 − t^1.5, where t is the share of the way in the zoom's log. |
| size of numbers, and of names under pictures | up to 1.1, at an even rate of 0.17. A number begins where it parts from its neighbor, and swells from 0.5 of its size as it fades in. The number that parts from none is 1.1 where a life is two numbers and closer, and shrinks to 0.64 as one goes 24 times further out. A life counts as at least 30 years for that, so one trip is no smaller. A name under a picture is 0.5 of its size where it has no room, and swells as its room opens. |
| name | baseline 7 above its shape, times its size up to 1.1, starting at the shape's left end, cut at 170 with "…", at a size of 1. It stays 16 from the screen's edge while its shape runs off, and never passes the dot, but by what it swells as one goes through it. |
| row of numbers | the middle of the ring is R + T + 11 below the line, and lower by the photos' row. It stands around its time, also at the dot. The ring is 22 tall and 13 wider than the number, at least 22, all times its size, and 1 px, in dim. The number's baseline is 4.5 below the middle, times its size. |
| photos | their row begins at R + T and is 3 taller than its pictures. A picture is as tall as the room without its lanes, at most 87. The lanes get half the room, or all that such pictures leave. Under 36 there is no row. That is 87 on 390 by 844, 71 on 375 by 667, 70 on 390 by 664, and 63 on 320 by 568. Its width is 0.78 to 1.2 of that, cut evenly from the photo. Corners 4, strength 0.8, and 1 when lit, with an edge 0.75 thick in label gold at 0.3. |
| a moment's name | its baseline 17 under the picture, and as much higher or lower as its letters are smaller or larger, its middle the picture's. It is cut at 130 with "…". It is gone at 14 from the next name or number and 4 from the next picture, where it is 0.5 of its size, and whole at 46 and 36. It stays 16 from the screen's edge, but not past its picture's, and fades as the second half of the picture leaves the screen. Two pictures of one moment begin to both have it from 240 apart. |
| a stack | the second picture turned 5° left and 0.06 of its height aside, the third 4° right and 0.065, both at 0.93 of the size, each with 1.5 of ground around it. The number is Jost 400 at 12, in a ring 18 tall, 5 inside the picture's lower right corner. |
| stacks join | they begin to slide when their middles are 1.2 heights and 18 px apart, and are one a factor of 1.5 in zoom later |
| spread out | at most 4 across and 104 wide, 6 apart. Held sideways 6 across and 74 wide. Out in 460 ms, each 14 ms after the one before, back in 320. The line puts them back once it has moved 24 px, a zoom by a factor of e counting as 120. |
| a photo is loaded | after 200 ms on the screen, 6 at once, over an empty frame in dim at 0.35, and comes in over 350 ms. After a failure in 4 s, doubling up to 60. |
| held sideways | up to 440 tall. T is 6 with photos. The last lane's shape is at least 4 above the foot, which is 16 from the edge or the safe area, whichever is more. With photos there is one lane, and the pictures have the rest, but end above the touch area of the "+" and the "?". In a row lower than the top of that, names, numbers, and dots keep 14 beside it, and fade over 24. Lines run on. |
| guidance row, held sideways | its right end 8 from the sound control, 38 under the wordmark's top, lines 15 tall. Up to 840 wide the spacing is 0.04 em. The return and "close" take a touch 44 tall. Up to 700 wide the name of the time in view is 14 px. |
| "and 3 more" | 16 from the left, its baseline 20 below the last lane's shape. Where a finger 22 below its letters would find the "?", such as on a small phone or with photos, it stands 73 from the left, 26 beside the "?". Held sideways it ends 14 beside the touch area of the "+", level with the last lane's name, which keeps 28 before it. |
| room | from 14 below the name of the time in view to 14 above the guidance row. Held sideways from 7 below the underline of the return text, so 94 from the top, whether or not it shows. The furthest name of history needs 18 over its shape, and "and 3 more" 22 under the last lane. The header and the guidance row have set heights (1.2143, 1.5, and 1.5 of their sizes), so that a font still loading changes no lanes. On 390 by 844 that is 6 lanes and 4 of history, on 375 by 667 and 390 by 664 it is 4 and 3. With photos, a person has 4 on 390 by 844, 2 on the other two, and 1 on 320 by 568. On 320 by 568 history has 1. |
| your shapes | bright gold, strength 0.92, dot radius 3, span 2 thick |
| history's shapes | label gold, strength 0.85, dot radius 2.5, span 1.5 thick |
| loose event | 5 thick, a dot under 6 wide, turning into a stretch by 18 |
| least gap in a lane | 14 |
| an unknown end | fades out over 70 |
| numbers | gold, strength 0.85. They join when closer than 44. A plain dot has radius 2.5. |
| whole life | one number once the life, counted as 30 years at least, is under 80 wide. The stretch over it is bright gold, 3 thick, at least 5 wide, 4 above the ring, or 1.5 under it when there are photos, from the first to the last of it, and comes in once it is under 50, whole by 35. |
| fading | over a factor of 1.5 in zoom, at both ends. Out evenly. In, with t from 0 to 1 in the zoom's log, 1 − (1 − t)^1.5, but evenly for a moment that comes as its picture goes. Nothing shows for less than a factor of 3. |
| chapters | from 20 years across 390 px. The further lanes change a factor of 1.5 apart. One lane is for moments first. |
| a loose moment | gives way at 1 screen, leaves at 2. Loose is more than 25 hours long. |
| a span | gives way at 3 screens, at 6 when it is over and in a further lane. The nearer lanes give way a factor of 2.25 apart. |
| history | is gone through as a person's own is, and leaves within 8 px of the dot, and within 8 px of the light |
| a finger | reaches 22. Two things within 8 of equally near are both meant. |
| while something is open | history at 0.3, a person's own things gone. While adding, both gone. While a finger rests on the line, both at 0.3. Easing by a factor of e every 160 ms, and every 50 ms for a person's own things as they go, so that no words print over them. |
| an opened thing's mark | on the line itself, bright gold, 3 thick or a dot of radius 3.5, with a glow reaching 14: twelve layers from 14 down to 3, each at 0.025 |
| its words | from R + 20 below the line, 28 in from the sides. Centered, or from a straight left edge past 160 letters. They fade over 0.45 s, name first. |
| slide to a new lane | 700 ms, smooth. What was just placed stays lit for 1.6 s, and gets its name over the last quarter of its way. |

### Adding

*To judge, with the behaviors under "Adding something"; the other answers are other numbers.*

| What | Value |
|---|---|
| photos picked | 84 square, one alone 168, 64 in the row while they are asked about. More than 12 are a number, 24 px bold gold |
| marks for many photos | places within 3 px are one dot, radius 1.8 for one photo up to 4.2 for 32 or more, bright gold at 0.7 to 1 |
| sending many | 2 photos at once. After 2 misses in a row the others wait, and one tries again after 5, 10, 20 and 40 s, then every 60 s. Refusals count when they are 5 s apart, and 3 stop it |
| the sign that puts it up | drawn at 26, 46 high and 64 wide to a finger, 44 high over a keyboard on a low screen. It breathes over 2.4 s down to 0.35 |
| a date offered from the title | after 500 ms without a letter, 14 px muted gold, 12 px past 16 letters, with a plus of 13 or 11. The way back is drawn at 20 and 44 wide to a finger |
| hold | 500 ms. Sliding 130 px up or down lets go. |
| a finger's width | 26. Within 22 of the dot it means now. |
| the instrument glides up | over 0.7 s. From the top it keeps the safe area or 24, whichever is more, then R + 30 for the ruler's labels and the tallest tick, then the line, then R + 14 below it. When the keyboard leaves under 520 of the screen it keeps 36 below the line, so the labels stay and the feet of the tallest ticks go. Under 300 it keeps nothing. Over a keyboard, past 160 letters, the line is 38 from the top, or 18 under the safe area, and keeps 26 below. |
| what cannot be taken back | answers after 0.6 s |
| something from just now | is shown 120 px from the dot |
| "On the line." | stays for 4 s |

## The prototype

`index.html` is the prototype: one file with no build step, made on 2026-08-29 so the idea could be shown and touched without Xcode. The concept and the etymology come from Alex's 2025 iOS attempts (`~/dev/kairoscope` and `~/dev/kairoscope-2.0`, see `kairoscope-2.0/docs/PRD.md`). It is served at `/`, and it stays the reference for anything *settled (Alex, 2026-08-29)*, but for the tick, which Alex changed on 2026-12-27. Its two limits, 3,000 years across a screen and travel within 250,000 years, were never design choices. The original Claude artifact (https://claude.ai/artifact/FN6fMXDwoAzztx2bhsGXnG) is a mirror that may lag.
