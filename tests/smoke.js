// Kilnkeeper v1.0.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, CHAMBERS, chamberById, createRun, startRun, step, coatShelf,
  solve, solveFrom, rankFor, potsShelved, potShelved, potWedged,
  shelfAccepts, isWall, GLAZE_CAPACITY,
} from '../physics.js';

function replayPath(run, path) {
  for (const a of path) {
    if (typeof a === 'object') coatShelf(run, a.coat);
    else step(run, a);
    if (run.phase !== 'playing') break;
  }
  return run;
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Kilnkeeper ' + VERSION);
check('version is 1.0.0', VERSION === '1.0.0', VERSION);

// Synthetic chamber builder for rule tests (same parse shape as the
// shipped chambers, built by hand here).
function synthetic(def) {
  const rows = def.map.length;
  const cols = def.map[0].length;
  const walls = [];
  const keeper = { x: 0, y: 0 };
  const pots = [];
  const shelves = [];
  const vents = [];
  const jars = [];
  for (let y = 0; y < rows; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) {
      const ch = def.map[y][x];
      row.push(ch === '#');
      if (ch === '@') { keeper.x = x; keeper.y = y; }
      else if (ch === '$') pots.push({ x, y, shape: (def.potShapes || [])[pots.length] || 'round' });
      else if (ch === '*') shelves.push({ x, y, shape: (def.shelfShapes || [])[shelves.length] || 'round' });
      else if (ch === '^') vents.push({ x, y });
      else if (ch === 'g') jars.push({ x, y });
    }
    walls.push(row);
  }
  return {
    id: def.id || 97, name: def.name || 'Synthetic', hint: '',
    cols, rows, walls, keeperStart: keeper, potStarts: pots, shelves,
    vents, jarStarts: jars,
    glazeEnabled: !!def.glazeEnabled,
    ventSchedule: def.ventSchedule || null,
    budget: def.budget ?? 50, parSteps: def.parSteps ?? 0,
  };
}

// --- chamber data sanity ------------------------------------------------------
check('12 chambers defined (M2)', CHAMBERS.length === 12);
check('solver pars strictly increasing (difficulty curve)',
  CHAMBERS.every((c, i) => i === 0 || c.parSteps > CHAMBERS[i - 1].parSteps),
  CHAMBERS.map((c) => c.parSteps).join(','));
const GLAZE_CHAMBERS = [4, 5, 6, 7, 8, 9, 10, 11];
const VENT_CHAMBERS = [6, 12];
check('M4: glaze live in chambers 4-11 (core taught clean in 1-3; C12 is the vent finale)',
  CHAMBERS.every((c) => c.glazeEnabled === GLAZE_CHAMBERS.includes(c.id)),
  CHAMBERS.map((c) => `${c.id}:${c.glazeEnabled ? 'glaze' : '-'}`).join(' '));
check('M4: vents live in chambers 6 (vent lift) and 12 (highway grates)',
  CHAMBERS.every((c) => (c.ventSchedule !== null) === VENT_CHAMBERS.includes(c.id)),
  CHAMBERS.map((c) => `${c.id}:${c.ventSchedule ? 'vent' : '-'}`).join(' '));
for (const c of CHAMBERS) {
  check(`chamber ${c.id} ${c.name}: budget above par`, c.budget > c.parSteps, `budget=${c.budget} par=${c.parSteps}`);
  check(`chamber ${c.id}: pots and shelves present`, c.potStarts.length >= 1 && c.shelves.length >= c.potStarts.length);
  if (c.glazeEnabled) {
    check(`chamber ${c.id}: glaze jars on the floor`, c.jarStarts.length >= 1, `jars=${c.jarStarts.length}`);
    check(`chamber ${c.id}: shape-only (no-glaze) solver cannot clear within budget`,
      solve(c, { allowCoat: false }) === null);
  }
  if (c.ventSchedule) {
    check(`chamber ${c.id}: vent grates present`, c.vents.length >= 1, `vents=${c.vents.length}`);
    const blind = solve(c, { ignoreVents: true });
    const blindRun = blind ? replayPath(startRun(c.id), blind.path) : null;
    check(`chamber ${c.id}: vent-blind route does not win on the real chamber`,
      !blindRun || blindRun.phase !== 'won', blind ? `blindPar=${blind.steps} replay=${blindRun.phase}` : 'no static route');
  }
  const run = startRun(c.id);
  check(`chamber ${c.id}: starting state is NOT won (no-input loses)`,
    run.phase === 'playing' && run.shelvedCount < c.potStarts.length,
    `phase=${run.phase} shelved=${run.shelvedCount}/${c.potStarts.length}`);
  check(`chamber ${c.id}: no pot starts wedged`, run.wedged.length === 0, run.wedged.join(','));
  const sol = solve(c);
  check(`chamber ${c.id}: solver finds a solution`, sol !== null);
  if (sol) {
    check(`chamber ${c.id}: solver steps match parSteps`, sol.steps === c.parSteps, `solver=${sol.steps} par=${c.parSteps}`);
    check(`chamber ${c.id}: solver steps within budget`, sol.steps <= c.budget);
    const replay = replayPath(startRun(c.id), sol.path);
    check(`chamber ${c.id}: solver path replays to a win via public inputs`,
      replay.phase === 'won' && replay.steps === c.parSteps, `phase=${replay.phase} steps=${replay.steps}`);
  }
}
{
  // M4: the glaze solver's winning line really spends a coat.
  const sol = solve(chamberById(4));
  check('M4: chamber 4 solver path includes a coat action',
    !!sol && sol.path.some((a) => typeof a === 'object' && 'coat' in a),
    sol ? sol.path.map((a) => (typeof a === 'object' ? 'COAT' + a.coat : a)).join(',') : 'no solution');
}

