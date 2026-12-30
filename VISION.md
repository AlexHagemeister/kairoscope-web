# Kairoscope: vision

This file describes what Kairoscope is and how it feels to use. It holds intent, not implementation. A sentence belongs here only if no implementation surprise would make you rewrite it. It changes rarely, and only by Alex's decision.

**Operating clause.** When an implementation choice fights an invariant below, stop and surface the conflict. Do not build around it. When a tool turns out not to fit, drop the tool, not the invariant.

The file has three parts. **Core** is what holds no matter what gets built. **Possibility space** is where Kairoscope could go, with nothing in it committed. **Open tensions** are questions that are not settled. When work reaches an open tension, surface it instead of picking a side.

# Core

## What Kairoscope is

Kairoscope is an instrument for observing the lived moment. It shows your life on the same line as all of time. You put your moments and the stretches of your life on it, and zoom to see them up close or against everything that ever happened.

Most software shows a life as a feed, everything stacked. Kairoscope is a line. Distance on the line is distance in your life.

Empty, it is still a clock.

Kairoscope is a mobile app. It is a web app on the phone for now, and a native mobile app is where it is headed, with the web app as its spec. The Mac comes after the phone, as a second home for the same line: a place to sit down, journal, and reflect. For many people it might be the main way in.

## The line

Time flows through a gold dot, which is the present. You can zoom from this second out to the Big Bang, where the line fades into a veil of uncertainty.

World and cosmic history is already on the line: the fall of the Roman Empire, the meteor impact that killed the dinosaurs, the Holocene, the formation of the Earth. The set is curated, and it is there to give you perspective on your own life. It also appears inside your own lifetime, and you can turn it off.

## What you put on it

You add entries to the line. An entry can hold a few words, a journal entry, or photos.

Two ideas help a person think about what they are adding:

- **An event** sits at one place in time. Lunch with a friend. It needs no end time, and it is complete without one.
- **A span** covers a stretch of time. High school, or the time in New Zealand.

Dates are as exact or as loose as the person wants. An entry can have a precise start or end, a rough one ("sometime around 2009"), or no end yet because it is still being lived. Most long spans of a life have no clean start or end, and the line shows them that way. Being precise is optional, and it is never clunky.

Spans can overlap, and the line stays pleasing to look at and uncluttered.

## How people use it

People use Kairoscope however they get value from it. One person organizes their photos on a linear scale. Another keeps a journal or little notes. Another reconstructs their own history to make sense of it. Each person chooses which integrations they have, if any.

## Invariants

Each invariant carries its reason. Work items cite them by number.

1. **The dot is the present, and looking back moves your gaze, not the present.** Reason: you are not reversing time, you are just looking backward.
2. **Only the past is drawn. The dot is the pen.** Reason: the present is what writes the past.
3. **It feels the way it feels in your memory.** Reason: a life rarely has clean dates, and the line does not impose them.
4. **Dates are as precise as the person makes them.** An exact start or end is there for anyone who wants one, and a vague date stays vague however far you zoom in. Reason: some things have a real start and end, and others do not.
5. **You place something. Everything else is optional.** Reason: how much detail matters is up to the person.
6. **Anything you add can be deleted, including anything a sync added.** Reason: it is your timeline, and you decide what stays.
7. **Syncing is a choice.** Photos can arrive automatically or be picked by hand. Reason: people use the line in different ways.
8. **The social side stays out of sight until you want it.** Reason: the interface stays clean.
9. **Only you can see your timeline until you choose to share.** Reason: people put private things on it.
10. **Nothing built now blocks the social direction.** Reason: it is part of the long-term vision.
11. **It is designed for the phone first, and the Mac gets a design of its own.** Every screen and gesture on the phone is made for a hand and a small screen. The Mac comes after it, made for a keyboard and a wide screen, and is not the phone's screens stretched. Reason: the phone is where a moment is caught, and a design that starts on a computer carries the wrong shape into the mobile app. The Mac is where many people would sit down to write and look back.

`DESIGN.md` holds the rules for how the instrument looks, sounds and moves.

## What Kairoscope is not

- A feed.
- Focused on productivity or planning. If people find it useful for that, great.
- Something that nags: no streaks, no scores, no pressure to fill a gap.
- A view of Alex's exocortex. It stands alone.

## Constraints

- A web app on an iPhone cannot read the whole photo library by itself. A person can pick photos, but a sync that adds new photos as they are taken needs a native app.

# Possibility space

Nothing in this part is built or committed. When it is time for one of these, it becomes a work item. Until then it is a direction, not a plan.

**Ways to add something.** These are starting points to try, not decisions:

- Tapping or holding the line could add an entry there, and a quick add button could add one from anywhere.
- The person could then pick the type, event or span, and fill in whatever other details they want.
- Alternatively, there could be no type to pick: everything starts as a point, and stretching it makes it a span.
- Dragging an entry's edge could stretch it. Dragging gets fiddly, especially for long stretches, so typing the dates could always work too.
- How far you are zoomed in could set how precise you are being: by the year when zoomed out, by the minute when close.
- One tap could make an entry's edges rough.

**Photos**

- Kairoscope could be a true second backup of a whole photo library, so someone who deletes a photo or loses their phone still has them all.
- Videos could go on the line too.

**Other people**

- Looking at other people's profiles and their timelines.
- Overlaying someone's timeline on yours: when I was in school, what were they doing?

**Things that could land on the line**

- Birthdays and holidays that approach, pass through the present, and repeat down the years like rings in a tree.
- Calendar events. Calendars are more productivity focused, and this may not be the best format for them, but it could be.
- Something written today about a past time could sit with that time, and remember when it was written.

**Where it runs**

- On the Mac it could be an app, or run in the browser.

**The exocortex**

- The two could connect someday, with Kairoscope as a view of it through time.

# Open tensions

- **What the things on the line are called.** "Entry" is a placeholder. "Mark" is rejected.
- **Whether event and span are two types or one thing in two shapes.** Either way, a person can think in events and spans.
- **What an entry looks like before you open it.**
- **How overlapping spans stay uncluttered** when a life has many of them at once.
- **Whether the line ever brings the past to you,** or always waits for you to look.
- **Automatic sync versus a line that means something.** A whole photo library can bury the entries a person placed by hand.
- **Whether Kairoscope promises to be a backup.** Storing photos is cheap. Being the place someone's only copy lives is a serious promise.
- **How one writes on the Mac:** on the line itself, as on the phone, or on a quiet page with the line beside it.
- **Clean and quiet versus social.** Other people's timelines add exactly what the interface leaves out.
- **How recurring things work,** and whether they are events or spans.
- **Which history is on the line by default,** and whose history it is.
