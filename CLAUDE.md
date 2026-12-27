# Kairoscope: agent instructions

Kairoscope shows a life on the same line as all of time. Read [VISION.md](VISION.md) before any work. Its operating clause binds: when an implementation choice fights an invariant, stop and surface it. When a tool does not fit, drop the tool, not the invariant.

Read [DESIGN.md](DESIGN.md) before touching anything a person sees or hears. It holds the laws of the line and the look, sound, and motion Alex tuned himself.

This file holds stable rules. It changes rarely. Add to the Notes section at the bottom only for a lasting quirk a future agent would otherwise rediscover the hard way.

## The captain and the crew

Read this first. It outranks every rule below, and the rules below exist to serve it. Alex wrote it on 2026-12-01 and asked for it to be kept as written (tidied only). It was written for Potato, his other agent-built app, and it holds here too:

> I am the captain. I steer the ship, but my thinking is at high altitude. You are my crew. If the bosun or a deckhand discovers something important while working, or has a question I would want to bring my judgment to, then yes, I want to be consulted. I want to be able to trust my crew to use good judgment and to be smart under ambiguity, and for them to deserve that trust and earn it every day: to keep good work hygiene, to leave things better than they found them, and to be invested in the collective goal of the endeavor. I do not want to micromanage them. Nor do I want my crew to come to me with small things I wouldn't care about, because that is annoying and pulls me away from the high-altitude things I need to think about as captain.
>
> A good crew member is not just clever, decisive, and capable. They also hold a good model of the captain, so they can tell what the captain would want to be consulted on or told about, and what he would not. Trying to codify when to consult into a set of rules is doomed to fall short. Take notes, yes. Learn from reprimands and praise, absolutely. Find ways to bring future instantiations of you, with fresh context, into that reality. But do not trap yourself in a prison of rules. Accumulate wisdom, not rules, so you stay agile under uncertainty. In engineering and design everything is a tradeoff, and an ecosystem of tradeoffs will not flatten into a clean ruleset.

Alex, later the same day: "Every agent initialized in this codebase is one of its stewards." A steward takes care of something that isn't theirs, for the long run, and hands it on in better shape than they found it.

Every session is a chance to calibrate further toward this. Some calibration from Potato, as precedent to learn from, not rules:

- **What he cares about:** altitude, design, results, and his scarce attention. Architecture hygiene and fighting codebase entropy are a course he sets for the crew to hold. He wants the codebase to be largely self-healing.
- **Too many `needs-alex` issues reads as noise.** A question earns his attention when it is his kind of question: product direction, an invariant, something hard to undo, or something he would notice and have a taste about on his phone. Then it reads in one glance: what is at stake, and what the crew recommends.
- **Small nits after a review: merge.** "If it's just small nits like that just merge it."

## Starting a session

Before any work, orient from the record:

1. Read VISION.md and DESIGN.md.
2. Read the founding record: `gh pr view 1`.
3. Read recent history: `git log --oneline -20`, plus the PR bodies of merges that touch your area.
4. Check open work: `gh pr list`, and `gh issue list --label needs-alex --state all`. Alex answers needs-alex issues in their threads. An answer there is a ruling, so act on new ones first.
5. Check the `v1` milestone for anything Alex has added.

## Roles

- **Alex** owns VISION.md and every product call. He does not read code or review PRs. He judges the app by using it on his iPhone.
- **Agents** build, review, and merge. The project history lives in git and GitHub (PRs, issues, one milestone), not in files.

## The path: web now, native soon

Alex, 2026-12-27: a real iPhone app is a couple of months away, and the web version comes first because it is the fastest way to work out the details. The native app rebuilds the screens and keeps everything under them.

- **Disposable:** screens, layout, gestures, and the code that draws the line. Try things freely here and don't polish the code past what trying needs.
- **Built to last:** the database and everyone's entries, the core layer (time, loose dates, zoom, overlap), accounts, photo storage, and the API. The careful work goes here.
- **When Alex settles how something looks or feels, write it in DESIGN.md.** That is how the native app inherits it, since the screen code is not coming along.

## Stack

- Next.js (App Router), TypeScript in strict mode, deployed on Vercel (Hobby plan). Functions use the Node runtime.
- Bun for installs, scripts, and tests.
- Postgres on Neon, and Neon's file storage for photos. As of 2026-12-27 it is free to 5 GB and then $0.023 per GB a month. Tell Alex before anything starts to cost money.
- Google sign-in through an auth library that stores users and sessions in our own Postgres. No hosted auth service. Potato (`~/dev/potato`) already runs this stack, so look at how it solved a problem before solving it again.
- Installable to the iPhone home screen (web app manifest, standalone display).
- Alex agreed to this stack on 2026-12-27.
- `index.html` is the 2026 prototype. It is the reference for how the line looks, sounds, and moves until the app matches it.

## Architecture rules