// --- movement + push rules ------------------------------------------------------
{
  const chamber = synthetic({
    map: [
      '#######',
      '#.....#',
      '#.@$..#',
      '#.....#',
      '#######',
    ],
    budget: 20,
  });
  const run = createRun(chamber);
  check('plain step moves the keeper and costs 1 step',
    step(run, 'N') === true && run.keeper.x === 2 && run.keeper.y === 1 && run.steps === 1);
  step(run, 'S');
  check('stepping into a pot pushes it one cell (keeper follows)',
    step(run, 'E') === true && run.pots[0].x === 4 && run.pots[0].y === 2 && run.keeper.x === 3 && run.steps === 3);
  check('push event is named', run.lastEvent && run.lastEvent.kind === 'push' && run.lastEvent.pot === 0);
  step(run, 'E'); // pot 5,2 keeper 4,2
  const stepsBefore = run.steps;
  check('pushing a pot against a wall is denied as potblocked, free, state untouched',
    step(run, 'E') === false && run.deniedReason === 'potblocked' && run.steps === stepsBefore
    && run.pots[0].x === 5 && run.keeper.x === 4);
  step(run, 'N'); step(run, 'N');
  const steps2 = run.steps;
  check('stepping into a wall is denied as wall, free, state untouched',
    step(run, 'N') === false && run.deniedReason === 'wall' && run.steps === steps2 && run.keeper.y === 1);
  check('a bad direction is denied as baddir', step(run, 'Q') === false && run.deniedReason === 'baddir' && run.steps === steps2);
  check('numeric directions work too', step(run, 2) === true && run.keeper.y === 2);
}
{
  // Two pots in a row: the front pot blocks the push.
  const chamber = synthetic({
    map: [
      '########',
      '#.@$$..#',
      '########',
    ],
    budget: 20,
  });
  const run = createRun(chamber);
  check('pushing a pot into another pot is denied as potblocked',
    step(run, 'E') === false && run.deniedReason === 'potblocked' && run.steps === 0);
}
{
  // Wedged naming: push a pot into a bare corner.
  const chamber = synthetic({
    map: [
      '#######',
      '#@$...#',
      '#.....#',
      '#....*#',
      '#######',
    ],
    budget: 20,
  });
  const run = createRun(chamber);
  step(run, 'E'); step(run, 'E'); step(run, 'E'); // pot to (5,1): N+E walls = corner
  check('pot pushed into a bare corner is wedged', potWedged(chamber, run, run.pots[0]) && run.wedged.includes(0));
  check('the wedging push names it in the event', run.lastEvent && run.lastEvent.wedged === true);
  check('wedged pot is not shelved', !potShelved(chamber, run, run.pots[0]));
  // A pot on a shelf in a corner is shelved, never wedged.
  const chamber2 = synthetic({
    map: [
      '#######',
      '#@$...#',
      '#.....#',
      '#....*#',
      '#######',
    ],
    budget: 20,
  });
  const run2 = createRun(chamber2);
  run2.pots[0].x = 5; run2.pots[0].y = 3; // on the corner shelf
  check('pot on a corner shelf is shelved, not wedged',
    potShelved(chamber2, run2, run2.pots[0]) && !potWedged(chamber2, run2, run2.pots[0]));
  // A pot against one wall only (not a corner) is not wedged.
  const run3 = createRun(chamber2);
  run3.pots[0].x = 3; run3.pots[0].y = 1; // against north wall only
  check('pot against a single wall is not wedged', !potWedged(chamber2, run3, run3.pots[0]));
}

