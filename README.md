# Kilnkeeper

A top-down pottery-kiln push puzzle built with vanilla Canvas 2D. Step into clay pots to push them onto the kiln shelves before your steps run out. Reading the room is the skill — a pot wedged in a bare corner is lost.

**Status: v0.3.0 — M3 feel & juice (full feedback tier for every event), live at https://namdev-muse.github.io/kilnkeeper/.**

![Kilnkeeper menu — the demo keeper at work behind the panels](docs/screenshots/menu-1280x720.png)

![Chamber gameplay — pushing a pot toward its kiln shelf](docs/screenshots/gameplay-1280x720.png) 12 hand-crafted chambers with solver-certified pars in a strictly increasing difficulty curve (par 9 → 69), a live animated menu (a demo keeper pushes pots behind the panels), full feedback bundles for every event (step dust / push scrape streak / shelve ember burst / wall-vs-pot-blocked denials that sound different and always name their reason / wedged knock / clear bell / fail / restart whoosh — shelves glow by state, empty shimmer vs shelved ember halo), Web Audio SFX + generative workshop music that lifts in three tiers as pots are shelved, particles / trauma shake / hit-stop, per-chamber best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. Two depth systems — the glaze economy and heat vents — are defined and unit-tested in the sim but locked in the UI until a later milestone; the floor grates are cold for now.

## How to play

- **Step into a pot to push it** one cell (arrow keys / WASD, the wooden step buttons, or click a cell next to the keeper). Discrete taps only, never holds.
- **Shelve every pot** — a pot resting on a brick kiln shelf glows ember — before your **steps** run out. Denied steps (wall ahead, blocked pot) cost nothing and always name the reason.
- **Mind the corners:** a pot pushed into a bare corner is **wedged** and can never move again. The keeper names it the moment it happens; restart is instant and free.
- Score: 1000 for the clear + 500 per pot shelved + 50 per step left over. Best score and rank (S within 2 steps of par · A within 8 · B any other clear) are saved per chamber; clearing unlocks the next.
- **Glaze jars** and **heat vents** are locked in this firing — the "?" slots in the HUD name their lock.

## Chambers (12)

| # | Chamber | Pots | Par steps | Budget | Identity |
|---|---------|------|-----------|--------|----------|
| 1 | First Firing | 1 | 9 | 18 | Teaching chamber — straight push, then one turn onto the shelf |
| 2 | Two Shelves | 2 | 19 | 28 | Two pots, an interior brick stub, corner awareness |
| 3 | The Corner Shelf | 3 | 27 | 36 | Three pots routed around a wall down the middle |
| 4 | The Long Shelf | 3 | 28 | 37 | Long carries around a brick block — read the room first |
| 5 | Three Corners | 3 | 30 | 39 | A shelf in every corner; bare corners wedge |
| 6 | Brick Crossing | 3 | 33 | 42 | A brick spine splits the room; crossings cost steps |
| 7 | The Gauntlet | 3 | 34 | 43 | Wall stubs guard the shelves |
| 8 | The Ash Pan | 3 | 36 | 45 | Pots rest in walled ash pans |
| 9 | The Winding Flue | 3 | 44 | 53 | The flue winds the long way round |
| 10 | Twin Kilns | 3 | 47 | 56 | Two kiln mouths, three pots |
| 11 | The Long Way Round | 3 | 56 | 65 | The long way round is the only way |
| 12 | The Master Firing | 3 | 69 | 78 | The master firing — no wasted steps |

## Design rules

- **One verb: push.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no solution preview, no "push this way" hint, no next-move indicator. Feedback shows where things *are* (ember glow on shelved pots, wedged named after the push), never where they should go.
- **Every denied step names its reason** (wall / pot blocked) — never silence.
- Budgets sit at solver par + 9, so flailing wedges pots or spends the budget before luck can shelve every pot (random-step bot: 0/50 per chamber, 0/500 spot-checked).

## Tech

- Vanilla Canvas 2D, no build step, static files.
- `physics.js` is a pure, deterministic simulation core (grid, push rules, wedged detection, BFS solver over keeper + pot cells, seeded glaze + vent rules — no DOM/Canvas, no randomness). `game.js` is the presentation layer (rendering, input, audio, feel, screen stack).
- Web Audio synth SFX + generative music that lifts as pots are shelved. Accessibility toggles: shake %, reduce flashing, text size, high contrast.

## Tests

```sh
npm test              # smoke + bot gates
npm run smoke         # sim rules (pushes/denials/wedged/win/fail/score/rank,
                      # par certification, seeded glaze + vent rules)
npm run bot           # anti-slop gates: solver clears all 12 chambers in
                      # exactly par steps; random-step / push-blind spam /
                      # no-input bots fail everywhere
npm run render-check  # headless Chromium: menu over live demo, real
                      # button/key steps, denied named, solver route clears
                      # chamber 1 at par, portrait, zero errors
npm run screenshots   # size sweep 1280x720 / 2560x1080 / 1080x2340
npm run serve         # local server on port 8955
```

## Playtest path (not in the player UI)

- `?chamber=N` jumps straight into chamber N; `?unlock=1` unlocks all chambers.

## License

MIT — see [LICENSE](LICENSE).
