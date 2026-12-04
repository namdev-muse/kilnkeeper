# Kilnkeeper — devlog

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
