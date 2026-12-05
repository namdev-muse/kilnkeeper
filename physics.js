// Kilnkeeper v0.5.0 — pure simulation core (no DOM, no Canvas).
// (M4 unlocks the two depth systems seeded at M1: the glaze economy
// and heat vents go live in chambers 4+, and the BFS solver now
// models jar collection + shelf coating so pars stay certified
// under the full rules.)
//
// A top-down pottery-kiln push puzzle. The ONE verb: PUSH. The keeper
// steps one cell per tap (arrow buttons / WASD / arrow keys / click an
// adjacent cell — all discrete taps, never holds, so tap-only playtest
// tooling can genuinely play it). Stepping into a clay pot pushes it
// one cell if the cell beyond is free. Shelve every pot (a pot resting
// on a kiln shelf) within the chamber's step budget to clear it.
// Reading the room is the skill.
//
// Feedback shows where things ARE — a shelved pot glows ember, a pot
// pushed into a dead corner is named "wedged" after the push — never
// where they should go. There is no solution preview, no "push this
// way" hint, no next-move indicator (no oracle).
//
// Coordinates: grid cells (x east, y south, matching canvas rows).
// Directions: N=0, E=1, S=2, W=3 (clockwise).
//
// Deterministic: chambers are hand-built from fixed definitions; the
// step rules and the BFS solver give identical results for identical
// inputs. No Math.random anywhere in the sim.
//
// Depth systems (seeded at M1, LIVE from M4 in chambers 4+):
//  (a) Glaze economy — glaze jars sit on the floor; stepping onto one
//      collects it (hold at most 3). Spending a jar coats a shelf: a
//      coated shelf accepts any pot, an uncoated shelf accepts only
//      its marked pot shape (round / tall / square). Chambers 1–3 run
//      with glazeEnabled=false (any pot on any shelf counts) so the
//      pushing core is taught clean before shapes start to matter.
//  (b) Heat vents — vent cells with a per-chamber vent schedule: every
//      N steps, pots standing on vents slide one cell in the vent
//      direction if free. Chambers without a schedule draw their
//      grates cold (inert floor).
// The systems interact: glaze routing changes which pots go where,
// vent timing changes which pushes are safe. Late chambers are
// budgeted so push-only / no-glaze / vent-blind play cannot fit
// (bot-gated in tests/bot.js).

export const VERSION = '0.5.0';

export const DIRS = [
  { name: 'N', x: 0, y: -1 },
  { name: 'E', x: 1, y: 0 },
  { name: 'S', x: 0, y: 1 },
  { name: 'W', x: -1, y: 0 },
];

export const DIR_BY_NAME = { N: 0, E: 1, S: 2, W: 3 };
export const SHAPES = ['round', 'tall', 'square'];
export const GLAZE_CAPACITY = 3;

// ---------------------------------------------------------------- chambers
// Chambers are authored as ASCII maps so the room reads at a glance:
//   '#' wall   '.' floor   '@' keeper   '$' pot   '*' kiln shelf
//   '^' heat vent (inert floor in M1)   'g' glaze jar (seeded system)
// Pot shapes and shelf shape-marks are assigned in reading order from
// potShapes / shelfShapes. parSteps is certified by the BFS solver
// below (tests/bot.js replays it through the public step() hook);
// budget = par + slack, tuned so a random-step bot clears 0/50 on
// every chamber (the anti-slop gate outranks convenience — Windward
// Ledger M1 lesson).

export function parseChamber(def) {
  const rows = def.map.length;
  const cols = def.map[0].length;
  const walls = [];
  const keeper = { x: 0, y: 0 };
  const pots = [];
  const shelves = [];
  const vents = [];
  const jars = [];
  for (let y = 0; y < rows; y++) {
    if (def.map[y].length !== cols) throw new Error(`chamber ${def.id}: ragged map row ${y}`);
    const row = [];
    for (let x = 0; x < cols; x++) {
      const ch = def.map[y][x];
      row.push(ch === '#');
      if (ch === '@') { keeper.x = x; keeper.y = y; }
      else if (ch === '$') pots.push({ x, y, shape: def.potShapes[pots.length] || 'round' });
      else if (ch === '*') shelves.push({ x, y, shape: def.shelfShapes[shelves.length] || 'round' });
      else if (ch === '^') vents.push({ x, y });
      else if (ch === 'g') jars.push({ x, y });
    }
    walls.push(row);
  }
  return {
    ...def,
    cols,
    rows,
    walls,
    keeperStart: keeper,
    potStarts: pots,
    shelves,
    vents,
    jarStarts: jars,
    glazeEnabled: !!def.glazeEnabled,
    ventSchedule: def.ventSchedule || null, // null | { every, dir }
  };
}