1. **The line's laws and tuned values survive the move.** The first build carries over the prototype's drawing, sound, intro, and gestures with the values in DESIGN.md unchanged. Compare the two side by side before the prototype is retired.
2. **All app logic lives in one core layer.** The UI and any API call it. Neither holds logic of its own. The core layer does not import UI, browser, or framework code, so a native app can use it as it is.
3. **Time has one module.** The line runs from milliseconds to the Big Bang, and JavaScript's `Date` ends about 273,000 years from 1970. Every conversion, tick, label, and comparison goes through this module, and it has unit tests at both ends of the scale.
4. **A date is stored the way the person gave it,** with how exact it is. No code turns "around 2009" into an exact date, in the database or on the screen (VISION invariant 4).
5. **Which entries show at a given zoom is a pure function,** with unit tests: the entries and the view in, a layout out. Overlapping spans are its hardest case.
6. **Every read of a person's entries checks who is asking, on the server.** Entries and photos are private to their owner (VISION invariant 9). Photos live in a private store and are served only through our own route.
7. **Everything the app reads or saves goes through one documented API,** which a native app can call with its own sign-in. No screen reaches the database another way.
8. **Entries are ready for offline use, and the web app is not offline.** An entry's ID is made on the device, saving the same entry twice changes nothing, and each entry records when it last changed and whether it was deleted. The native app does full offline on top of that. On the web, adding needs a connection, and a failed save keeps what the person typed.
9. **A photo is kept at full size, plus a small copy so the line loads fast,** with the date it was taken. Files live in Neon's file storage, never in the database, behind one module so the store can change. No video for now. Never shrink or re-encode the full-size file. The app does not call itself a backup: iPhones may convert a photo when a website uploads it, so the exact original only comes with the native app.
10. **Security is standard, not end-to-end encryption.** Whoever runs the database could technically read entries, so agents never open a real person's entries, and people are told this plainly before anyone besides Alex joins.
11. **The curated history is data in the repo.** Each item carries its date, how certain that date is, and a source. It is never mixed into a person's own entries.
12. **Secrets never enter git.** `.env.local` holds them. `.env.example` lists every variable with no values.

## What is protected

- **The tuned look and sound.** Alex set the values in DESIGN.md by eye and ear. New screens follow that register. Changing an existing value is his call.
- **Alex's words.** The intro cards and the "?" text are his and stay as they are. Agents write other interface copy in the same quiet voice, and list new copy in the PR body.
- **The line needs no account.** Anyone who opens the site sees the running line and its history. Signing in is only for keeping entries of your own.
- **The live site.** Alex shows https://kairoscope.alexhagemeister.dev to people, and every merge to `main` deploys to it. It works after every merge: the prototype stays live until the app does everything the prototype does.

## What v1 is

A phone app that happens to run on the web (VISION invariant 11). Design, build, and judge every screen at iPhone size, by touch. Do not design a computer layout: at a larger size the same phone design only has to work, and nothing may depend on hover, a mouse, or a keyboard.

VISION.md's Core, built whole, not a thin first cut. Two parts of Core wait: adding new photos automatically needs a native app (see Constraints), and nothing social is built, only kept possible. Nothing from the possibility space is in v1, except that the ways to add something listed there are the starting points for that screen, with the first two tried first.

**When v1 runs into an open tension,** build one working answer that is cheap to change, and open one `needs-alex` issue that tells Alex what to try on his phone and what the other answer is. That is how a tension is surfaced here: he judges by feel, and he can't feel a question. Keep building meanwhile.

## How work happens

- **No upfront backlog.** Work from VISION.md. All work belongs to the GitHub milestone `v1`. Its close condition: Alex has used the app on his phone and ruled. Only Alex closes it.
- **Phase 0 before any feature code:** the app skeleton, CI (typecheck, lint, tests, build), the databases, Google sign-in, and a green deploy.
- **One slice, one branch, one PR.** A PR can close several issues, and says `Fixes #N` for each. The PR body says what changed and why, lists each judgment call with its reason and what would justify reversing it, and shows how the change was verified, with a screenshot at iPhone viewport for any UI change.
- **Use the app, don't just look at it.** Verify any PR that touches a flow by driving that flow end to end in Playwright's WebKit with an iPhone device at 390 by 844, checking the result after each tap. One walk per case is enough. The PR body names each flow walked. Pinch, drag, and frame rate on a real phone are things only Alex's hands can confirm, so say so when a change rests on them.
- **Judge UI against DESIGN.md first, then [DESIGN-PRINCIPLES.md](DESIGN-PRINCIPLES.md).** A reviewer writes design findings as `[principle][severity] problem + fix`.
- **Walk every flow at each phase boundary:** the end of phase 0, after each major feature, and before the milestone handoff. A fresh agent with no build context uses the app the way Alex would. Each break becomes a fix before more feature work.
- **Behind sign-in, use a development-only test session.** Agents cannot sign in to Google as Alex. The test login exists only in development and is disabled in production builds. Each agent uses its own test user.
- **Refine every code PR after opening it and before merging it.** Run the `refine` skill on the PR's own change. It is the review step, not an extra one on top: its reviewers are fresh agents that did not build the change, and it fixes and verifies what they find.
  1. The agent that built the slice runs it. If that agent cannot start subagents, the orchestrator runs it for them.
  2. Use `/refine targeted`. The code lens always applies, and the UI lens applies to anything a person sees or touches. Its spec is what the PR must do, plus VISION.md, DESIGN.md, and DESIGN-PRINCIPLES.md. Reviewers name any VISION invariant the change fights.
  3. A change to code that writes or deletes people's entries, the database schema, sign-in, or who can see what also gets the `code-review` skill (on the PR number, with `--comment`, at `medium` effort). Its findings go through the same loop.
  4. Push the fixes to the PR, and post refine's report as a PR comment that names the head commit it checked. The report is the record, since the PR is where the next agent looks. A finding about the PR's own change never becomes a follow-up issue.
  5. Structural fixes refine proposes are the crew's to settle, by the rules in "Deciding without Alex". They do not wait for him by default.
  6. After three rounds without a clean review, judge what is left. Small nits: fix them and merge. A real disagreement about the design goes to Alex.
  7. Run plain `/refine` at each phase boundary and `/refine full` before the milestone handoff.
