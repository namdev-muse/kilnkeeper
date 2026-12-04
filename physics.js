// Kilnkeeper v0.3.0 — pure simulation core (no DOM, no Canvas).
// (M3 is a feel/juice milestone: the sim rules are unchanged from
// v0.2.0; only the version moves.)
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
// Depth systems SEEDED here, unit-tested, LOCKED in the UI until M4:
//  (a) Glaze economy — glaze jars sit on the floor; stepping onto one
//      collects it (hold at most 3). Spending a jar coats a shelf: a
//      coated shelf accepts any pot, an uncoated shelf accepts only
//      its marked pot shape (round / tall / square). M1 chambers run
//      with glazeEnabled=false, so any pot on any shelf counts.
//  (b) Heat vents — vent cells with a per-chamber vent schedule: every
//      N steps, pots standing on vents slide one cell in the vent
//      direction if free. M1 chambers draw vents dim with empty
//      (null) schedules, so they are inert floor.

export const VERSION = '0.3.0';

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

function parseChamber(def) {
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
  // --- M2 chambers (v0.2.0): 12 total, solver par strictly increasing
  // (9, 19, 27, 28, 30, 33, 34, 36, 44, 47, 56, 69). Each room has its
  // own identity — layout, shelf placement, pot shapes, par. Vent
  // grates (^) are M4 seeds: drawn in the floor, inert until M4 gives
  // them a schedule. Budgets = par + 9 (random-step bot wins 0/50).
  parseChamber({
    id: 4,
    name: 'The Long Shelf',
    hint: 'Three pots, three ledges. Long carries — read the whole room before your first push.',
    map: [
      '###########',
      '#*........#',
      '#.........#',
      '#....$....#',
      '#....##...#',
      '#.@..##...#',
      '#....$...*#',
      '#..$......#',
      '#*........#',
      '###########',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 37, parSteps: 28,
  }),
  parseChamber({
    id: 5,
    name: 'Three Corners',
    hint: 'A shelf in every corner. Shelved corners glow; bare corners wedge.',
    map: [
      '###########',
      '#*.......*#',
      '#.........#',
      '#..$...$..#',
      '#....@....#',
      '#..$......#',
      '#.........#',
      '#*........#',
      '###########',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 39, parSteps: 30,
  }),
  parseChamber({
    id: 6,
    name: 'Brick Crossing',
    hint: 'The brick spine splits the room. Every crossing costs steps — cross with purpose.',
    map: [
      '############',
      '#*....#...*#',
      '#.....#....#',
      '#..$..#....#',
      '#.....#..$.#',
      '#.@.....^..#',
      '#.....#....#',
      '#.$...#..*.#',
      '#.....#....#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 42, parSteps: 33,
  }),
  parseChamber({
    id: 7,
    name: 'The Gauntlet',
    hint: 'Wall stubs guard the shelves. Slip each pot past the brick, not into it.',
    map: [
      '############',
      '#*....#...*#',
      '#..#..#....#',
      '#..#..$..$.#',
      '#..#..#....#',
      '#.@...#....#',
      '#..$.....#.#',
      '#.*.....#*.#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 43, parSteps: 34,
  }),
  parseChamber({
    id: 8,
    name: 'The Ash Pan',
    hint: 'Pots rest in the ash pans. Lift them out gently — the pan walls bite.',
    map: [
      '############',
      '#*........*#',
      '#..........#',
      '#.##....##.#',
      '#.#......#.#',
      '#.#.$..$.#.#',
      '#....@.....#',
      '#..$.......#',
      '#.*........#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 45, parSteps: 36,
  }),
  parseChamber({
    id: 9,
    name: 'The Winding Flue',
    hint: 'The flue winds the long way round. There is no shortcut through brick.',
    map: [
      '############',
      '#*.........#',
      '#.######...#',
      '#.#........#',
      '#.#..$..$..#',
      '#.#......^.#',
      '#.######...#',
      '#.@...$...*#',
      '#.........*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 53, parSteps: 44,
  }),
  parseChamber({
    id: 10,
    name: 'Twin Kilns',
    hint: 'Two kiln mouths, three pots. Route each pot to its own fire.',
    map: [
      '############',
      '#*.........#',
      '#.#####....#',
      '#.......#$.#',
      '#..$....#..#',
      '#..#####...#',
      '#.@.......*#',
      '#..$....#..#',
      '#.......#.*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 56, parSteps: 47,
  }),
  parseChamber({
    id: 11,
    name: 'The Long Way Round',
    hint: 'The long way round is the only way. Budget your steps for the journey.',
    map: [
      '############',
      '#*.........#',
      '#.########.#',
      '#.#........#',
      '#.#.$..$...#',
      '#.#......^.#',
      '#.######...#',
      '#.@..$....*#',
      '#.........*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 65, parSteps: 56,
  }),
  parseChamber({
    id: 12,
    name: 'The Master Firing',
    hint: 'The master firing. Every pot, every shelf, no wasted steps.',
    map: [
      '############',
      '#*.........#',
      '#.########.#',
      '#.#......^.#',
      '#.#.$..$...#',
      '#.#......^.#',
      '#.########.#',
      '#.@..$....*#',
      '#.........*#',
      '############',
    ],
    potShapes: ['round', 'tall', 'square'],
    shelfShapes: ['round', 'tall', 'square'],
    budget: 78, parSteps: 69,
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
export function potWedged(chamber, run, pot) {
  if (potShelved(chamber, run, pot)) return false;
  const vertWall = isWall(chamber, pot.x, pot.y - 1) || isWall(chamber, pot.x, pot.y + 1);
  const horizWall = isWall(chamber, pot.x - 1, pot.y) || isWall(chamber, pot.x + 1, pot.y);
  return vertWall && horizWall;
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
  const sched = chamber.ventSchedule;
  if (sched && sched.every > 0 && run.steps % sched.every === 0) {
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
// Exact minimum-step solver: BFS over (keeper cell, sorted pot cells)
// with every successful step costing 1 (denied steps are no-ops and
// never solver moves). Certifies each chamber's par. States with a
// wedged (cornered, unshelved) pot are pruned: such a pot can never
// move again, so no winning line passes through them. When a vent
// schedule is active the BFS phase (steps mod every) joins the state
// key, since vent slides depend on it. The solver does not model
// glaze coating (M4 concern); M1 chambers run glaze-off, where the
// win test below is exact.
//
// Returns { steps, path } — path is a list of direction indices to
// replay through the public step() hook — or null if unsolvable
// within the chamber budget.

function encodeState(chamber, keeper, pots, phase) {
  const base = chamber.cols * chamber.rows;
  const sorted = pots.map((p) => p.y * chamber.cols + p.x).sort((a, b) => a - b);
  let code = keeper.y * chamber.cols + keeper.x;
  for (const c of sorted) code = code * base + c;
  if (phase !== null) code = code * 64 + phase;
  return code;
}

function solveFromState(chamber, startKeeper, startPots, startSteps, maxSteps) {
  const sched = chamber.ventSchedule;
  const phaseOf = (steps) => (sched && sched.every > 0 ? steps % sched.every : null);
  const fakeRun = { coatedShelves: new Set() }; // glaze-off acceptance
  const allShelved = (pots) => pots.every((p) => potShelved(chamber, fakeRun, p));
  const anyWedged = (pots) => pots.some((p) => potWedged(chamber, fakeRun, p));

  if (allShelved(startPots)) return { steps: 0, path: [] };

  const startKey = encodeState(chamber, startKeeper, startPots, phaseOf(startSteps));
  const parent = new Map(); // key -> { prevKey, dir }
  const seen = new Set([startKey]);
  // Queue entries carry the full state; BFS level = steps taken.
  let frontier = [{ keeper: { ...startKeeper }, pots: startPots.map((p) => ({ ...p })), key: startKey }];
  let depth = 0;
  while (frontier.length > 0 && depth < maxSteps) {
    depth++;
    const next = [];
    for (const node of frontier) {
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
        // Vent slides mirror step() exactly (same order, same rules).
        if (sched && sched.every > 0 && (startSteps + depth) % sched.every === 0) {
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
        if (allShelved(pots)) {
          // Reconstruct the path from the start state.
          const path = [d];
          let k = node.key;
          while (parent.has(k)) {
            const rec = parent.get(k);
            path.unshift(rec.dir);
            k = rec.prevKey;
          }
          return { steps: depth, path };
        }
        if (anyWedged(pots)) continue; // dead line: a wedged pot never moves again
        const key = encodeState(chamber, keeper, pots, phaseOf(startSteps + depth));
        if (seen.has(key)) continue;
        seen.add(key);
        parent.set(key, { prevKey: node.key, dir: d });
        next.push({ keeper, pots, key });
      }
    }
    frontier = next;
  }
  return null;
}

export function solve(chamber) {
  return solveFromState(chamber, chamber.keeperStart, chamber.potStarts, 0, chamber.budget);
}

export function solveFrom(run) {
  if (run.phase !== 'playing') return null;
  const remaining = run.chamber.budget - run.steps;
  return solveFromState(run.chamber, run.keeper, run.pots, run.steps, remaining);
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
