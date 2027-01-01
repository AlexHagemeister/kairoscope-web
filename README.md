# Kairoscope (web)

An instrument for observing the lived moment. Your life on the same line as all of time: ticks flow from right to left through a gold dot, which is the present. Pinch to zoom from a millisecond out to the Big Bang, drag to look back, double-tap to return. The history of the world and the universe is on the line already. Sign in (by invitation for now) to add your own moments and stretches of time, with words and photos, as exactly or as loosely as you remember them.

It is made for the phone. A native iPhone app, begun in `ios`, will take over from this web app, and keeps its design and everything under the screens.

- `/app` is the app. `/` still serves the prototype, `index.html`: one self-contained file, no build step, no dependencies beyond Google Fonts. The app moves to `/` when Alex says so.
- `VISION.md` says what Kairoscope is and where it could go. `CLAUDE.md` says how agents build it.
- `DESIGN.md` is the specification of how it looks, sounds, and moves, with what Alex has settled and what waits for him. Read it before changing anything a person sees or hears.
- `src/core` holds the logic a native app takes as it is: time, the ruler, the layout, dates in a person's own words, and the curated history.
- `ios` is the iPhone app, in Swift. `CLAUDE.md` says how to build and check it.
- `src/app/api/v1/API.md` is the contract for reading and saving entries, for the web app and a native one alike.

## Run

With [Bun](https://bun.sh) and Node 24: `bun install`, then `bun run dev`, and open http://localhost:3000/app. `bun run typecheck`, `lint`, `test`, and `build` are what CI runs. The prototype also works on its own: open `index.html` in a browser. Live: https://kairoscope.alexhagemeister.dev

## Deploy

Next.js on Vercel. Merging a pull request to `main` on GitHub deploys production. Never deploy by hand, except to redeploy the live version after changing an environment variable.

The database is Postgres on Neon. Change `src/server/db/schema.ts`, then run `bun run db:generate` to write the migration and `bun run db:migrate` to apply it to the development database. `bun run db:migrate:prod` saves a dump in `~/kairoscope-backups`, then migrates production. `.env.example` lists the variables and the files they go in.

## Provenance

Concept and etymology by Alex Hagemeister, carried over from the 2025 iOS attempts in `~/dev/kairoscope` and `~/dev/kairoscope-2.0` (see `kairoscope-2.0/docs/PRD.md`). This web build was created and refined with Claude on 2026-08-29. This repo became canonical on 2026-09-22. The original Claude artifact (https://claude.ai/artifact/FN6fMXDwoAzztx2bhsGXnG) is a mirror that may lag. `CLAUDE.md` carries the agent working rules.
