// Kilnkeeper v0.4.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (A* solver over keeper + pot cells + glaze state,
//    replayed through the public step()/coatShelf() hooks) clears
//    every chamber within budget, in exactly parSteps.
//  - One-strategy bots FAIL the chambers that need the systems
//    (M4 depth gate): the no-glaze bot (shape-only solver, never
//    coats) cannot clear any glaze chamber within budget — late
//    chambers duplicate a shelf mark so one pot shape has no shelf
//    at all without coating; the vent-blind bot (solver that
//    pretends the room is static) replays its route on the real
//    chamber and does not win any vent chamber.
//  - No-input bot loses every chamber (starting state unwon).
//  - Push-blind spam bots lose every chamber: one fixed direction
//    forever, and a chase-the-pot bot that always steps toward the
//    nearest pot and shoves blindly. Pushing without reading the
//    room wedges pots or burns the budget — never a clear.
//  - Random-step bot (uniform random direction each step, 50 seeds
//    per chamber) wins 0/50 on every chamber: reading the room is
//    the skill, flailing is not. Budgets sit at par+9 so wrong
//    pushes wedge pots or spend the budget before luck can shelve
//    every pot (verified 0/500 per chamber during M1 tuning).
import { CHAMBERS, startRun, step, coatShelf, solve, mulberry32 } from '../physics.js';

function replayPath(run, path) {
  for (const a of path) {
    if (typeof a === 'object') coatShelf(run, a.coat);
    else step(run, a);
    if (run.phase !== 'playing') break;
  }
  return run;
}

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

const GUARD = 10000;

for (const chamber of CHAMBERS) {
  const sol = solve(chamber);
  check(`chamber ${chamber.id} ${chamber.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = replayPath(startRun(chamber.id), sol.path);
    check(`chamber ${chamber.id}: decision bot clears within budget`,
      run.phase === 'won' && run.steps <= chamber.budget,
      `phase=${run.phase} steps=${run.steps}/${chamber.budget}`);
    check(`chamber ${chamber.id}: decision bot steps == parSteps (${chamber.parSteps})`,
      sol.steps === chamber.parSteps && run.steps === chamber.parSteps,
      `solver=${sol.steps} replayed=${run.steps}`);
  }

  // M4 one-strategy gates: the systems must be necessary, not decor.
  if (chamber.glazeEnabled) {
    const noGlaze = solve(chamber, { allowCoat: false });
    const ngRun = noGlaze ? replayPath(startRun(chamber.id), noGlaze.path) : null;
    check(`chamber ${chamber.id}: no-glaze (push-only) bot fails`,
      !ngRun || ngRun.phase !== 'won',
      noGlaze ? `shapeOnlyPar=${noGlaze.steps} replay=${ngRun.phase}` : 'shape-only unsolvable within budget');
  }
  if (chamber.ventSchedule) {
    const blind = solve(chamber, { ignoreVents: true });
    const vbRun = blind ? replayPath(startRun(chamber.id), blind.path) : null;
    check(`chamber ${chamber.id}: vent-blind bot fails`,
      !vbRun || vbRun.phase !== 'won',
      blind ? `ventBlindPar=${blind.steps} replay=${vbRun.phase}` : 'no static-room route');
  }

  const idle = startRun(chamber.id);
  check(`chamber ${chamber.id}: no-input bot loses`, idle.phase !== 'won');

  // Push-blind spam: one fixed direction forever (denied steps are
  // free, so bound the attempts; the gate is "never wins").
  for (let d = 0; d < 4; d++) {
    const spam = startRun(chamber.id);
    let guard = 0;
    while (spam.phase === 'playing' && guard++ < GUARD) step(spam, d);
    check(`chamber ${chamber.id}: spam-direction-${d} bot loses`, spam.phase !== 'won', `phase=${spam.phase}`);
  }

  // Push-blind chase: always step toward the nearest pot and shove.
  {
    const run = startRun(chamber.id);
    let guard = 0;
    while (run.phase === 'playing' && guard++ < GUARD) {
      let best = null;
      let bd = Infinity;
      for (const p of run.pots) {
        const dist = Math.abs(p.x - run.keeper.x) + Math.abs(p.y - run.keeper.y);
        if (dist < bd) { bd = dist; best = p; }
      }
      const dx = best.x - run.keeper.x;
      const dy = best.y - run.keeper.y;
      let d;
      if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) d = dx > 0 ? 1 : 3;
      else if (dy !== 0) d = dy > 0 ? 2 : 0;
      else d = 1;
      const before = run.steps;
      step(run, d);
      if (run.steps === before) {
        step(run, (d + 1) % 4);
        if (run.steps === before) step(run, (d + 3) % 4);
        if (run.steps === before) break; // boxed in: still not a win
      }
    }
    check(`chamber ${chamber.id}: chase-the-pot push-blind bot loses`, run.phase !== 'won',
      `phase=${run.phase} shelved=${run.shelvedCount}/${chamber.potStarts.length}`);
  }

  let wins = 0;
  const SEEDS = 50;
  for (let s = 0; s < SEEDS; s++) {
    const rng = mulberry32(1000 + chamber.id * 101 + s);
    const run = startRun(chamber.id);
    let guard = 0;
    while (run.phase === 'playing' && guard++ < GUARD) {
      step(run, Math.floor(rng() * 4));
    }
    if (run.phase === 'won') wins++;
  }
  check(`chamber ${chamber.id}: random-step bot wins 0/${SEEDS}`, wins === 0, `wins=${wins}`);
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
