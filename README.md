# Kairoscope (web)

An instrument for observing the lived moment. A full-screen visualization of time as a stream of gold ticks flowing right to left through the present, which sits as a fixed gold dot on the timeline. Pinch or scroll to zoom from milliseconds to millennia, drag to look into the past or future, double-click to return to the present.

- `VISION.md` says what Kairoscope is and where it could go. `CLAUDE.md` says how agents build it.
- `index.html` is the prototype: one self-contained file, no build step, no dependencies beyond Google Fonts. The app serves it at `/` until the full app replaces it. The full app is being built at `/app`.
- `DESIGN.md` explains the visual metaphor's laws, the design sensibility, and the tick system. Read it before changing the visualization. Agents especially: the constraints in that file are content, not styling.
- `src/app/api/v1/API.md` is the contract for reading and saving entries, for the web app and a native one alike.

## Run

With [Bun](https://bun.sh) and Node 24: `bun install`, then `bun run dev`, and open http://localhost:3000. `bun run typecheck`, `lint`, `test`, and `build` are what CI runs. The prototype also works on its own: open `index.html` in a browser. Live: https://kairoscope.alexhagemeister.dev

## Deploy

Next.js on Vercel. Merging a pull request to `main` on GitHub deploys production. Never deploy by hand, except to redeploy the live version after changing an environment variable.

The database is Postgres on Neon. Change `src/server/db/schema.ts`, then run `bun run db:generate` to write the migration and `bun run db:migrate` to apply it to the development database. `bun run db:migrate:prod` saves a dump in `~/kairoscope-backups`, then migrates production. `.env.example` lists the variables and the files they go in.

## Provenance

Concept and etymology by Alex Hagemeister, carried over from the 2025 iOS attempts in `~/dev/kairoscope` and `~/dev/kairoscope-2.0` (see `kairoscope-2.0/docs/PRD.md`). This web build was created and refined with Claude on 2026-08-29. This repo became canonical on 2026-09-22. The original Claude artifact (https://claude.ai/artifact/FN6fMXDwoAzztx2bhsGXnG) is a mirror that may lag. `CLAUDE.md` carries the agent working rules.
