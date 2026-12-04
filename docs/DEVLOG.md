# Kilnkeeper — devlog

## v0.3.0 — M3 feel & juice (2026-12-05)

Every event now fires its full feedback bundle. The sim is unchanged — this milestone is all presentation.

**What's new in 0.3.0**:
- Plain steps kick ash dust at the keeper's boots; pushes drag a scrape streak behind the pot with a clay-bite hit-stop.
- Wall vs pot-blocked denials sound different (brick thud vs clay clink) so the reason is audible before the toast is read — still always named, still free.
- Restarts get their own bundle: broom whoosh + fresh bell, soft flash, ash burst at the start cell, and a toast that names the reset.
- Shelves glow by state: an empty shelf shimmers faintly at its painted mark; a shelf holding a shelved pot breathes ember light onto the ledge — readable in one still frame.
- The generative workshop music lifts in three tiers as pots shelve (0 pots: 1 voice; 1 pot: 2 voices up an octave; 2+ pots: 3 voices, two octaves + bass root) — asserted in the render check.

**Gates**: smoke 174/174 (sim unchanged); bot gates — solver clears all 12 at par, random 0/50, spam/no-input fail; render check 62/62 (new M3 assertions: step dust, pot-blocked denial, restart bundle, shelf glow state, music top tier) + size sweep inspected by eye; live tap-only FUN playtest.

**Known limits (honest list)**:
- Glaze and vents remain locked in the UI until M4 — the "?" slots still name their locks.
- Shelf glow is presentation only; shape-matching arrives with glaze in M4.

## v0.2.0 — M2 chamber craft (2026-12-05)

The campaign grows from 3 chambers to 12, each hand-crafted with its own room identity and a BFS-certified par in a strictly increasing difficulty curve: 9, 19, 27, 28, 30, 33, 34, 36, 44, 47, 56, 69. Budgets stay at par + 9 so every rank band (S/A/B) is reachable and flailing still fails.

**What's new in 0.2.0**:
- 9 new chambers: The Long Shelf (long carries around a brick block), Three Corners (a shelf in every corner), Brick Crossing (a brick spine splits the room), The Gauntlet (wall stubs guard the shelves), The Ash Pan (pots rest in walled pans), The Winding Flue (the long way round), Twin Kilns (two kiln mouths), The Long Way Round, and The Master Firing (par 69 finale). Every chamber teaches or tests one idea — corners, crossings, stubs, pans, flues — before the next combines them.
- M4 seeds planted: vent grates drawn in the floors of chambers 6, 9, 11 and 12 (inert until M4 gives them a schedule), shelf shape-marks everywhere (glaze will make them matter in M4).
- The menu now shows the game version ("Kilnkeeper v0.2.0 — 12 chambers") so the live build is verifiable by eye.
- The attract demo cycles the first three chambers only: late-chamber solver paths take seconds of BFS to compute, and a menu must never freeze for the demo.

**Gates**: smoke 174/174 (12 chambers, strictly increasing pars, par certification on every chamber, seeded glaze + vent rules); bot gates — the solver clears all 12 chambers in exactly par steps replayed via public inputs, random-step bot 0/50 per chamber, push-blind spam (4 fixed directions + chase-the-pot) and no-input bots fail everywhere; headless render check 57/57 + size sweep at 1280×720 / 2560×1080 / 1080×2340 inspected by eye; live tap-only playtest on a spread of chambers (early / mid / late).

**Known limits (honest list)**:
- The difficulty curve's last step (56 → 69) is a deliberate finale spike after the 47 → 56 rest, not a smooth ramp.
- Solver BFS on the largest rooms takes seconds (worst ~9s, chamber 8) — tests and the demo cache paths; players never wait on it.
- Glaze and vents remain locked in the UI until M4.

## v0.1.0 — M1 core (2026-12-05)

The first firing. Kilnkeeper is a top-down pottery-kiln push puzzle: one readable verb (PUSH), discrete taps only, solver-certified pars, and a dusk workshop identity — terracotta pots, brick kiln walls, ash floor, ember glow. Built locally as the M1 core of the sprint; not yet deployed.

**What's in 0.1.0**:
- 3 hand-crafted chambers with BFS-certified pars in a strict difficulty curve: First Firing (1 pot, par 9), Two Shelves (2 pots, par 19), The Corner Shelf (3 pots, par 27). Budgets sit at par + 9 so all three rank bands (S ≤ par+2, A ≤ par+8, B otherwise) are reachable.
- Pure deterministic sim (`physics.js`): step/push rules, named denials (wall / pot blocked — denied steps are free and never silent), wedged-pot detection named as post-action feedback, win/fail, score (1000 + 500/pot + 50/unused step), S/A/B ranks, save key `kilnkeeper-save-v1`, clearing unlocks the next chamber.
- Exact BFS solver over (keeper cell, sorted pot cells) with wedged-state pruning; certifies every par and replays through the public `step()` hook.
- Depth systems seeded + unit-tested, locked in the UI: glaze economy (jars, hold ≤3, coat a shelf so it accepts any shape; uncoated shelves accept only their marked shape) and heat vents (per-chamber schedule slides pots standing on vents). M1 chambers run glaze-off (any pot on any shelf) with empty vent schedules; the HUD "?" slots name their locks.
- Presentation: procedural brick walls + ash floor (pre-rendered static layer), shelf ledges with painted shape marks, three pot silhouettes (round/tall/square) with ember glow when shelved and a crack when wedged, keeper in canvas apron + cap with facing brim, drifting ember motes, kiln-glow pulse, vignette. Menu over a live demo (the solver pushes pots behind the panels). Web Audio SFX (scuff / scrape / thunk+chime / thud / knock / bell) + generative music that lifts with pots shelved. Feedback bundles per event; accessibility toggles (shake %, reduce flashing, large text, high contrast).
- Inputs all discrete taps: arrow keys / WASD, wooden step buttons, adjacent-cell clicks. `?chamber=N` / `?unlock=1` deep links (not in player UI). `window.__kiln` hooks for tests and playtests.

**Gates**: smoke 93/93 (push rules, denials, wedged, win/fail, score/rank, par certification 9/19/27, seeded glaze + vent rules); bot gates — the solver clears all 3 chambers in exactly par steps replayed via public inputs, random-step bot 0/50 per chamber (0/500 spot-checked during tuning), push-blind spam (4 fixed directions + chase-the-pot) and no-input bots fail everywhere; headless render check + size sweep at 1280×720 / 2560×1080 / 1080×2340 inspected by eye.

**Known limits (honest list)**:
- No human FUN playtest yet — bots + render check only. The first milestone run owns the real-browser verdict.
- Glaze and vents are sim-tested but locked in the UI by design (M4 unlocks); the solver does not model glaze coating.
- Only 3 chambers ship in M1; the campaign grows in M2.
