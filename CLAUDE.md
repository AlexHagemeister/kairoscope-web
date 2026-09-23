# Kairoscope (web): agent instructions

Read `DESIGN.md` before touching `index.html`. It holds the metaphor's laws (the dot is the present and lives on the timeline; only the past is drawn; the present alters nothing that passes through it), the tuned sound parameters, and the list of things deliberately absent. Those are content rules, not styling. A change that breaks one is wrong even if it looks fine.

## Shape of the project

- `index.html` is the whole app: one self-contained file, Canvas 2D, one requestAnimationFrame loop, Web Audio synthesized in-file, no build step, no dependencies beyond Google Fonts.
- Deployed on Vercel as a static site (`vercel.json` only sets clean URLs and a header). Pushing to `main` deploys production.
- A Claude artifact copy exists at https://claude.ai/artifact/FN6fMXDwoAzztx2bhsGXnG. This repo is canonical as of 2026-09-22; the artifact is a mirror and may lag.

## Working rules

- Keep it one file until there is a reason not to. Splitting CSS or JS out is a decision for Alex, not a tidy-up.
- Every visual or audio tuning value in `DESIGN.md` was set with Alex looking or listening. Change them only with him in the loop, then update `DESIGN.md` in the same commit so the file keeps saying why.
- New copy on screen (hints, help overlay, intro cards) is Alex's voice. Draft it, show it, do not ship it unreviewed.
- When adding anything, the bar from DESIGN.md applies: does it serve observing the moment, or does it serve the interface? The second kind loses.
- Verify in a real browser after any change (serve the folder, open it, watch the dot, zoom through several tiers, unmute). A diff that reads fine can still break the feel.

## Lineage

Concept and etymology: Alex Hagemeister, from the 2025 iOS attempts in `~/dev/kairoscope` and `~/dev/kairoscope-2.0` (PRD at `kairoscope-2.0/docs/PRD.md`). Web build made with Claude on 2026-08-29, moved to this repo 2026-09-22. Where the product is headed is written in the help overlay text inside `index.html` ("Where does this go from here?").