// --- win / fail / score / rank --------------------------------------------------
{
  const run = startRun(1);
  const sol = solve(run.chamber);
  for (const d of sol.path) step(run, d);
  check('replaying the solver path wins chamber 1', run.phase === 'won', `phase=${run.phase}`);
  check('won run shelved every pot', potsShelved(run) === run.chamber.potStarts.length);
  check('won run steps == par', run.steps === run.chamber.parSteps, `steps=${run.steps} par=${run.chamber.parSteps}`);
  check('score = 1000 clear + 500/pot + 50/unused step',
    run.score === 1000 + run.chamber.potStarts.length * 500 + (run.chamber.budget - run.steps) * 50,
    `score=${run.score}`);
  check('won run names its score parts', run.scoreParts && run.scoreParts.clear === 1000);
  check('score parts sum to the score',
    run.scoreParts.clear + run.scoreParts.pots + run.scoreParts.efficiency === run.score,
    JSON.stringify(run.scoreParts) + ' vs ' + run.score);
  check('par play ranks S', rankFor(run) === 'S', `rank=${rankFor(run)}`);
  const after = step(run, 'N');
  check('stepping after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}
{
  // Budget exhaustion loses; winning on the final step still wins.
  const run = startRun(1);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 500) {
    // Pace back and forth without ever pushing the pot onto the shelf.
    step(run, run.steps % 2 === 0 ? 'N' : 'S');
  }
  check('spending the budget without shelving loses with named reason',
    run.phase === 'lost' && run.failReason === 'steps', `phase=${run.phase} fail=${run.failReason}`);
  check('lost run scores shelved pots only', run.scoreParts && run.scoreParts.pots === run.score);

  const chamber = synthetic({
    map: [
      '######',
      '#.@$*#',
      '######',
    ],
    budget: 1, parSteps: 1,
  });
  const run2 = createRun(chamber);
  step(run2, 'E'); // the winning push lands exactly on the budget
  check('winning on the final budgeted step wins (not a budget loss)',
    run2.phase === 'won' && run2.steps === 1, `phase=${run2.phase} steps=${run2.steps}`);
}
{
  // Ranks: S ≤ par+2, A ≤ par+8, B otherwise — all reachable in budget.
  const mk = (extra) => {
    const run = startRun(1);
    const sol = solve(run.chamber);
    for (const d of sol.path) step(run, d);
    run.steps = run.chamber.parSteps + extra;
    return run;
  };
  check('rank S at par', rankFor(mk(0)) === 'S');
  check('rank S at par+2', rankFor(mk(2)) === 'S');
  check('rank A at par+3', rankFor(mk(3)) === 'A');
  check('rank A at par+8', rankFor(mk(8)) === 'A');
  check('rank B at par+9', rankFor(mk(9)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
  check('every chamber budget reaches the B band (par+9 ≤ budget)',
    CHAMBERS.every((c) => c.budget >= c.parSteps + 9));
}
{
  // Determinism: same steps, same state.
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.chamber);
  for (const d of sol.path.slice(0, 6)) { step(a, d); step(b, d); }
  check('step rules are deterministic',
    JSON.stringify(a.pots) === JSON.stringify(b.pots) && a.keeper.x === b.keeper.x && a.steps === b.steps);
}
{
  // solveFrom recovers from a mid-run state.
  const run = startRun(2);
  const sol = solve(run.chamber);
  step(run, sol.path[0]);
  step(run, sol.path[1]);
  const rec = solveFrom(run);
  check('solveFrom finds a recovery path mid-run', rec !== null);
  if (rec) {
    for (const d of rec.path) step(run, d);
    check('solveFrom path wins from the mid-run state', run.phase === 'won', `phase=${run.phase}`);
  }
  check('solveFrom returns null once the run is over', solveFrom(run) === null);
}
check('startRun rejects unknown chamber', startRun(999) === null);
check('chamberById rejects unknown chamber', chamberById(999) === null);
check('outside the room counts as wall', isWall(CHAMBERS[0], -1, 0) && isWall(CHAMBERS[0], 99, 99));

// --- glaze economy rules (seeded M1, live M4) -----------------------------------
{
  const chamber = synthetic({
    map: [
      '#########',
      '#.g.....#',
      '#.@$....#',
      '#......*#',
      '#########',
    ],
    potShapes: ['tall'],
    shelfShapes: ['round'],
    glazeEnabled: true,
    budget: 40,
  });
  const run = createRun(chamber);
  check('glaze: shelf accepts only its marked shape when uncoated',
    shelfAccepts(chamber, run, 0, { shape: 'round' }) === true
    && shelfAccepts(chamber, run, 0, { shape: 'tall' }) === false);
  check('glaze: coating with empty hands is denied as noglaze',
    coatShelf(run, 0) === false && run.deniedReason === 'noglaze');
  step(run, 'N'); // keeper (2,1) onto the jar at (2,1)
  check('glaze: stepping onto a jar collects it', run.glazeHeld === 1 && run.jars[0].taken === true);
  check('glaze: collection is named in the event', run.lastEvent && run.lastEvent.collectedJar === true);
  check('glaze: coating spends the jar', coatShelf(run, 0) === true && run.glazeHeld === 0 && run.coatedShelves.has(0));
  check('glaze: a coated shelf accepts any pot shape',
    shelfAccepts(chamber, run, 0, { shape: 'tall' }) === true && shelfAccepts(chamber, run, 0, { shape: 'square' }) === true);
  check('glaze: re-coating is denied as coated', coatShelf(run, 0) === false && run.deniedReason === 'coated');
  check('glaze: a missing shelf is denied as noshelf', coatShelf(run, 9) === false && run.deniedReason === 'noshelf');
}
{
  // Glaze off (M1 rule): any pot on any shelf counts; coating is locked.
  const chamber = synthetic({
    map: [
      '#########',
      '#.......#',
      '#.@$....#',
      '#......*#',
      '#########',
    ],
    potShapes: ['tall'],
    shelfShapes: ['round'],
    glazeEnabled: false,
    budget: 40,
  });
  const run = createRun(chamber);
  check('glaze off: any pot shape is accepted (M1 rule)',
    shelfAccepts(chamber, run, 0, { shape: 'tall' }) === true && shelfAccepts(chamber, run, 0, { shape: 'square' }) === true);
  check('glaze off: coating is denied as locked', coatShelf(run, 0) === false && run.deniedReason === 'locked');
  // A tall pot on the round-marked shelf still shelves with glaze off.
  run.pots[0].x = 7; run.pots[0].y = 3;
  check('glaze off: mismatched pot still counts as shelved', potShelved(chamber, run, run.pots[0]) === true);
}
{
  // Glaze on: a mismatched pot on an uncoated shelf is NOT shelved.
  const chamber = synthetic({
    map: [
      '#########',
      '#.......#',
      '#.@$....#',
      '#......*#',
      '#########',
    ],
    potShapes: ['tall'],
    shelfShapes: ['round'],
    glazeEnabled: true,
    budget: 40,
  });
  const run = createRun(chamber);
  run.pots[0].x = 7; run.pots[0].y = 3; // tall pot on round shelf (corner)
  check('glaze on: mismatched pot on uncoated shelf is not shelved', potShelved(chamber, run, run.pots[0]) === false);
  check('glaze on: mismatched pot in a shelf corner counts as wedged', potWedged(chamber, run, run.pots[0]) === true);
  run.coatedShelves.add(0);
  check('glaze on: coating the shelf shelves the mismatched pot', potShelved(chamber, run, run.pots[0]) === true);
}
{
  // Hold capacity: at most 3 jars.
  const chamber = synthetic({
    map: [
      '##########',
      '#.@gggg..#',
      '##########',
    ],
    glazeEnabled: true,
    budget: 40,
  });
  const run = createRun(chamber);
  step(run, 'E'); step(run, 'E'); step(run, 'E'); step(run, 'E');
  check(`glaze: hold caps at ${GLAZE_CAPACITY} jars`,
    run.glazeHeld === GLAZE_CAPACITY && run.jars[3].taken === false,
    `held=${run.glazeHeld} jar4taken=${run.jars[3].taken}`);
}

// --- heat vent rules (seeded M1, live M4) ---------------------------------------
{
  const chamber = synthetic({
    map: [
      '#########',
      '#.......#',
      '#.@$^...#',
      '#......*#',
      '#########',
    ],
    ventSchedule: { every: 2, dir: 1 }, // every 2 steps, slide east
    budget: 40,
  });
  const run = createRun(chamber);
  step(run, 'E'); // step 1: pot pushed onto the vent at (4,2)
  check('vents: pot rests on the vent after the push', run.pots[0].x === 4 && run.pots[0].y === 2);
  step(run, 'N'); // step 2: schedule fires, pot slides east to (5,2)
  check('vents: scheduled slide moves the pot one cell in the vent direction',
    run.pots[0].x === 5 && run.pots[0].y === 2, `pot=(${run.pots[0].x},${run.pots[0].y})`);
  check('vents: the slide is named in the event', run.lastEvent && run.lastEvent.ventSlides === 1);
  step(run, 'S'); // step 3: off-schedule, pot stays
  check('vents: no slide off-schedule', run.pots[0].x === 5 && run.lastEvent.ventSlides === 0);
}
{
  // Vent slide blocked by a wall: pot stays put on the vent.
  const chamber = synthetic({
    map: [
      '#######',
      '#.@$^##',
      '#######',
    ],
    ventSchedule: { every: 1, dir: 1 },
    budget: 40,
  });
  const run = createRun(chamber);
  step(run, 'E'); // pot pushed onto vent (4,1); slide target (5,1) is wall — blocked
  check('vents: a blocked slide leaves the pot in place', run.pots[0].x === 4 && run.pots[0].y === 1,
    `pot=(${run.pots[0].x},${run.pots[0].y})`);
  check('vents: a blocked slide reports zero slides', run.lastEvent && run.lastEvent.ventSlides === 0);
  step(run, 'W'); // another scheduled tick, still blocked
  check('vents: pot still on the vent after another blocked tick', run.pots[0].x === 4 && run.pots[0].y === 1);
  // A pot that slides OFF the vent is no longer vent-driven.
  const chamber2 = synthetic({
    map: [
      '#########',
      '#.@$^...#',
      '#########',
    ],
    ventSchedule: { every: 1, dir: 1 },
    budget: 40,
  });
  const run2 = createRun(chamber2);
  step(run2, 'E'); // pot onto vent (4,1), slides to (5,1)
  step(run2, 'W'); // pot no longer on a vent: stays
  check('vents: a pot that slid off the vent stays put', run2.pots[0].x === 5 && run2.pots[0].y === 1,
    `pot=(${run2.pots[0].x},${run2.pots[0].y})`);
}
{
  // Core chambers 1-3: vents exist in the room but the empty schedule keeps them inert.
  const run = startRun(2);
  const vent = run.chamber.vents[0];
  check('vents: chamber 2 draws a vent cell (seeded visual)', !!vent);
  run.pots[0].x = vent.x; run.pots[0].y = vent.y;
  const before = { ...run.pots[0] };
  step(run, 'N'); step(run, 'S'); step(run, 'N'); step(run, 'S');
  check('vents: empty M1 schedule never slides a pot',
    run.pots[0].x === before.x && run.pots[0].y === before.y);
}

// --- M5 carry-over fixes --------------------------------------------------------
{
  // Wedged-on-vent: a pot cornered on a LIVE grate whose blow can
  // slide it out is NOT wedged (the vent rescue is real). Same
  // corner with no schedule, or with the slide target walled, IS.
  const cornerMap = [
    '########',
    '#^.....#',
    '#......#',
    '#.@..*.#',
    '########',
  ];
  const live = synthetic({ map: cornerMap, ventSchedule: { every: 3, dir: 1 }, budget: 40 });
  const liveRun = createRun(live);
  liveRun.pots.push({ x: 1, y: 1, shape: 'round' });
  check('M5: pot cornered on a live vent with a free slide target is not wedged',
    potWedged(live, liveRun, liveRun.pots[0]) === false);
  const cold = synthetic({ map: cornerMap, budget: 40 });
  const coldRun = createRun(cold);
  coldRun.pots.push({ x: 1, y: 1, shape: 'round' });
  check('M5: same corner with no vent schedule is wedged',
    potWedged(cold, coldRun, coldRun.pots[0]) === true);
  const walled = synthetic({ map: cornerMap, ventSchedule: { every: 3, dir: 0 }, budget: 40 });
  const walledRun = createRun(walled);
  walledRun.pots.push({ x: 1, y: 1, shape: 'round' });
  check('M5: vent blow into a wall cannot rescue — still wedged',
    potWedged(walled, walledRun, walledRun.pots[0]) === true);
}
{
  // Empty vent blow: the schedule fires with no pot on a grate —
  // the event names the blow (ventBlow) with zero slides, so the
  // shell can fire its feedback bundle instead of staying silent.
  const chamber = synthetic({
    map: [
      '#########',
      '#.@$....#',
      '#....^.*#',
      '#########',
    ],
    ventSchedule: { every: 2, dir: 1 },
    budget: 40,
  });
  const run = createRun(chamber);
  step(run, 'N'); // step 1 (denied? keeper at (2,1), north is wall — use S instead)
  step(run, 'S'); // step 1: keeper to (2,2)
  step(run, 'N'); // step 2: schedule fires, no pot on the grate
  check('M5: empty vent blow is named in the event (ventBlow, 0 slides)',
    run.lastEvent && run.lastEvent.ventBlow === true && run.lastEvent.ventSlides === 0,
    JSON.stringify(run.lastEvent));
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