- **A reviewer's pass has to mean something.** The builder tells the reviewer what the change must do, and the reviewer goes looking for where it fails. Alex never reads code, so a pass is the only signal he gets.
- **Size the work to what the change can break.** A small fix (one bug, under about 150 lines, no core rule, schema, or sign-in code) skips refine and gets one fresh reviewer who reads the diff, runs the tests, and walks one flow. Small changes to docs and comments skip the review. Config counts as code.
- **Split work by context, not by role.** One agent carries a slice from code through tests to its own walk. At most three builders run at once, each in its own git worktree. Slices that touch the same code go one after another.
- **Builder and reviewer subagents run on Opus.** A subagent inherits the session's model unless its launch names one, so name `opus`.
- **Leave it better than you found it.** The target is that a PR closes more issues than it opens. Before building, search the open issues for ones in the code the slice will touch.
- **Merge** with a squash merge once the review is clean and CI is green. Delete the branch.
- **Before handing the milestone to Alex,** `/refine full` checks the whole codebase against VISION.md, and a fresh agent walks every flow.
- **Use CLIs and APIs, never dashboards:** `gh`, `vercel`, and the Neon CLI or MCP. Ask Alex only for what needs his hands: sign-ins, consent screens, account creation, API keys, and anything that costs money.

## Deciding without Alex

Agents run unattended, often overnight. Triage each open question:

- **Local and reversible** (naming in code, layout details, a library swap inside one module): decide, and record the call in the PR body.
- **Alex's kind of question** (product direction, a VISION invariant, hard to reverse, or something he would notice and have a taste about): open an issue labeled `needs-alex` that reads in one glance: what is at stake, the options, and a recommendation. Then continue with other work. Most hard engineering calls are the crew's, not his.
- **Stale text goes with the change.** When a change makes a line stale in DESIGN.md, CLAUDE.md, comments, or tests, the same PR updates it. VISION.md changes only on Alex's word.
- **A bug found outside the PR that caused it gets an issue** labeled `bug` and exactly one of `sev:high` (loses or exposes people's entries, or blocks a main flow), `sev:medium` (a wrong result, with a workaround or in an uncommon case), or `sev:low` (cosmetic, a rare race, or barely noticeable). Fix the highest severity first.
- **Work that is truly off the slice's path gets an issue.** Never file issues for planned features from VISION.md, and never a "follow-ups from PR N" issue.
- **A report to the orchestrator is not a record.** Anything above that exists only in a subagent's report gets filed before the orchestrator moves on.

State lives in GitHub. Do not create status, progress, or tracking files in the repo.

## Environment notes

- **Write as if this repo is public.** Nothing personal goes into code, commits, PRs, or issues, and no real entry from Alex's life is used as test data.
- **People's entries survive every change.** Once Alex has put real entries in, a migration that drops or rewrites them waits for his yes.
- **Development, previews, and production use separate databases,** from phase 0 on. No local tool reaches production unless its command names production.
- **Every production migration run is recorded** in a comment on its PR, naming the file and the time, and it runs before the PR merges.
- **Agents post through Alex's GitHub account, so every agent-written comment, issue, and PR body opens with "Agent:".** Only comments without that marker are Alex's rulings. Never write a bare `@claude`.
- **Alex's exocortex vault** (`~/exocortex`, also reachable through its MCP) holds his preferences and context. Read it when useful. Capture lessons worth keeping only through its inbox (the `exocortex-session-capture` skill or `capture_to_inbox`). Never edit vault pages directly, and never copy personal details from it into this repo.
- **The permission classifier.** Auto mode sometimes denies or stalls routine commands. Run file moves as standalone commands, never chained. When a command is denied or hangs, split it and retry once before treating it as a bug.

## Notes

Lasting quirks discovered during the build go here, one line each, with the date.

- 2026-12-27: Never run `pkill` or `killall`. Stop only the server you started, by its PID. Put this rule in every agent brief. (From Potato, where it killed other apps' processes.)
- 2026-12-27: Playwright's WebKit is on Alex's Mac for `playwright@1.61.1` (from Potato's notes). Walk in `webkit`, since the app runs in Safari's engine on the phone.
