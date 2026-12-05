# Kilnkeeper — devlog

## v1.0.0 — M6 release (2026-12-05)

The release gate: v1.0.0 ships only if the M5 visual scorecard meets the PEAK bar (no category below 2, average ≥ 2.5) AND the final live playthrough is judged FUN. Both passed, so this is the same game as v0.5.0 with the version bumped and the release tag cut — no gameplay changes.

**Release evidence**:
- **Visual scorecard (M5, active-play captures)**: average 2.6, no category below 2, hero/world/lighting/UI all 3 — PEAK bar met.
- **Final live playthrough (real browser, tap-only, on the live site)**: menu confirmed at v0.5.0 with the live animated workshop; chamber 1 cleared by hand (11 steps, Rank S, wall denial named and free); chamber 4 cleared by hand via the glaze economy (32 steps, Rank A, jar pickup + coat readable); chamber 6 vent blows observed and readable (countdown chip verified live, pot lifted by the blow); chamber 11 played seriously — difficulty judged fair and readable, frustration from genuine routing, not unreadability. Verdict: **FUN GO**, no blocking defects (minor nits: glazed-shelf tint is subtle, mitigated by banner + pips; the vent chip number is a countdown, clarified by its description).
- **Local gates re-run on the release tree**: smoke 189/189, bot all gates (decision bot clears 12 at par; no-glaze fails 4–11; vent-blind fails 6+12; random 0/50; spam/no-input fail), headless render check 71/71 with zero console errors, size sweep at 1280×720 / 2560×1080 / 1080×2340 inspected by eye, docs screenshots refreshed at v1.0.0.

**Known limits (honest list)**:
- Audio is hook-asserted in tests (music lift tiers, SFX bundles) but was not audible in the playtest browser session — verified by instrumentation, not by ear.
- The kiln-mouth arch is mostly behind the room at 16:9 — it reads as a glowing base under the chamber rather than a full kiln.
- Background shelf pots are intentionally dim silhouettes; depth dressing, not interactables.
- Chamber 6 and 11 were not cleared by hand in the final playthrough (2/3 pots each, out of steps) — the solver certifies both at par (32 / 58) and the decision bot clears them via public inputs; the playtest judged them fair, not broken.

## v0.5.0 — M5 PEAK graphics/menu max-out (2026-12-05)

The room no longer floats in a void: it sits inside a dressed pottery workshop. This milestone is presentation + two M4 carry-over fixes; the sim rules are unchanged except where noted.

**What's new in 0.5.0**:
- **Workshop backdrop:** pre-rendered plank back wall, top beam with hanging tools (tongs, paddle, brush, wire cutter), side shelf units crowded with dim finished pots, wood-plank floor, and a brick kiln-mouth arch at bottom center — with animated kiln-flame flicker, two swaying lanterns with warm light pools, and the existing ember motes.
- **Authored detail:** floor tiles get four procedural variants (ash smudge / hairline crack / ash pile / kiln scorch) instead of one repeating stamp; walls cast ledge shadows onto the floor; shelves get plank grain + iron brackets; pots gain lug handles, worn cream painted bands, rib lines (tall), corner studs (square) and a glassy highlight; the keeper gains arms with hands, an apron pocket, a belt with buckle and a dark silhouette outline.
- **Menu/HUD showpiece:** the three pot shapes as the game's mark under the title, animated title ember glow, riveted brick-plate panels, screen fade transitions, authored SVG chevrons on the step buttons, chamber cards with ledge-plank edges + par/pot counts, and per-pot shape pips in the HUD that fill ember as each pot is shelved. Shelved pots breathe occasional ember motes in the room.
- **M4 carry-over fixes:** a pot waiting on a live vent grate is no longer named wedged when the next blow can slide it out (`potWedged` exempts vent cells with a free slide target — this also corrected the solver's pruning, exposing chamber 6's true par of 32; chamber 5 was retuned to par 31 so the curve stays strictly increasing: 9, 19, 27, 28, 31, 32, 36, 37, 44, 47, 58, 71); empty vent blows now fire heat particles + a soft whoosh instead of silence; the coated-shelf sheen is high-contrast (bright gloss streak + lit rim).

