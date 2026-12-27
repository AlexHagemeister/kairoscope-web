# Kairoscope (web)

An instrument for observing the lived moment. A full-screen visualization of time as a stream of gold ticks flowing right to left through the present, which sits as a fixed gold dot on the timeline. Pinch or scroll to zoom from milliseconds to millennia, drag to look into the past or future, double-click to return to the present.

- `VISION.md` says what Kairoscope is and where it could go. `CLAUDE.md` says how agents build it.
- `index.html` is the prototype: one self-contained file, no build step, no dependencies beyond Google Fonts. It stays live until the full app replaces it.
- `DESIGN.md` explains the visual metaphor's laws, the design sensibility, and the tick system. Read it before changing the visualization. Agents especially: the constraints in that file are content, not styling.

## Run

Open `index.html` in a browser, or serve the folder with any static server (`python3 -m http.server`). Live: https://kairoscope.alexhagemeister.dev

## Deploy

Static site on Vercel. Pushing to `main` on GitHub deploys production; `vercel --prod` from this folder does the same by hand.

## Provenance

Concept and etymology by Alex Hagemeister, carried over from the 2025 iOS attempts in `~/dev/kairoscope` and `~/dev/kairoscope-2.0` (see `kairoscope-2.0/docs/PRD.md`). This web build was created and refined with Claude on 2026-08-29. This repo became canonical on 2026-09-22. The original Claude artifact (https://claude.ai/artifact/FN6fMXDwoAzztx2bhsGXnG) is a mirror that may lag. `CLAUDE.md` carries the agent working rules.