export const CHAMBERS = [
  parseChamber({
    id: 1,
    name: 'First Firing',
    hint: 'Step into a pot to push it. Shelve every pot before your steps run out.',
    map: [
      '#########',
      '#.......#',
      '#.@$....#',
      '#.......#',
      '#.......#',
      '#......*#',
      '#########',
    ],
    potShapes: ['round'],
    shelfShapes: ['round'],
    budget: 18, parSteps: 9,
  }),
  parseChamber({
    id: 2,
    name: 'Two Shelves',
    hint: 'Two pots, two shelves. A pot pushed into a bare corner is wedged for good.',
    map: [
      '##########',
      '#........#',
      '#.@$...*.#',
      '#........#',
      '#..##....#',
      '#...$..^.#',
      '#.......*#',
      '##########',
    ],
    potShapes: ['round', 'tall'],
    shelfShapes: ['round', 'tall'],
    budget: 28, parSteps: 19,
  }),
  parseChamber({
    id: 3,
    name: 'The Corner Shelf',
    hint: 'Three pots and a wall down the middle. Route each pot around the brick.',
    map: [
      '##########',
      '#*......*#',
      '#........#',
      '#.@$..#..#',
      '#.....#..#',
      '#..$..^..#',
      '#.....$.*#',
      '##########',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 36, parSteps: 27,
  }),
  // --- M2 chambers (v0.2.0): 12 total, solver par strictly increasing.
  // Each room has its own identity — layout, shelf placement, pot
  // shapes, par. Budgets = par + 9 (random-step bot wins 0/50).
  // --- M4 (v0.4.0): depth systems live from chamber 4. Glaze
  // chambers duplicate a shelf mark so one pot shape has NO shelf —
  // coating is required, not optional (shape-only solver: no
  // solution). Vent chambers put grates on forced routes with tight
  // schedules (vent-blind solver replay: no win). Pars re-certified
  // under the full rules by the A* solver.
  parseChamber({
    id: 4,
    name: 'The Long Shelf',
    hint: 'Shelf marks matter now: a shelf takes only its painted shape — unless you glaze it. Step on the jar, tap Glaze, tap a shelf.',
    map: [
      '###########',
      '#*........#',
      '#.........#',
      '#....$....#',
      '#....##...#',
      '#.@..##...#',
      '#....$...*#',
      '#.g$......#',
      '#*........#',
      '###########',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'tall'], // no square shelf: glaze required
    glazeEnabled: true,
    budget: 37, parSteps: 28,
  }),
  parseChamber({
    id: 5,
    name: 'Three Corners',
    hint: 'A shelf in every corner — but no corner is marked square. Glaze one, or the square pot has nowhere to set.',
    map: [
      '###########',
      '#*.......*#',
      '#.........#',
      '#..$...$..#',
      '#...@.....#',
      '#.........#',
      '#..$......#',
      '#*...g....#',
      '###########',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'tall'], // no square shelf: glaze required
    glazeEnabled: true,
    budget: 40, parSteps: 31,
  }),
  parseChamber({
    id: 6,
    name: 'The Ash Pan',
    hint: 'Pots rest in the ash pans. The tall pot\'s shelf sits atop the vent shaft — push it onto the grates and let the blow lift it. And no shelf is marked square: glaze one.',
    map: [
      '############',
      '#*......#*##',
      '#@......#^##',
      '#.##....#^##',
      '#.#.....#^##',
      '#.#.$..$.^##',
      '#........###',
      '#..$.....###',
      '#.*....g.###',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'tall'], // no square shelf: glaze required
    glazeEnabled: true,
    ventSchedule: { every: 4, dir: 0 }, // shaft grates blow north: the vent lift
    budget: 41, parSteps: 32,
  }),
  parseChamber({
    id: 7,
    name: 'The Gauntlet',
    hint: 'Wall stubs guard the shelves. Slip each pot past the brick — and glaze a shelf when the marks will not route.',
    map: [
      '############',
      '#*....#...*#',
      '#..#..#....#',
      '#..#..$..$.#',
      '#..#..#....#',
      '#.@...#...g#',
      '#..$.....#.#',
      '#.*.....#*.#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'tall', 'square'],
    glazeEnabled: true,
    budget: 45, parSteps: 36,
  }),
  parseChamber({
    id: 8,
    name: 'Brick Crossing',
    hint: 'The brick spine splits the room, and no shelf is marked square. Glaze one — every crossing costs steps, so cross with purpose.',
    map: [
      '############',
      '#*....#...*#',
      '#.....#....#',
      '#..$..#....#',
      '#.....#..$.#',
      '#.@.....^..#',
      '#.....#....#',
      '#.$...#..*.#',
      '#....g#....#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'tall'], // no square shelf: glaze required
    glazeEnabled: true,
    budget: 46, parSteps: 37,
  }),
  parseChamber({
    id: 9,
    name: 'The Winding Flue',
    hint: 'The flue winds the long way round, and no shelf is marked square. Glaze one — there is no shortcut through brick.',
    map: [
      '############',
      '#*.........#',
      '#.######..g#',
      '#.#........#',
      '#.#..$..$..#',
      '#.#......^.#',
      '#.######...#',
      '#.@...$...*#',
      '#.........*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'tall'], // no square shelf: glaze required
    glazeEnabled: true,
    budget: 53, parSteps: 44,
  }),
  parseChamber({
    id: 10,
    name: 'Twin Kilns',
    hint: 'Two kiln mouths, three pots — and no shelf marked round. Glaze one, route each pot to its own fire.',
    map: [
      '############',
      '#*.........#',
      '#.#####...g#',
      '#.......#$.#',
      '#..$....#..#',
      '#..#####...#',
      '#.@.......*#',
      '#..$....#..#',
      '#.......#.*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['tall', 'tall', 'square'], // no round shelf: glaze required
    glazeEnabled: true,
    budget: 56, parSteps: 47,
  }),
  parseChamber({
    id: 11,
    name: 'The Long Way Round',
    hint: 'The long way round is the only way, and no shelf is marked tall. Glaze one — budget your steps for the journey.',
    map: [
      '############',
      '#*.........#',
      '#.########g#',
      '#.#........#',
      '#.#.$..$...#',
      '#.#......^.#',
      '#.######...#',
      '#.@..$....*#',
      '#.........*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'round', 'square'], // no tall shelf: glaze required
    glazeEnabled: true,
    budget: 67, parSteps: 58,
  }),
  parseChamber({
    id: 12,
    name: 'The Master Firing',
    hint: 'The master firing. The highway grates blow west every 5 steps — time every crossing, or the blow undoes your work.',
    map: [
      '############',
      '#*.........#',
      '#.########.#',
      '#.#.......^#',
      '#.#.$..$...#',
      '#.#.......^#',
      '#.########.#',
      '#.@..$....*#',
      '#.........*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    ventSchedule: { every: 5, dir: 3 }, // highway grates blow west every 5 steps
    budget: 80, parSteps: 71,
  }),
];

export function chamberById(id) {
  return CHAMBERS.find((c) => c.id === id) || null;
}

// ---------------------------------------------------------------- grid helpers
export function inBounds(chamber, x, y) {
  return x >= 0 && y >= 0 && x < chamber.cols && y < chamber.rows;
}

export function isWall(chamber, x, y) {
  if (!inBounds(chamber, x, y)) return true; // outside the room is wall
  return chamber.walls[y][x];
}

function shelfIndexAt(chamber, x, y) {
  for (let i = 0; i < chamber.shelves.length; i++) {
    if (chamber.shelves[i].x === x && chamber.shelves[i].y === y) return i;
  }
  return -1;
}

// A shelf accepts a pot when glaze is off (M1: any pot on any shelf),
// when the shelf is coated, or when the pot's shape matches the mark.
export function shelfAccepts(chamber, run, shelfIdx, pot) {
  if (!chamber.glazeEnabled) return true;
  if (run && run.coatedShelves.has(shelfIdx)) return true;
  return chamber.shelves[shelfIdx].shape === pot.shape;
}

// Pot i is shelved when it rests on a shelf that accepts it.
export function potShelved(chamber, run, pot) {
  const si = shelfIndexAt(chamber, pot.x, pot.y);
  return si >= 0 && shelfAccepts(chamber, run, si, pot);
}

// A pot is wedged when it sits in a corner (a wall on one vertical
// side AND a wall on one horizontal side) without being shelved: it
// can never be pushed again. Named as post-action state feedback.
// M5 fix (M4 playtest carry-over): a pot waiting on a LIVE vent
// grate is not wedged when the next blow can slide it out — the
// vent rescue is real, so the wedged naming must not fire. If the
// slide target is a wall, the blow cannot rescue it and it stays
// wedged. (Pot/keeper occupancy of the target is transient, so
// only the wall check counts here.)
export function potWedged(chamber, run, pot) {
  if (potShelved(chamber, run, pot)) return false;
  const vertWall = isWall(chamber, pot.x, pot.y - 1) || isWall(chamber, pot.x, pot.y + 1);
  const horizWall = isWall(chamber, pot.x - 1, pot.y) || isWall(chamber, pot.x + 1, pot.y);
  if (!(vertWall && horizWall)) return false;
  const sched = chamber.ventSchedule;
  if (sched && chamber.vents.some((v) => v.x === pot.x && v.y === pot.y)) {
    const vd = DIRS[sched.dir];
    if (!isWall(chamber, pot.x + vd.x, pot.y + vd.y)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- runs
export function createRun(chamber) {
  const run = {
    chamber,
    keeper: { ...chamber.keeperStart },
    pots: chamber.potStarts.map((p) => ({ ...p })),
    jars: chamber.jarStarts.map((j) => ({ ...j, taken: false })),
    glazeHeld: 0,
    coatedShelves: new Set(),
    steps: 0,
    time: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null, // 'steps'
    deniedReason: null, // 'wall' | 'potblocked' | 'none' | 'baddir'
    lastEvent: null, // { kind: 'move'|'push'|'vent'|'jar', ... } for feel bundles
    shelvedCount: 0,
    wedged: [], // pot indices currently wedged (recomputed every step)
    score: 0,
    scoreParts: null,
  };
  refreshDerived(run);
  if (run.shelvedCount === chamber.potStarts.length && chamber.potStarts.length > 0) {
    // Defensive: a chamber must never start won. If data ever does,
    // surface it as won rather than silently playing a solved room.
    run.phase = 'won';
    finishScore(run);
  }
  return run;
}

export function startRun(chamberId) {
  const chamber = chamberById(chamberId);
  if (!chamber) return null;
  return createRun(chamber);
}

function refreshDerived(run) {
  run.shelvedCount = run.pots.filter((p) => potShelved(run.chamber, run, p)).length;
  run.wedged = run.pots
    .map((p, i) => (potWedged(run.chamber, run, p) ? i : -1))
    .filter((i) => i >= 0);
}

export function potsShelved(run) {
  return run.shelvedCount;
}

export function finishScore(run) {
  const shelved = run.shelvedCount;
  if (run.phase === 'won') {
    const eff = Math.max(0, run.chamber.budget - run.steps) * 50;
    run.scoreParts = { clear: 1000, pots: shelved * 500, efficiency: eff };
    run.score = 1000 + shelved * 500 + eff;
  } else {
    run.scoreParts = { pots: shelved * 500 };
    run.score = shelved * 500;
  }
  return run.score;
}

// Clear ranks by steps vs solver par: S ≤ par+2, A ≤ par+8, B otherwise.
export function rankFor(run) {
  if (run.phase !== 'won') return null;
  if (run.steps <= run.chamber.parSteps + 2) return 'S';
  if (run.steps <= run.chamber.parSteps + 8) return 'A';
  return 'B';
}

function potIndexAt(run, x, y) {
  for (let i = 0; i < run.pots.length; i++) {
    if (run.pots[i].x === x && run.pots[i].y === y) return i;
  }
  return -1;
}

// One keeper step in direction `dir` (0-3 or 'N'/'E'/'S'/'W').
//  - Plain move onto free floor: costs 1 step.
//  - Stepping into a pot pushes it one cell if the cell beyond is
//    free (not wall, not another pot): costs 1 step.
//  - Denied steps cost 0, change nothing, and NAME the reason:
//    'wall' (wall ahead), 'potblocked' (pot blocked by wall/pot),
//    'none' (run over), 'baddir' (not a direction). Never silence.
// After a push that corners a pot on a non-shelf corner, the event
// names it ('wedged') as post-action state feedback.
// Returns true when the step happened.
export function step(run, dir) {
  run.deniedReason = null;
  run.lastEvent = null;
  if (run.phase !== 'playing') { run.deniedReason = 'none'; return false; }
  const d = typeof dir === 'string' ? DIR_BY_NAME[dir] : dir;
  if (d === undefined || d === null || d < 0 || d > 3) { run.deniedReason = 'baddir'; return false; }
  const chamber = run.chamber;
  const nx = run.keeper.x + DIRS[d].x;
  const ny = run.keeper.y + DIRS[d].y;
  if (isWall(chamber, nx, ny)) { run.deniedReason = 'wall'; return false; }

  const pi = potIndexAt(run, nx, ny);
  let pushed = -1;
  let wedgedNow = false;
  if (pi >= 0) {
    const bx = nx + DIRS[d].x;
    const by = ny + DIRS[d].y;
    if (isWall(chamber, bx, by) || potIndexAt(run, bx, by) >= 0) {
      run.deniedReason = 'potblocked';
      return false;
    }
    run.pots[pi].x = bx;
    run.pots[pi].y = by;
    pushed = pi;
  }
  run.keeper.x = nx;
  run.keeper.y = ny;
  run.steps++;

  // Glaze jars (seeded system): stepping onto a jar collects it when
  // the keeper's hands are not full. Inert in M1 chambers (no jars).
  let collectedJar = false;
  for (const jar of run.jars) {
    if (!jar.taken && jar.x === nx && jar.y === ny && run.glazeHeld < GLAZE_CAPACITY) {
      jar.taken = true;
      run.glazeHeld++;
      collectedJar = true;
    }
  }

  // Heat vents (seeded system): on schedule, pots standing on vents
  // slide one cell in the vent direction if free. Deterministic order
  // (pot index order). Empty schedule in M1 — vents are inert floor.
  let ventSlides = 0;
  let ventBlow = false; // M5: the schedule fired this step (even with no pot to slide)
  const sched = chamber.ventSchedule;
  if (sched && sched.every > 0 && run.steps % sched.every === 0) {
    ventBlow = true;
    const vd = DIRS[sched.dir];
    for (const pot of run.pots) {
      const onVent = chamber.vents.some((v) => v.x === pot.x && v.y === pot.y);
      if (!onVent) continue;
      const tx = pot.x + vd.x;
      const ty = pot.y + vd.y;
      if (isWall(chamber, tx, ty)) continue;
      if (potIndexAt(run, tx, ty) >= 0) continue;
      if (run.keeper.x === tx && run.keeper.y === ty) continue;
      pot.x = tx;
      pot.y = ty;
      ventSlides++;
    }
  }

  const beforeShelved = run.shelvedCount;
  refreshDerived(run);
  if (pushed >= 0 && run.wedged.includes(pushed)) wedgedNow = true;

  run.lastEvent = {
    kind: pushed >= 0 ? 'push' : 'move',
    dir: d,
    pot: pushed,
    wedged: wedgedNow,
    ventSlides,
    ventBlow,
    collectedJar,
    newlyShelved: run.shelvedCount > beforeShelved,
  };

  if (chamber.potStarts.length > 0 && run.shelvedCount === chamber.potStarts.length) {
    run.phase = 'won';
    finishScore(run);
  } else if (run.steps >= chamber.budget) {
    run.phase = 'lost';
    run.failReason = 'steps';
    finishScore(run);
  } else {
    run.score = run.shelvedCount * 500;
  }
  return true;
}

// Spend a held glaze jar to coat a shelf (seeded system, locked in
// M1 UI). Denials name their reason: 'locked' (glaze off in this
// chamber), 'noglaze' (hands empty), 'coated' (already coated),
// 'noshelf' (no such shelf), 'none' (run over).
export function coatShelf(run, shelfIdx) {
  run.deniedReason = null;
  if (run.phase !== 'playing') { run.deniedReason = 'none'; return false; }
  if (!run.chamber.glazeEnabled) { run.deniedReason = 'locked'; return false; }
  if (shelfIdx < 0 || shelfIdx >= run.chamber.shelves.length) { run.deniedReason = 'noshelf'; return false; }
  if (run.coatedShelves.has(shelfIdx)) { run.deniedReason = 'coated'; return false; }
  if (run.glazeHeld <= 0) { run.deniedReason = 'noglaze'; return false; }
  run.glazeHeld--;
  run.coatedShelves.add(shelfIdx);
  refreshDerived(run);
  if (run.chamber.potStarts.length > 0 && run.shelvedCount === run.chamber.potStarts.length) {
    run.phase = 'won';
    finishScore(run);
  } else {
    run.score = run.shelvedCount * 500;
  }
  return true;
}

// ---------------------------------------------------------------- solver
// Exact minimum-step solver: A* over (keeper cell, pot cells in
// identity order — shapes matter under glaze, jars-taken mask,
// coated-shelves mask) with every successful step costing 1 (denied
// steps are no-ops and never solver moves). Certifies each chamber's
// par under the FULL rules (M4: glaze + vents modeled exactly as
// step()/coatShelf() apply them). The heuristic is the sum (vents
// inactive) or max (vents active — one step can slide several pots)
// of each pot's grid distance to its nearest accepting shelf, which
// never overestimates the steps still needed, so the first goal
// popped is optimal.
//
// Coating costs 0 steps and has no range limit, so the solver only
// generates a coat action for a shelf that currently holds a pot it
// does not accept: coating earlier is never better than coating at
// the moment of need, so the restriction loses no optimal line and
// keeps the state space small. Path entries are direction indices
// for steps and { coat: shelfIdx } for coats; replay goes through
// the public step()/coatShelf() hooks.
//
// States with a wedged (cornered, unshelved) pot OFF a shelf are
// pruned: such a pot can never move again. A wedged pot ON a shelf
// is kept — coating can still rescue it. When a vent schedule is
// active the phase (steps mod every) joins the state key, since
// vent slides depend on it.
//
// Options (bot gates): { allowCoat: false } solves shape-only
// routing (the no-glaze one-strategy bot); { ignoreVents: true }
// solves as if the room were static (the vent-blind bot).
//
// Returns { steps, path } or null if unsolvable within the budget.

function popcount(n) {
  let c = 0;
  while (n) { n &= n - 1; c++; }
  return c;
}

function encodeState(chamber, keeper, pots, phase, jarsMask, coatedMask) {
  const base = chamber.cols * chamber.rows;
  let code = keeper.y * chamber.cols + keeper.x;
  // Glaze-off: pot shapes don't matter, so pots are interchangeable
  // and sort canonically (much smaller state space). Glaze-on: pot
  // identity (shape) matters, keep identity order.
  const cells = pots.map((p) => p.y * chamber.cols + p.x);
  if (!chamber.glazeEnabled) cells.sort((a, b) => a - b);
  for (const c of cells) code = code * base + c;
  if (phase !== null) code = code * 64 + phase;
  code = code * (1 << Math.max(1, chamber.jarStarts.length)) + jarsMask;
  code = code * (1 << Math.max(1, chamber.shelves.length)) + coatedMask;
  return code;
}

// Grid distance from every cell to the nearest shelf accepting a
// shape under a coated mask (walls only; pots ignored — a lower
// bound on pushes needed). Precomputed per (shape, coatedMask).
function shelfDistances(chamber) {
  const masks = 1 << Math.max(1, chamber.shelves.length);
  const table = {}; // shape -> [mask] -> Int32Array per cell (-1 = unreachable)
  for (const shape of SHAPES) {
    table[shape] = [];
    for (let mask = 0; mask < masks; mask++) {
      const dist = new Int32Array(chamber.cols * chamber.rows).fill(-1);
      const queue = [];
      chamber.shelves.forEach((s, si) => {
        const accepts = !chamber.glazeEnabled || (mask & (1 << si)) || s.shape === shape;
        if (accepts) { dist[s.y * chamber.cols + s.x] = 0; queue.push([s.x, s.y]); }
      });
      for (let qi = 0; qi < queue.length; qi++) {
        const [x, y] = queue[qi];
        const d0 = dist[y * chamber.cols + x];
        for (const dir of DIRS) {
          const nx = x + dir.x, ny = y + dir.y;
          if (isWall(chamber, nx, ny)) continue;
          const idx = ny * chamber.cols + nx;
          if (dist[idx] !== -1) continue;
          dist[idx] = d0 + 1;
          queue.push([nx, ny]);
        }
      }
      table[shape].push(dist);
    }
  }
  return table;
}

// Dead-square analysis: cells from which a pot can reach some shelf
// by pushes alone (pull-reachability, keeper assumed able to stand
// on any free cell — other pots only restrict further, so cells
// outside the live set are truly dead). A pot on a dead square can
// never be shelved — unless the square is a vent cell, where a
// scheduled slide can still rescue it.
function liveSquares(chamber) {
  const live = new Set();
  const queue = [];
  for (const s of chamber.shelves) {
    live.add(s.y * chamber.cols + s.x);
    queue.push([s.x, s.y]);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const [x, y] = queue[qi];
    for (const d of DIRS) {
      const px = x - d.x, py = y - d.y; // pot's previous cell
      const kx = x - 2 * d.x, ky = y - 2 * d.y; // keeper's standing cell
      if (isWall(chamber, px, py) || isWall(chamber, kx, ky)) continue;
      const idx = py * chamber.cols + px;
      if (!live.has(idx)) { live.add(idx); queue.push([px, py]); }
    }
  }
  return live;
}

function solveFromState(chamber, start, maxSteps, opts = {}) {
  const allowCoat = opts.allowCoat !== false && chamber.glazeEnabled;
  const maxStates = opts.maxStates || 4000000;
  const weight = opts.weight || 1; // >1: faster, possibly suboptimal (tuning only)
  const sched = opts.ignoreVents ? null : chamber.ventSchedule;
  const ventsActive = !!(sched && sched.every > 0);
  const phaseOf = (steps) => (ventsActive ? steps % sched.every : null);
  const coatedSetOf = (mask) => {
    const s = new Set();
    for (let i = 0; i < chamber.shelves.length; i++) if (mask & (1 << i)) s.add(i);
    return s;
  };
  const allShelved = (pots, coatedMask) => {
    const run = { coatedShelves: coatedSetOf(coatedMask) };
    return pots.every((p) => potShelved(chamber, run, p));
  };
  const anyDeadWedged = (pots, coatedMask) => {
    const run = { coatedShelves: coatedSetOf(coatedMask) };
    return pots.some((p) => potWedged(chamber, run, p) && shelfIndexAt(chamber, p.x, p.y) < 0);
  };
  const heldOf = (jarsMask, coatedMask) => popcount(jarsMask) - popcount(coatedMask);
  const distTable = shelfDistances(chamber);
  const allCoatedMask = (1 << chamber.shelves.length) - 1;
  // Admissible heuristic (never overestimates steps still needed):
  //  - No vents: each step moves one pot at most one cell, so the
  //    sum of pot-to-accepting-shelf distances bounds the cost. A
  //    pot shelved via coating needs only its any-shelf distance,
  //    and at most jarsLeft pots can be rescued that way — take the
  //    largest savings, still a lower bound.
  //  - Vents active: one step can push a pot onto a vent AND slide
  //    it (2 cells), and slide other pots too, so only
  //    max_i ceil(d_i / 2) is a safe bound.
  const live = liveSquares(chamber);
  const ventCells = new Set(chamber.vents.map((v) => v.y * chamber.cols + v.x));
  const heuristic = (pots, jarsMask, coatedMask) => {
    const jarsLeft = heldOf(jarsMask, coatedMask)
      + (chamber.jarStarts.length - popcount(jarsMask));
    const canCoat = allowCoat && jarsLeft > 0;
    const ds = [];
    for (const p of pots) {
      const cellIdx = p.y * chamber.cols + p.x;
      if (!live.has(cellIdx) && !ventCells.has(cellIdx)) return Infinity; // dead square
    }
    for (const p of pots) {
      const cell = p.y * chamber.cols + p.x;
      const dMask = distTable[p.shape][coatedMask][cell];
      const dAny = distTable[p.shape][allCoatedMask][cell];
      if (dAny < 0) return Infinity; // no shelf reachable at all
      if (dMask < 0 && !canCoat) return Infinity;
      ds.push({ dMask: dMask < 0 ? Infinity : dMask, dAny });
    }
    if (ventsActive) {
      let max = 0;
      for (const { dMask, dAny } of ds) {
        const d = canCoat ? Math.min(dMask, dAny) : dMask;
        const bound = Math.ceil(d / 2);
        if (bound > max) max = bound;
      }
      return max;
    }
    let sum = 0;
    const savings = [];
    for (const { dMask, dAny } of ds) {
      sum += dMask === Infinity ? dAny : dMask;
      if (dMask !== Infinity && dMask > dAny) savings.push(dMask - dAny);
    }
    if (canCoat) {
      savings.sort((a, b) => b - a);
      for (let i = 0; i < Math.min(jarsLeft, savings.length); i++) sum -= savings[i];
    }
    return sum;
  };

  const startNode = {
    keeper: { ...start.keeper },
    pots: start.pots.map((p) => ({ ...p })),
    jarsMask: start.jarsMask || 0,
    coatedMask: start.coatedMask || 0,
    g: 0,
  };
  if (allShelved(startNode.pots, startNode.coatedMask)) return { steps: 0, path: [] };
  if (heuristic(startNode.pots, startNode.jarsMask, startNode.coatedMask) === Infinity) return null;

  const parent = new Map(); // key -> { prevKey, action }
  const gScore = new Map(); // key -> best g known
  const reconstruct = (key) => {
    const path = [];
    let k = key;
    while (parent.has(k)) {
      const rec = parent.get(k);
      path.unshift(rec.action);
      k = rec.prevKey;
    }
    return path;
  };

  // Binary heap ordered by f = g + h (ties: deeper g first).
  const heap = [];
  const heapPush = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f < heap[i].f || (heap[p].f === heap[i].f && heap[p].g >= heap[i].g)) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const heapPop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && (heap[l].f < heap[m].f || (heap[l].f === heap[m].f && heap[l].g > heap[m].g))) m = l;
        if (r < heap.length && (heap[r].f < heap[m].f || (heap[r].f === heap[m].f && heap[r].g > heap[m].g))) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };

  const startKey = encodeState(chamber, startNode.keeper, startNode.pots, phaseOf(start.steps), startNode.jarsMask, startNode.coatedMask);
  startNode.key = startKey;
  startNode.f = weight * heuristic(startNode.pots, startNode.jarsMask, startNode.coatedMask);
  gScore.set(startKey, 0);
  heapPush(startNode);

  let capped = false;
  const relax = (fromKey, action, keeper, pots, jarsMask, coatedMask, g) => {
    if (capped) return;
    const key = encodeState(chamber, keeper, pots, phaseOf(start.steps + g), jarsMask, coatedMask);
    if (gScore.has(key) && gScore.get(key) <= g) return;
    const h = heuristic(pots, jarsMask, coatedMask);
    if (h === Infinity || g + h > maxSteps) return;
    if (gScore.size >= maxStates) { capped = true; return; }
    gScore.set(key, g);
    parent.set(key, { prevKey: fromKey, action });
    heapPush({ keeper, pots, jarsMask, coatedMask, g, f: g + weight * h, key });
  };

  while (heap.length > 0 && !capped) {
    const node = heapPop();
    if (gScore.get(node.key) < node.g) continue; // stale heap entry
    if (allShelved(node.pots, node.coatedMask)) {
      return { steps: node.g, path: reconstruct(node.key) };
    }
    if (node.g >= maxSteps) continue;
    // Coat actions (0 steps): only for a shelf holding a pot it
    // does not accept, while a jar is in hand.
    if (allowCoat && heldOf(node.jarsMask, node.coatedMask) > 0) {
      for (let si = 0; si < chamber.shelves.length; si++) {
        if (node.coatedMask & (1 << si)) continue;
        const shelf = chamber.shelves[si];
        const occupant = node.pots.find((p) => p.x === shelf.x && p.y === shelf.y);
        if (!occupant) continue;
        const run = { coatedShelves: coatedSetOf(node.coatedMask) };
        if (shelfAccepts(chamber, run, si, occupant)) continue;
        relax(node.key, { coat: si }, node.keeper, node.pots, node.jarsMask, node.coatedMask | (1 << si), node.g);
      }
    }
    for (let d = 0; d < 4; d++) {
      const nx = node.keeper.x + DIRS[d].x;
      const ny = node.keeper.y + DIRS[d].y;
      if (isWall(chamber, nx, ny)) continue;
      const pots = node.pots.map((p) => ({ ...p }));
      const pi = pots.findIndex((p) => p.x === nx && p.y === ny);
      if (pi >= 0) {
        const bx = nx + DIRS[d].x;
        const by = ny + DIRS[d].y;
        if (isWall(chamber, bx, by)) continue;
        if (pots.some((p) => p.x === bx && p.y === by)) continue;
        pots[pi].x = bx;
        pots[pi].y = by;
      }
      const keeper = { x: nx, y: ny };
      // Jar collection mirrors step(): collect when hands not full.
      let jarsMask = node.jarsMask;
      for (let ji = 0; ji < chamber.jarStarts.length; ji++) {
        const jar = chamber.jarStarts[ji];
        if (!(jarsMask & (1 << ji)) && jar.x === nx && jar.y === ny
          && heldOf(jarsMask, node.coatedMask) < GLAZE_CAPACITY) {
          jarsMask |= (1 << ji);
        }
      }
      // Vent slides mirror step() exactly (same order, same rules).
      const g = node.g + 1;
      if (ventsActive && (start.steps + g) % sched.every === 0) {
        const vd = DIRS[sched.dir];
        for (const pot of pots) {
          const onVent = chamber.vents.some((v) => v.x === pot.x && v.y === pot.y);
          if (!onVent) continue;
          const tx = pot.x + vd.x;
          const ty = pot.y + vd.y;
          if (isWall(chamber, tx, ty)) continue;
          if (pots.some((p) => p.x === tx && p.y === ty)) continue;
          if (keeper.x === tx && keeper.y === ty) continue;
          pot.x = tx;
          pot.y = ty;
        }
      }
      if (anyDeadWedged(pots, node.coatedMask)) continue; // dead line
      relax(node.key, d, keeper, pots, jarsMask, node.coatedMask, g);
    }
  }
  return null;
}

export function solve(chamber, opts = {}) {
  return solveFromState(chamber, {
    keeper: chamber.keeperStart, pots: chamber.potStarts, steps: 0, jarsMask: 0, coatedMask: 0,
  }, chamber.budget, opts);
}

export function solveFrom(run) {
  if (run.phase !== 'playing') return null;
  const remaining = run.chamber.budget - run.steps;
  let jarsMask = 0;
  run.jars.forEach((j, i) => { if (j.taken) jarsMask |= (1 << i); });
  let coatedMask = 0;
  for (const si of run.coatedShelves) coatedMask |= (1 << si);
  return solveFromState(run.chamber, {
    keeper: run.keeper, pots: run.pots, steps: run.steps, jarsMask, coatedMask,
  }, remaining);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