**Gates**: smoke 189/189 (new wedged-on-vent + empty-blow unit checks; pars re-certified); bot gates all pass (decision bot clears 12 at par, no-glaze fails 4–11, vent-blind fails 6+12, random 0/50); render check 71/71 (workshop layer, HUD pips, empty-blow bundle asserted) + size sweep at 3 sizes with late-game, fail-state and push motion-sequence captures inspected by eye; live tap-only FUN playtest.

**Known limits (honest list)**:
- The kiln-mouth arch is mostly behind the room at 16:9 — it reads as a glowing base under the chamber rather than a full kiln; the flame tongues peek at the bottom edge.
- Background shelf pots are intentionally dim silhouettes; they are depth dressing, not interactables.

## v0.4.0 — M4 depth systems (2026-12-05)

The two systems seeded at M1 go live, and the campaign is rebuilt around them. Pars re-certified under the full rules: 9, 19, 27, 28, 32, 34, 36, 37, 44, 47, 58, 71 (strictly increasing; budgets stay par + 9).

**What's new in 0.4.0**:
- **Glaze economy (chambers 4–11):** shelves take only their painted shape (round / tall / square) unless coated. Step onto a glaze jar to carry it (max 3, drawn on the keeper's belt); tap the Glaze chip (or press G), then tap a shelf to spend a jar — a glazed shelf takes any pot and shows a glossy sheen. A pot resting on the wrong-marked shelf gets a dashed cream ring, a named toast and a HUD hint. Late chambers duplicate a shelf mark so one pot shape has NO shelf at all without coating — glaze is required, not optional.
- **Heat vents (chambers 6 and 12):** live grates blow on schedule (chevron + pulsing heat + chip countdown). Chamber 6, The Ash Pan, is a vent lift: the tall pot's shelf sits atop a shaft the keeper cannot climb — push the pot onto the grates and let the north blow carry it up. Chamber 12's highway grates blow west every 5 steps across the only north–south route.
- **Solver:** the BFS became an exact A* over (keeper, pots in identity order, jars-taken mask, coated-shelves mask, vent phase) with an admissible pot-distance heuristic and dead-square (pull-reachability) pruning. Coat actions cost 0 steps and are generated only at need. It certifies every par under the full rules and doubles as the one-strategy bot oracle (`allowCoat: false`, `ignoreVents: true`).
- **Chamber order:** The Ash Pan (vent lift + glaze) moved to chamber 6 and Brick Crossing (glaze) to chamber 8 so the par curve stays strictly increasing under the new rules.
- New feedback bundles: jar clink + GLAZE pop, coat brush + sheen, vent whoosh + heat particles, wrong-shelf clunk — all named, all within the input frame.

**Gates**: smoke 185/185 (par certification on all 12 under full rules, shape-only solver finds no solution in any glaze chamber, vent-blind replays fail chambers 6 and 12); bot gates — decision bot clears all 12 at par via public step/coat inputs, no-glaze bot fails chambers 4–11, vent-blind bot fails 6 and 12, random 0/50, spam/no-input fail; render check 68/68 (jar pickup, chip-armed coat via real canvas click, chamber 6 route wins using both systems) + size sweep at 3 sizes inspected by eye; visual scorecard 2.0 average (M4 baseline — M5 owns the PEAK pass); live tap-only FUN playtest.

**Known limits (honest list)**:
- Vents are live in 2 of 12 chambers (6 and 12). Glaze-on + vent-on chambers beyond the Ash Pan exploded the exact solver's state space (4M-state cap); the flue chambers run glaze-only rather than ship uncertified pars.
- Chamber 6's exact solve takes ~40s in tests (vent phase × glaze state) — players never wait on it; the menu demo still cycles chambers 1–3 only.
- Scorecard sits at 2.0 average with no category at 3 yet — that is M5's job (PEAK bar: ≥2.5, hero/world/lighting/UI at 3).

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
