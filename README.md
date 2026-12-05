# Kilnkeeper

A top-down pottery-kiln push puzzle built with vanilla Canvas 2D. Step into clay pots to push them onto the kiln shelves before your steps run out. Reading the room is the skill — a pot wedged in a bare corner is lost.

**Status: v0.5.0 — M5 PEAK graphics/menu max-out (dressed workshop backdrop, authored keeper/pot detail, HUD pot pips), live at https://namdev-muse.github.io/kilnkeeper/.**

![Kilnkeeper menu — the demo keeper at work behind the panels](docs/screenshots/menu-1280x720.png)

![Chamber gameplay — pushing a pot toward its kiln shelf](docs/screenshots/gameplay-1280x720.png) 12 hand-crafted chambers with solver-certified pars in a strictly increasing difficulty curve (par 9 → 71), a live animated menu (a demo keeper pushes pots behind the panels), full feedback bundles for every event (step dust / push scrape streak / shelve ember burst / wall-vs-pot-blocked denials that sound different and always name their reason / wedged knock / clear bell / fail / restart whoosh — shelves glow by state, empty shimmer vs shelved ember halo), Web Audio SFX + generative workshop music that lifts in three tiers as pots are shelved, particles / trauma shake / hit-stop, per-chamber best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **M4 depth systems are live:** the **glaze economy** (chambers 4–11: shelves take only their painted shape unless coated with a glaze jar — late chambers duplicate a mark so one pot shape has no shelf at all without coating) and **heat vents** (chamber 6's vent lift rides a pot up a shaft no keeper can climb; chamber 12's highway grates blow west every 5 steps). One-strategy bots — push-only/no-glaze and vent-blind — fail every chamber that needs the systems; the decision solver clears all 12 at par.

## How to play

- **Step into a pot to push it** one cell (arrow keys / WASD, the wooden step buttons, or click a cell next to the keeper). Discrete taps only, never holds.
- **Shelve every pot** — a pot resting on a brick kiln shelf glows ember — before your **steps** run out. Denied steps (wall ahead, blocked pot) cost nothing and always name the reason.
- **Mind the corners:** a pot pushed into a bare corner is **wedged** and can never move again. The keeper names it the moment it happens; restart is instant and free.
- Score: 1000 for the clear + 500 per pot shelved + 50 per step left over. Best score and rank (S within 2 steps of par · A within 8 · B any other clear) are saved per chamber; clearing unlocks the next.
- **Glaze** (from Chamber 4): shelves take only their painted shape (round / tall / square) unless coated. Step onto a **glaze jar** to carry it (max 3, shown on the keeper's belt); tap the **Glaze** chip (or press G), then tap a shelf to spend a jar and glaze it — a glazed shelf takes any pot. A pot resting on the wrong-marked shelf won't set, and the keeper names it.
- **Heat vents**: live floor grates blow on schedule in their chevron direction; any pot standing on a grate slides one cell that way. The **Vents** chip names the schedule and counts down to the next blow. In Chamber 6 the blow is a lift: push the tall pot onto the shaft grates and let the vent carry it to its shelf.

## Chambers (12)

| # | Chamber | Pots | Par steps | Budget | Identity |
|---|---------|------|-----------|--------|----------|
| 1 | First Firing | 1 | 9 | 18 | Teaching chamber — straight push, then one turn onto the shelf |
| 2 | Two Shelves | 2 | 19 | 28 | Two pots, an interior brick stub, corner awareness |
| 3 | The Corner Shelf | 3 | 27 | 36 | Three pots routed around a wall down the middle |
| 4 | The Long Shelf | 3 | 28 | 37 | **Glaze intro** — no square shelf; coat one or the square pot has nowhere to set |
| 5 | Three Corners | 3 | 31 | 40 | A shelf in every corner, none marked square; glaze one |
| 6 | The Ash Pan | 3 | 32 | 41 | **Vent lift + glaze** — ride the shaft grates to the tall shelf; coat for the square pot |
| 7 | The Gauntlet | 3 | 36 | 45 | Wall stubs guard the shelves; glaze when the marks won't route |
| 8 | Brick Crossing | 3 | 37 | 46 | A brick spine splits the room; no square shelf |
| 9 | The Winding Flue | 3 | 44 | 53 | The flue winds the long way round; no square shelf |
| 10 | Twin Kilns | 3 | 47 | 56 | Two kiln mouths, three pots — and no round shelf |
| 11 | The Long Way Round | 3 | 58 | 67 | The long way round is the only way; no tall shelf |
| 12 | The Master Firing | 3 | 71 | 80 | **Vent finale** — highway grates blow west every 5 steps; time every crossing |

## Design rules

- **One verb: push.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no solution preview, no "push this way" hint, no next-move indicator. Feedback shows where things *are* (ember glow on shelved pots, wedged named after the push), never where they should go.
- **Every denied step names its reason** (wall / pot blocked) — never silence.
- Budgets sit at solver par + 9, so flailing wedges pots or spends the budget before luck can shelve every pot (random-step bot: 0/50 per chamber, 0/500 spot-checked).
- **Systems are necessary, not decor:** glaze chambers duplicate a shelf mark so one pot shape has no shelf without coating (shape-only solver: no solution within budget); vent chambers put grates on forced routes (vent-blind solver replay: no win). Bot-gated in `tests/bot.js`.

## Tech

- Vanilla Canvas 2D, no build step, static files.
- `physics.js` is a pure, deterministic simulation core (grid, push rules, wedged detection, exact A* solver over keeper + pot cells + jars/coated state with dead-square pruning, glaze + vent rules — no DOM/Canvas, no randomness). `game.js` is the presentation layer (rendering, input, audio, feel, screen stack).
- Web Audio synth SFX + generative music that lifts as pots are shelved. Accessibility toggles: shake %, reduce flashing, text size, high contrast.

## Tests

```sh
npm test              # smoke + bot gates
npm run smoke         # sim rules (pushes/denials/wedged/win/fail/score/rank,
                      # par certification, seeded glaze + vent rules)
npm run bot           # anti-slop gates: solver clears all 12 chambers in
                      # exactly par steps; no-glaze and vent-blind
                      # one-strategy bots fail their chambers; random-step /
                      # push-blind spam / no-input bots fail everywhere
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
