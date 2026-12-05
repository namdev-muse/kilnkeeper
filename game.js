// Kilnkeeper v0.5.0 — game shell (Canvas 2D rendering, screens, feel).
// M5 (PEAK graphics/menu max-out): the room now sits in a dressed
// pottery workshop — pre-rendered backdrop (back-wall shelves with
// pot silhouettes, hanging tools on a top beam, wood-plank floor,
// kiln-mouth arch) with animated lantern sway + kiln flame flicker;
// floor tiles get four procedural variants (smudge / crack / ash
// pile / scorch) instead of one repeating smudge; walls cast a
// ledge shadow onto the floor; shelves get plank grain + brackets;
// the keeper gains arms, apron pocket and a dark silhouette outline;
// pots gain handles, painted bands and a glassy highlight; the
// coated-shelf sheen is high-contrast (M4 carry-over); empty vent
// blows fire heat particles + a soft whoosh instead of silence
// (M4 carry-over); shelved pots breathe occasional ember motes;
// the HUD gains per-pot shape pips that fill ember when shelved.
// M4 (depth systems): the glaze economy and heat vents go live.
// Step onto a glaze jar to carry it (jars show on the keeper's
// belt); tap the Glaze chip (or press G) then tap a shelf to spend
// a jar and glaze it — a glazed shelf takes any pot, an unglazed
// shelf only its painted shape. Live vent grates blow on schedule
// and slide pots standing on them; the Vents chip names the
// schedule. Every new event fires its bundle (jar clink, coat
// brush, vent whoosh) and names its outcome — never silence.
// Pure sim lives in physics.js; this file owns presentation + input.
//
// M1 core: pottery workshop at dusk — terracotta pots (round / tall /
// square silhouettes), brick kiln walls with procedural brick texture,
// ash-grey floor with per-tile variation, brick shelf ledges with
// painted shape marks, a keeper in canvas apron + cap, ember vent
// grates (cold in M1), drifting ember motes, kiln glow pulse behind
// the menu, vignette. Menu runs over a live animated scene: a demo
// keeper pushes pots along the solver route behind the panels.
// Feedback bundles per event (step scuff / pot scrape / shelf thunk +
// chime / denied thud / wedged knock / clear bell) with particles,
// trauma shake and pops. Generative workshop music lifts with pots
// shelved. Locked glaze/vent slots name their lock (M4 systems).
//
// Inputs are discrete taps only (keys, step buttons, adjacent-cell
// clicks) — never holds — so tap-only playtest tooling can play.
import {
  VERSION, CHAMBERS, chamberById, startRun, step, coatShelf, solve, solveFrom,
  rankFor, potsShelved, potShelved, shelfAccepts, DIRS, GLAZE_CAPACITY,
} from './physics.js';

const SAVE_KEY = 'kilnkeeper-save-v1';
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function defaultSave() {
  return {
    version: 1,
    best: {},
    unlocked: 1,
    settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
  };
}
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const s = JSON.parse(raw);
    const d = defaultSave();
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
  } catch { return defaultSave(); }
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let noiseBuffer = null;
let musicTimer = null;
let musicStep = 0;
const audioState = { hasAudio: false, musicOn: false, musicPlaying: false };

function ensureAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    masterGain.connect(audioCtx.destination);
    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.5, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    audioState.hasAudio = true;
  } catch { audioCtx = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
  if (!audioCtx || !save.settings.sfx || save.settings.muted) return;
  const t = audioCtx.currentTime + when;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.05);
}
function noise(dur, freq, vol, type = 'bandpass', when = 0, slideTo = null) {
  if (!audioCtx || !noiseBuffer || !save.settings.sfx || save.settings.muted) return;
  const t = audioCtx.currentTime + when;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const f = audioCtx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(masterGain);
  src.start(t); src.stop(t + dur + 0.05);
}
const sfx = {
  tick() { tone(900, 0.04, 'square', 0.05); },
  step() { noise(0.07, 500, 0.10); }, // boot scuff on ash
  scrape() { noise(0.16, 900, 0.14, 'bandpass', 0, 350); tone(140, 0.12, 'triangle', 0.06); }, // clay on stone
  shelf() { tone(120, 0.14, 'sine', 0.28); tone(880, 0.2, 'sine', 0.18, 0.05); tone(1318, 0.26, 'sine', 0.12, 0.11); }, // thunk + chime
  denied() { tone(90, 0.16, 'sine', 0.24); noise(0.08, 300, 0.10, 'lowpass'); }, // dull brick thud (wall)
  deniedPot() { tone(320, 0.1, 'triangle', 0.16); tone(210, 0.14, 'triangle', 0.12, 0.05); noise(0.06, 1400, 0.06); }, // clay clink (pot blocked)
  restart() { noise(0.28, 600, 0.12, 'bandpass', 0, 1800); tone(392, 0.22, 'triangle', 0.14, 0.08); tone(587, 0.3, 'triangle', 0.12, 0.18); }, // broom whoosh + fresh bell
  wedged() { tone(180, 0.1, 'square', 0.14); tone(160, 0.14, 'square', 0.12, 0.09); }, // hollow knock
  jar() { tone(1568, 0.12, 'sine', 0.16); tone(2093, 0.18, 'sine', 0.12, 0.06); noise(0.05, 2600, 0.05); }, // glass jar clink
  coat() { noise(0.22, 1100, 0.10, 'bandpass', 0, 500); tone(740, 0.18, 'sine', 0.10, 0.08); }, // wet glaze brush
  vent() { noise(0.3, 700, 0.13, 'bandpass', 0, 1900); tone(220, 0.2, 'sawtooth', 0.05); }, // hot vent whoosh
  ventEmpty() { noise(0.22, 600, 0.06, 'bandpass', 0, 1500); }, // soft whoosh: blow with no pot to slide (M5)
  wrongShelf() { tone(196, 0.14, 'triangle', 0.16); tone(147, 0.2, 'triangle', 0.12, 0.07); }, // dull unset clunk
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.2, i * 0.11)); }, // kiln bell
  lose() { tone(196, 0.3, 'sawtooth', 0.14); tone(131, 0.45, 'sawtooth', 0.12, 0.14); },
  lowSteps() { tone(660, 0.09, 'square', 0.10); tone(660, 0.09, 'square', 0.10, 0.12); },
};
const CHORDS = [[174.6, 220, 261.6], [146.8, 174.6, 220], [130.8, 164.8, 196], [196, 246.9, 293.7]];
function musicLift() {
  const run = state.run || state.demoRun;
  const shelved = run ? potsShelved(run) : 0;
  return shelved === 0 ? 1 : shelved === 1 ? 2 : 4;
}
function musicVoices() {
  const run = state.run || state.demoRun;
  const shelved = run ? potsShelved(run) : 0;
  return shelved === 0 ? 1 : shelved === 1 ? 2 : 3;
}
function musicNote(freq, vol, dur = 0.6) {
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.05);
}
function musicTick() {
  if (!audioCtx || !save.settings.music || save.settings.muted) return;
  const chord = CHORDS[Math.floor(musicStep / 4) % CHORDS.length];
  const lift = musicLift();
  const voices = musicVoices();
  const note = chord[musicStep % chord.length] * lift;
  musicNote(note, 0.045);
  if (voices >= 2) musicNote(note * 1.25, 0.026, 0.45);
  if (voices >= 3 && musicStep % 4 === 0) musicNote(chord[0] * 0.5, 0.055, 0.8);
  musicStep++;
}
function setMusic(on) {
  save.settings.music = on;
  audioState.musicOn = on;
  if (on && audioCtx && !musicTimer) {
    musicTimer = setInterval(musicTick, 300);
    audioState.musicPlaying = true;
  } else if (!on && musicTimer) {
    clearInterval(musicTimer);
    musicTimer = null;
    audioState.musicPlaying = false;
  }
  persist();
}

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // menu | chambers | howto | settings | playing | pause | complete | gameover
  chamberId: 1,
  run: null,
  vis: null, // visual (tweened) positions for state.run
  demoRun: null,
  demoVis: null,
  demoChamber: 1,
  demoTimer: 0,
  demoPath: [],
  autopilot: false,
  autopilotTimer: 0,
  autopilotPath: [],
  done: false,
  won: false,
  sessionUnlock: false,
  warnedLow5: false,
  warnedLow2: false,
  coatMode: false, // Glaze chip armed: next shelf tap coats it (M4)
};
const feel = {
  trauma: 0, timeScale: 1, slowMoT: 0, hitStopT: 0,
  flashT: 0, flashMax: 0, flashColor: '255,240,220', zoomT: 0,
  particles: [], pops: [], shockwaves: [],
  motes: [], // ambient ember motes (screen space, always drifting)
  fxCounts: { step: 0, push: 0, shelf: 0, denied: 0, wedged: 0, solve: 0, fail: 0, restart: 0, jar: 0, coat: 0, vent: 0, ventBlow: 0, wrongshelf: 0 },
  emberT: 0, // ambient ember timer for shelved pots (M5)
};
let fpsFrames = 0;
let fpsTime = 0;
let fpsShown = 0;

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'chambers', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== name);
  const inGame = name === null || state.phase === 'playing' || state.phase === 'pause';
  $('hud').classList.toggle('hidden', !inGame);
  $('dpad').classList.toggle('hidden', !inGame);
  if (name === 'menu') refreshMenu();
  if (name === 'chambers') refreshChambers();
  const focusMap = { menu: 'btn-play', chambers: null, howto: 'btn-howto-back', settings: 'btn-settings-back', pause: 'btn-resume', complete: 'btn-next', gameover: 'btn-retry' };
  const f = focusMap[name];
  if (f) { const el = $(f); if (el) el.focus(); }
  if (name === 'chambers') {
    const first = document.querySelector('#chamber-grid .level-card:not(:disabled)');
    if (first) first.focus();
    const panel = document.querySelector('#chambers .panel');
    if (panel) panel.scrollTop = 0;
  }
}

function toast(msg, ms = 2400) {
  const el = $('hud-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}
function clearTransient() {
  $('hud-toast').classList.add('hidden');
  clearTimeout(toast._t);
  feel.pops.length = 0;
}
function hudPulse(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('hud-pulse');
  void el.offsetWidth;
  el.classList.add('hud-pulse');
}

function refreshMenu() {
  const cleared = Object.keys(save.best).length;
  $('menu-best').textContent = cleared > 0
    ? `${cleared} chamber${cleared === 1 ? '' : 's'} cleared`
    : 'No chambers cleared yet — Play starts Chamber 1.';
  $('menu-version').textContent = `Kilnkeeper v${VERSION} — ${CHAMBERS.length} chambers`;
}
function refreshChambers() {
  const grid = $('chamber-grid');
  grid.innerHTML = '';
  for (const c of CHAMBERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'level-card';
    const locked = c.id > save.unlocked && !state.sessionUnlock;
    b.disabled = locked;
    const best = save.best[c.id];
    b.innerHTML = `<span class="card-name">${c.id}. ${c.name}</span>` +
      `<span class="card-best">Par ${c.parSteps} · ${c.potStarts.length} pot${c.potStarts.length === 1 ? '' : 's'}</span>` +
      (locked ? '<span class="card-best">Locked</span>' :
        best ? `<span class="card-best">Best ${best.score}</span><span class="card-rank rank-${best.rank}">RANK ${best.rank}</span>` :
        '<span class="card-best">Not cleared</span>');
    b.addEventListener('click', () => { sfx.tick(); startChamber(c.id); });
    b.addEventListener('mouseenter', () => sfx.tick());
    grid.appendChild(b);
  }
}

// ------------------------------------------------------------------ visual positions
// The sim applies instantly; visual positions tween toward it so steps
// and pushes read as motion instead of teleports.
function makeVis(run) {
  return {
    keeper: { x: run.keeper.x, y: run.keeper.y },
    pots: run.pots.map((p) => ({ x: p.x, y: p.y })),
    facing: 1, // E
    bobT: 0,
  };
}
function syncVis(vis, run, dt) {
  const k = Math.min(1, dt * 11);
  vis.keeper.x += (run.keeper.x - vis.keeper.x) * k;
  vis.keeper.y += (run.keeper.y - vis.keeper.y) * k;
  run.pots.forEach((p, i) => {
    if (!vis.pots[i]) vis.pots[i] = { x: p.x, y: p.y };
    vis.pots[i].x += (p.x - vis.pots[i].x) * k;
    vis.pots[i].y += (p.y - vis.pots[i].y) * k;
  });
  const moving = Math.abs(run.keeper.x - vis.keeper.x) + Math.abs(run.keeper.y - vis.keeper.y) > 0.02;
  vis.bobT = moving ? vis.bobT + dt * 14 : 0;
}

// ------------------------------------------------------------------ run control
const solutionCache = new Map();
function cachedSolution(chamber) {
  if (!solutionCache.has(chamber.id)) solutionCache.set(chamber.id, solve(chamber));
  return solutionCache.get(chamber.id);
}

function beginRun(run) {
  state.run = run;
  state.chamberId = run.chamber.id;
  state.phase = 'playing';
  state.done = false;
  state.won = false;
  state.autopilotPath = [];
  state.autopilotTimer = 0;
  state.warnedLow5 = false;
  state.warnedLow2 = false;
  state.coatMode = false;
  state.vis = makeVis(run);
  clearTransient();
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('dpad').classList.remove('hidden');
  updateHud();
  toast(run.chamber.hint, 3600);
  if (save.settings.music) setMusic(true);
}

function startChamber(id) {
  ensureAudio();
  const run = startRun(id);
  if (!run) return;
  beginRun(run);
}

function restartCurrent() {
  startChamber(state.chamberId);
  // Restart bundle (M3): broom whoosh + soft flash + ash burst at the
  // keeper's start cell + a toast that names the reset (failure is
  // cheap and instant, never silent).
  feel.fxCounts.restart++;
  sfx.restart();
  feel.flashColor = '255,240,220';
  feel.flashT = save.settings.flash ? 0.22 : 0;
  feel.flashMax = 0.22;
  if (state.run) {
    burst(state.run.keeper.x + 0.5, state.run.keeper.y + 0.5, '#c9b294', 12);
    toast(`Chamber reset — full steps. ${state.run.chamber.hint}`, 3600);
  }
}

function fireFailBundle(run) {
  feel.fxCounts.fail++;
  sfx.lose();
  feel.trauma = Math.min(1, feel.trauma + 0.6);
  feel.flashColor = '180,60,40';
  feel.flashT = save.settings.flash ? 0.35 : 0;
  feel.flashMax = 0.35;
  burst(run.keeper.x + 0.5, run.keeper.y + 0.5, '#8a6a4a', 20);
  if (run.score > 0) feel.pops.push({ x: run.chamber.cols / 2, y: 1.2, text: '+' + run.score, t: 0 });
}
function endRun() {
  const run = state.run;
  if (!run) return;
  state.done = true;
  state.won = run.phase === 'won';
  if (run.phase === 'won') {
    const rank = rankFor(run);
    const prev = save.best[run.chamber.id];
    if (!prev || run.score > prev.score) {
      save.best[run.chamber.id] = { score: run.score, steps: run.steps, rank };
    }
    if (run.chamber.id >= save.unlocked) save.unlocked = Math.min(CHAMBERS.length, run.chamber.id + 1);
    persist();
    feel.fxCounts.solve++;
    sfx.win();
    feel.hitStopT = 0.12;
    feel.slowMoT = 0.5;
    feel.flashColor = '255,220,170';
    feel.flashT = save.settings.flash ? 0.4 : 0;
    feel.flashMax = 0.4;
    feel.zoomT = 0.4;
    for (const p of run.pots) {
      feel.shockwaves.push({ x: p.x + 0.5, y: p.y + 0.5, t: 0, life: 0.6 });
      burst(p.x + 0.5, p.y + 0.5, '#ffb84d', 18);
    }
    feel.pops.push({ x: run.chamber.cols / 2, y: 1.2, text: '+' + run.score, t: 0 });
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'complete';
      const isLast = run.chamber.id >= CHAMBERS.length;
      $('complete-title').textContent = isLast ? 'All Chambers Clear' : 'Chamber Clear';
      $('complete-rank').textContent = 'RANK ' + rank;
      $('complete-rank').className = 'rank-' + rank;
      $('complete-score').textContent = 'Score ' + run.score;
      $('complete-detail').textContent =
        `${run.chamber.name} cleared in ${run.steps} steps (par ${run.chamber.parSteps}) in ${formatTime(run.time)}`;
      const parts = run.scoreParts;
      $('complete-parts').textContent = parts
        ? `Clear ${parts.clear} + Pots ${parts.pots} + Steps left ${parts.efficiency} = ${run.score}`
        : '';
      $('btn-next').classList.toggle('hidden', isLast);
      $('btn-next').disabled = isLast;
      showScreen('complete');
      if (isLast) $('btn-complete-menu').focus();
    }, 1500);
  } else {
    fireFailBundle(run);
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'gameover';
      $('gameover-title').textContent = 'Out of Steps';
      $('gameover-detail').textContent =
        `${run.chamber.name}: no steps left. ${potsShelved(run)}/${run.chamber.potStarts.length} pots shelved in ${run.steps} steps. Score ${run.score}.`;
      showScreen('gameover');
    }, 1200);
  }
}

function quitToMenu() {
  state.phase = 'menu';
  state.run = null;
  state.autopilot = false;
  state.coatMode = false;
  clearTransient();
  showScreen('menu');
}

// Pots resting on a shelf that does not accept them (M4 glaze rule):
// state feedback only — where things ARE, never where they should go.
function wrongShelfPots(run) {
  if (!run || !run.chamber.glazeEnabled) return [];
  const out = [];
  run.pots.forEach((p, i) => {
    const si = run.chamber.shelves.findIndex((s) => s.x === p.x && s.y === p.y);
    if (si >= 0 && !shelfAccepts(run.chamber, run, si, p)) out.push({ pot: i, shelf: si });
  });
  return out;
}
const DIR_WORD = ['north', 'east', 'south', 'west'];

function formatTime(t) {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function updateHud(pulse = false) {
  const run = state.run;
  if (!run) return;
  // HUD shows current run state only — chamber, pots shelved now,
  // steps left now, time now, score now. Never a stale max or best.
  $('hud-chamber').textContent = `Chamber ${run.chamber.id}: ${run.chamber.name}`;
  const potsEl = $('hud-pots');
  const potsText = `Pots ${potsShelved(run)}/${run.chamber.potStarts.length}`;
  if (potsEl.textContent !== potsText) {
    potsEl.textContent = potsText;
    if (pulse) hudPulse('hud-pots');
  }
  // Per-pot shape pips (M5): one clay silhouette per pot in chamber
  // order, ember-filled once that pot is shelved — progression you
  // can read without counting numbers.
  const pipsEl = $('hud-pots-pips');
  if (pipsEl) {
    const sig = run.pots.map((p) => p.shape[0] + (potShelved(run.chamber, run, p) ? '1' : '0')).join('');
    if (pipsEl.dataset.sig !== sig) {
      pipsEl.dataset.sig = sig;
      pipsEl.innerHTML = run.pots.map((p) =>
        `<span class="pot-pip pip-${p.shape}${potShelved(run.chamber, run, p) ? ' shelved' : ''}"></span>`).join('');
    }
  }
  const left = run.chamber.budget - run.steps;
  const stepsEl = $('hud-steps');
  const stepsText = `Steps left ${left}`;
  if (stepsEl.textContent !== stepsText) {
    stepsEl.textContent = stepsText;
    if (pulse) hudPulse('hud-steps');
  }
  const fill = $('hud-steps-fill');
  fill.style.width = `${Math.max(0, (left / run.chamber.budget) * 100)}%`;
  fill.classList.toggle('low', left <= 2);
  fill.classList.toggle('warn', left <= 5 && left > 2);
  stepsEl.classList.toggle('steps-warn', left <= 5 && left > 2);
  stepsEl.classList.toggle('steps-low', left <= 2 && run.phase === 'playing');
  if (run.phase === 'playing' && left === 5 && !state.warnedLow5) {
    state.warnedLow5 = true;
    sfx.lowSteps();
    toast('5 steps left — plan the route.', 2400);
  }
  if (run.phase === 'playing' && left === 2 && !state.warnedLow2) {
    state.warnedLow2 = true;
    sfx.lowSteps();
    toast('2 steps left — make them count.', 2400);
  }
  $('hud-time').textContent = `Time ${formatTime(run.time)}`;
  const scoreEl = $('hud-score');
  const scoreText = `Score ${run.score}`;
  if (scoreEl.textContent !== scoreText) {
    scoreEl.textContent = scoreText;
    if (pulse) hudPulse('hud-score');
  }
  // Dynamic hint: current-state guidance only (never names the next
  // push — position/state, no oracle).
  const hintEl = $('hud-hint');
  const potsLeft = run.chamber.potStarts.length - potsShelved(run);
  let hintText = 'Shelve every pot';
  let wedgedHint = false;
  if (run.phase === 'playing') {
    if (run.wedged.length > 0) { hintText = 'A pot is wedged — R restarts'; wedgedHint = true; }
    else if (wrongShelfPots(run).length > 0) { hintText = 'A pot sits on the wrong-marked shelf'; wedgedHint = true; }
    else if (left <= 2) hintText = 'Last steps — make them count';
    else if (left <= 5) hintText = 'Low steps — plan the route';
    else if (potsLeft === 1) hintText = '1 pot to shelve';
    else if (potsLeft > 1) hintText = `${potsLeft} pots to shelve`;
  }
  if (hintEl.textContent !== hintText) hintEl.textContent = hintText;
  hintEl.classList.toggle('hint-wedged', wedgedHint);
  updateChips(run);
}

// M4 system chips: live state only. Glaze shows jars in hand as pips
// (and arms coat mode); Vents names the blow schedule. In chambers
// where a system is off, the chip stays a "?" slot that names why.
function updateChips(run) {
  const glazeChip = $('chip-glaze');
  const ventsChip = $('chip-vents');
  if (!run) return;
  if (!run.chamber.glazeEnabled) {
    glazeChip.textContent = 'Glaze ?';
    glazeChip.classList.remove('live', 'armed');
    glazeChip.title = 'Glaze is locked in this chamber';
  } else if (state.coatMode) {
    glazeChip.textContent = 'Tap a shelf…';
    glazeChip.classList.add('live', 'armed');
    glazeChip.title = 'Coat mode: tap a shelf to glaze it';
  } else {
    const pips = '●'.repeat(run.glazeHeld) + '○'.repeat(Math.max(0, GLAZE_CAPACITY - run.glazeHeld));
    glazeChip.textContent = `Glaze ${pips}`;
    glazeChip.classList.add('live');
    glazeChip.classList.remove('armed');
    glazeChip.title = run.glazeHeld > 0 ? 'Tap, then tap a shelf to glaze it' : 'Step onto a glaze jar to pick one up';
  }
  const sched = run.chamber.ventSchedule;
  if (!sched) {
    ventsChip.textContent = 'Vents ?';
    ventsChip.classList.remove('live', 'armed');
    ventsChip.title = 'Heat vents are cold in this chamber';
  } else {
    const inSteps = sched.every - (run.steps % sched.every);
    ventsChip.textContent = `Vents ${DIRS[sched.dir].name} · ${inSteps}`;
    ventsChip.classList.add('live');
    ventsChip.classList.remove('armed');
    ventsChip.title = `Vents blow ${DIR_WORD[sched.dir]} every ${sched.every} steps — next blow in ${inSteps}`;
  }
}

// ------------------------------------------------------------------ input
const DENIED_TEXT = {
  wall: 'Brick wall — no way through.',
  potblocked: 'The pot is blocked — it cannot slide that way.',
  none: 'Chamber over.',
  baddir: 'Step north, east, south or west.',
  noglaze: 'No glaze in hand — step onto a glaze jar first.',
  coated: 'That shelf is already glazed.',
  noshelf: 'That is not a shelf.',
  locked: 'Glaze is locked in this chamber — the shelf marks are paint only here.',
};

// Spend a glaze jar to coat a shelf (M4). Denials name their reason,
// free of charge — never silence.
function tryCoat(shelfIdx) {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  const beforeShelved = potsShelved(run);
  const ok = coatShelf(run, shelfIdx);
  state.coatMode = false;
  if (!ok) {
    feel.fxCounts.denied++;
    sfx.deniedPot();
    feel.trauma = Math.min(1, feel.trauma + 0.12);
    toast(DENIED_TEXT[run.deniedReason] || 'Cannot glaze that shelf.');
    updateHud();
    return false;
  }
  feel.fxCounts.coat++;
  sfx.coat();
  const shelf = run.chamber.shelves[shelfIdx];
  burst(shelf.x + 0.5, shelf.y + 0.5, '#f3e5cf', 12);
  feel.shockwaves.push({ x: shelf.x + 0.5, y: shelf.y + 0.5, t: 0, life: 0.4 });
  if (potsShelved(run) > beforeShelved) {
    feel.fxCounts.shelf++;
    sfx.shelf();
    feel.trauma = Math.min(1, feel.trauma + 0.3);
    feel.hitStopT = Math.max(feel.hitStopT, 0.045);
    burst(shelf.x + 0.5, shelf.y + 0.5, '#ffb84d', 14);
    feel.pops.push({ x: shelf.x + 0.5, y: shelf.y, text: 'SHELVED', t: 0 });
    if (run.phase !== 'won') toast(`Shelf glazed — the pot sets. ${potsShelved(run)}/${run.chamber.potStarts.length} shelved.`);
  } else {
    toast('Shelf glazed — it takes any pot now.');
  }
  updateHud(true);
  if (run.phase !== 'playing') endRun();
  return true;
}

function toggleCoatMode() {
  const run = state.run;
  if (!run || state.phase !== 'playing') return;
  if (!run.chamber.glazeEnabled) {
    toast(DENIED_TEXT.locked, 3200);
    return;
  }
  if (state.coatMode) {
    state.coatMode = false;
    toast('Glaze put away.');
  } else if (run.glazeHeld <= 0) {
    toast(DENIED_TEXT.noglaze);
    sfx.deniedPot();
    return;
  } else {
    state.coatMode = true;
    toast('Tap a shelf to glaze it — tap Glaze again to cancel.');
  }
  updateHud();
}
function tryStep(dir) {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  const d = typeof dir === 'string' ? { N: 0, E: 1, S: 2, W: 3 }[dir] : dir;
  if (d === undefined) return false;
  state.vis.facing = d;
  const beforeShelved = potsShelved(run);
  const beforeWrong = new Set(wrongShelfPots(run).map((w) => w.pot));
  const ok = step(run, d);
  if (!ok) {
    // Denied bundle: thud + dust puff + small shake + the named
    // reason, all in the input frame — never silence.
    feel.fxCounts.denied++;
    // Wall vs pot-blocked sound different (brick thud vs clay clink)
    // so the reason is audible before the toast is read.
    if (run.deniedReason === 'potblocked') sfx.deniedPot(); else sfx.denied();
    feel.trauma = Math.min(1, feel.trauma + 0.18);
    const kx = run.keeper.x + DIRS[d].x;
    const ky = run.keeper.y + DIRS[d].y;
    burst(kx + 0.5, ky + 0.5, '#b8a894', 7);
    toast(DENIED_TEXT[run.deniedReason] || 'Step denied.');
    return false;
  }
  const ev = run.lastEvent;
  if (ev && ev.kind === 'push') {
    feel.fxCounts.push++;
    sfx.scrape();
    const pot = run.pots[ev.pot];
    burst(pot.x + 0.5, pot.y + 0.9, '#c9b294', 8); // dust kicked at the base
    // Scrape streak: ash dragged behind the pot, opposite the push.
    burst(pot.x + 0.5 - DIRS[d].x * 0.6, pot.y + 0.5 - DIRS[d].y * 0.6, '#a98f6d', 5);
    feel.hitStopT = Math.max(feel.hitStopT, 0.02); // clay bites, then slides
    feel.trauma = Math.min(1, feel.trauma + 0.06);
    if (ev.wedged) {
      feel.fxCounts.wedged++;
      sfx.wedged();
      feel.trauma = Math.min(1, feel.trauma + 0.22);
      burst(pot.x + 0.5, pot.y + 0.5, '#8a6a4a', 10);
      const onShelf = run.chamber.shelves.some((s) => s.x === pot.x && s.y === pot.y);
      toast(onShelf && run.chamber.glazeEnabled
        ? 'Pot wedged on the shelf — it cannot move, but glaze can still set it: coat the shelf.'
        : 'Pot wedged in the corner — it cannot move again. Press R to restart.', 3400);
    }
  } else {
    feel.fxCounts.step++;
    sfx.step();
    // Ash dust kicked up at the keeper's boots (M3 step bundle).
    burst(run.keeper.x + 0.5, run.keeper.y + 0.85, '#b8a894', 3);
  }
  if (ev && ev.newlyShelved && potsShelved(run) > beforeShelved) {
    feel.fxCounts.shelf++;
    sfx.shelf();
    feel.trauma = Math.min(1, feel.trauma + 0.3);
    feel.hitStopT = Math.max(feel.hitStopT, 0.045);
    for (const p of run.pots) {
      if (potShelved(run.chamber, run, p)) {
        burst(p.x + 0.5, p.y + 0.5, '#ffb84d', 14);
        feel.shockwaves.push({ x: p.x + 0.5, y: p.y + 0.5, t: 0, life: 0.45 });
        feel.pops.push({ x: p.x + 0.5, y: p.y, text: 'SHELVED', t: 0 });
      }
    }
    if (run.phase !== 'won') toast(`Pot shelved — ${potsShelved(run)}/${run.chamber.potStarts.length}`);
  }
  // M4 bundles: jar pickup, vent blow, wrong-marked shelf landing.
  if (ev && ev.collectedJar) {
    feel.fxCounts.jar++;
    sfx.jar();
    burst(run.keeper.x + 0.5, run.keeper.y + 0.5, '#f3e5cf', 8);
    feel.pops.push({ x: run.keeper.x + 0.5, y: run.keeper.y, text: 'GLAZE', t: 0 });
    toast(`Glaze jar in hand (${run.glazeHeld}/${GLAZE_CAPACITY}) — tap Glaze, then tap a shelf to coat it.`);
  }
  if (ev && ev.ventBlow) {
    feel.fxCounts.ventBlow++;
    if (ev.ventSlides > 0) {
      feel.fxCounts.vent++;
      sfx.vent();
      feel.trauma = Math.min(1, feel.trauma + 0.1);
      for (const v of run.chamber.vents) burst(v.x + 0.5, v.y + 0.5, '#e8a33d', 6);
      toast(`The vents blow ${DIR_WORD[run.chamber.ventSchedule.dir]} — a pot slides!`, 1800);
    } else {
      // Empty blow (M5, M4 carry-over): the schedule fired with no
      // pot on a grate — heat shimmer + a soft whoosh so the blow
      // is never silent; the Vents chip already names the timing.
      sfx.ventEmpty();
      for (const v of run.chamber.vents) burst(v.x + 0.5, v.y + 0.5, '#e8a33d', 3);
    }
  }
  const newWrong = wrongShelfPots(run).filter((w) => !beforeWrong.has(w.pot));
  if (newWrong.length > 0 && run.phase === 'playing') {
    feel.fxCounts.wrongshelf++;
    sfx.wrongShelf();
    const w = newWrong[0];
    const shelf = run.chamber.shelves[w.shelf];
    const pot = run.pots[w.pot];
    toast(`That shelf is marked ${shelf.shape} — this ${pot.shape} pot won't set there. Coat it with glaze, or route the ${shelf.shape} pot here.`, 3400);
  }
  updateHud(true);
  if (run.phase !== 'playing') endRun();
  return true;
}

function cellFromEvent(ev) {
  const run = state.run;
  if (!run) return null;
  const rect = canvas.getBoundingClientRect();
  const sx = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const sy = (ev.clientY - rect.top) * (canvas.height / rect.height);
  const layout = computeLayout(run.chamber);
  const gx = Math.floor((sx - layout.ox) / layout.cell);
  const gy = Math.floor((sy - layout.oy) / layout.cell);
  if (gx < 0 || gy < 0 || gx >= run.chamber.cols || gy >= run.chamber.rows) return null;
  return { x: gx, y: gy };
}
canvas.addEventListener('pointerdown', (ev) => {
  ensureAudio();
  if (state.phase !== 'playing' || !state.run) return;
  const cell = cellFromEvent(ev);
  if (!cell) return;
  // Coat mode (M4): a shelf tap spends a glaze jar; any other tap
  // cancels the mode by name. Discrete taps only, like everything.
  if (state.coatMode) {
    const si = state.run.chamber.shelves.findIndex((s) => s.x === cell.x && s.y === cell.y);
    if (si >= 0) { tryCoat(si); return; }
    state.coatMode = false;
    toast('Glaze put away — tap a shelf to coat it.');
    updateHud();
    return;
  }
  const dx = cell.x - state.run.keeper.x;
  const dy = cell.y - state.run.keeper.y;
  if (Math.abs(dx) + Math.abs(dy) === 1) {
    const d = dx === 1 ? 1 : dx === -1 ? 3 : dy === 1 ? 2 : 0;
    tryStep(d);
  } else if (dx !== 0 || dy !== 0) {
    // Clicking further away names why nothing happened.
    feel.fxCounts.denied++;
    sfx.denied();
    toast('The keeper steps one cell at a time — tap a neighbouring cell.');
  }
});

window.addEventListener('keydown', (ev) => {
  ensureAudio();
  const k = ev.key;
  if (k === 'm' || k === 'M') {
    save.settings.muted = !save.settings.muted;
    if (masterGain) masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    persist();
    return;
  }
  if (state.phase === 'playing') {
    if (k === 'Escape' && state.coatMode) { state.coatMode = false; toast('Glaze put away.'); updateHud(); return; }
    if (k === 'p' || k === 'P' || k === 'Escape') { pauseGame(); return; }
    if (k === 'r' || k === 'R') { restartCurrent(); return; }
    if (k === 'g' || k === 'G') { toggleCoatMode(); return; }
    if (ev.repeat) return; // discrete taps only — never a hold
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { ev.preventDefault(); tryStep(3); }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { ev.preventDefault(); tryStep(1); }
    else if (k === 'ArrowUp' || k === 'w' || k === 'W') { ev.preventDefault(); tryStep(0); }
    else if (k === 'ArrowDown' || k === 's' || k === 'S') { ev.preventDefault(); tryStep(2); }
  } else if (state.phase === 'pause' && (k === 'p' || k === 'P' || k === 'Escape' || k === 'Enter')) {
    resumeGame();
  }
});

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  showScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('dpad').classList.remove('hidden');
}

// Buttons (hover tick + press feedback via CSS).
function bind(id, fn) {
  const el = $(id);
  el.addEventListener('click', () => { ensureAudio(); sfx.tick(); fn(); });
  el.addEventListener('mouseenter', () => sfx.tick());
}
bind('btn-play', () => startChamber(Math.min(save.unlocked, CHAMBERS.length)));
bind('btn-chambers', () => { state.phase = 'chambers'; showScreen('chambers'); });
bind('btn-howto', () => { state.phase = 'howto'; showScreen('howto'); });
bind('btn-settings', () => { state.phase = 'settings'; showScreen('settings'); });
bind('btn-chambers-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-howto-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-settings-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-pause', () => pauseGame());
bind('btn-resume', () => resumeGame());
bind('btn-restart', () => restartCurrent());
bind('btn-quit', () => quitToMenu());
bind('btn-next', () => startChamber(Math.min(state.chamberId + 1, CHAMBERS.length)));
bind('btn-complete-menu', () => quitToMenu());
bind('btn-retry', () => startChamber(state.chamberId));
bind('btn-gameover-menu', () => quitToMenu());
// Depth-system chips (M4 live): Glaze arms coat mode; Vents names
// its schedule. In chambers where a system is off, the chip names
// why — never a dead button.
bind('chip-glaze', () => toggleCoatMode());
bind('chip-vents', () => {
  const run = state.run;
  if (!run) return;
  const sched = run.chamber.ventSchedule;
  if (!sched) { toast('Heat vents are cold in this chamber — the floor grates do not blow here.', 3200); return; }
  const inSteps = sched.every - (run.steps % sched.every);
  toast(`Heat vents blow ${DIR_WORD[sched.dir]} every ${sched.every} steps — a pot standing on a grate slides one cell that way. Next blow in ${inSteps} step${inSteps === 1 ? '' : 's'}.`, 3600);
});
// Step buttons (discrete taps; pointerdown so they feel immediate).
for (const [id, d] of [['btn-up', 0], ['btn-right', 1], ['btn-down', 2], ['btn-left', 3]]) {
  $(id).addEventListener('pointerdown', (ev) => { ev.preventDefault(); ensureAudio(); tryStep(d); });
}

// Settings wiring.
function applySettings() {
  const s = save.settings;
  $('set-volume').value = Math.round(s.volume * 100);
  $('set-shake').value = Math.round(s.shake * 100);
  $('set-music').checked = s.music;
  $('set-sfx').checked = s.sfx;
  $('set-flash').checked = s.flash;
  $('set-textlarge').checked = s.textSize === 'large';
  $('set-contrast').checked = s.contrast;
  document.body.classList.toggle('text-large', s.textSize === 'large');
  document.body.classList.toggle('high-contrast', s.contrast);
  if (masterGain) masterGain.gain.value = s.muted ? 0 : s.volume;
}
$('set-volume').addEventListener('input', (e) => { save.settings.volume = e.target.value / 100; applySettings(); persist(); });
$('set-shake').addEventListener('input', (e) => { save.settings.shake = e.target.value / 100; persist(); });
$('set-music').addEventListener('change', (e) => setMusic(e.target.checked));
$('set-sfx').addEventListener('change', (e) => { save.settings.sfx = e.target.checked; persist(); });
$('set-flash').addEventListener('change', (e) => { save.settings.flash = e.target.checked; persist(); });
$('set-textlarge').addEventListener('change', (e) => { save.settings.textSize = e.target.checked ? 'large' : 'normal'; applySettings(); persist(); });
$('set-contrast').addEventListener('change', (e) => { save.settings.contrast = !!e.target.checked; applySettings(); persist(); });

// ------------------------------------------------------------------ particles
function burst(gx, gy, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 0.5 + Math.random() * 2.2;
    feel.particles.push({
      x: gx, y: gy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.6,
      t: 0, life: 0.4 + Math.random() * 0.4, color,
    });
  }
  if (feel.particles.length > 400) feel.particles.splice(0, feel.particles.length - 400);
}
function seedMotes() {
  feel.motes.length = 0;
  for (let i = 0; i < 42; i++) {
    feel.motes.push({
      x: Math.random(), y: Math.random(),
      vx: (Math.random() - 0.5) * 0.012, vy: -(0.008 + Math.random() * 0.02),
      r: 0.8 + Math.random() * 1.8, ph: Math.random() * Math.PI * 2,
    });
  }
}

// ------------------------------------------------------------------ layout + render
function computeLayout(chamber) {
  const W = canvas.width;
  const H = canvas.height;
  const portrait = H > W;
  const menuMode = state.phase === 'menu' || state.phase === 'chambers' || state.phase === 'howto' || state.phase === 'settings';
  const sidePad = portrait ? 0.4 : 1;
  const bottomReserve = menuMode ? 0 : Math.round(H * 0.10); // step buttons live below
  const cell = Math.floor(Math.min(W / (chamber.cols + sidePad), (H - bottomReserve) / (chamber.rows + 2.2)));
  const gw = cell * chamber.cols;
  const gh = cell * chamber.rows;
  const hudReserve = portrait ? Math.round(H * (menuMode ? 0.14 : 0.22)) : 0;
  const oy = portrait
    ? hudReserve + (H - hudReserve - bottomReserve - gh) / 2
    : (H - bottomReserve - gh) / 2 + cell * 0.4;
  // On menu screens the panel sits left, so shift the demo room right
  // where the keeper and pots stay visible around it.
  const ox = (W - gw) / 2 + (menuMode && !portrait ? W * 0.13 : 0);
  return { cell, ox, oy, gw, gh, portrait };
}

const DPR_CAP = 2;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  staticLayer.key = null; // force static-layer rebuild at the new size
  workshopLayer.key = null; // force workshop-backdrop rebuild (M5)
}
window.addEventListener('resize', resize);

// Deterministic per-cell hash for procedural texture variation.
function cellHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

// Static layer: floor + walls + shelves + vents, pre-rendered per
// (chamber, cell size) so the per-frame cost stays tiny.
const staticLayer = { canvas: null, key: null };
function buildStaticLayer(chamber, cell) {
  const c = document.createElement('canvas');
  c.width = cell * chamber.cols;
  c.height = cell * chamber.rows;
  const g = c.getContext('2d');
  // Ash-grey floor with variation + grout.
  for (let y = 0; y < chamber.rows; y++) {
    for (let x = 0; x < chamber.cols; x++) {
      if (chamber.walls[y][x]) continue;
      const v = cellHash(x, y);
      const base = 96 + Math.floor(v * 22);
      g.fillStyle = `rgb(${base + 14},${base + 4},${base - 12})`;
      g.fillRect(x * cell, y * cell, cell, cell);
      // Four procedural tile variants (M5) so the floor never reads
      // as one repeating stamp: smudge / hairline crack / ash pile /
      // kiln scorch, chosen per cell by hash.
      const variant = Math.floor(cellHash(x, y, 31) * 4);
      const tx = x * cell, ty = y * cell;
      if (variant === 0) {
        g.fillStyle = `rgba(60,48,38,${0.10 + v * 0.12})`;
        g.beginPath();
        g.ellipse(tx + cell * (0.3 + v * 0.4), ty + cell * (0.3 + cellHash(x, y, 7) * 0.4), cell * 0.22, cell * 0.13, v * 3, 0, Math.PI * 2);
        g.fill();
      } else if (variant === 1) {
        g.strokeStyle = 'rgba(44,34,26,0.5)';
        g.lineWidth = Math.max(1, cell * 0.02);
        g.beginPath();
        const flip = cellHash(x, y, 37) < 0.5 ? 1 : -1;
        let cxp = tx + cell * (flip > 0 ? 0.15 + v * 0.2 : 0.85 - v * 0.2), cyp = ty + cell * 0.2;
        g.moveTo(cxp, cyp);
        for (let s = 0; s < 3; s++) { cxp += flip * cell * (0.18 + cellHash(x, y, s + 3) * 0.14); cyp += cell * (0.16 + cellHash(x, y, s + 9) * 0.12); g.lineTo(cxp, cyp); }
        g.stroke();
      } else if (variant === 2) {
        g.fillStyle = `rgba(214,200,178,${0.10 + v * 0.10})`;
        g.beginPath();
        g.ellipse(tx + cell * 0.5, ty + cell * 0.55, cell * 0.26, cell * 0.15, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(230,218,196,0.16)';
        g.beginPath();
        g.ellipse(tx + cell * 0.46, ty + cell * 0.48, cell * 0.13, cell * 0.07, 0, 0, Math.PI * 2);
        g.fill();
      } else {
        const sc = g.createRadialGradient(tx + cell * 0.5, ty + cell * 0.5, cell * 0.05, tx + cell * 0.5, ty + cell * 0.5, cell * 0.42);
        sc.addColorStop(0, 'rgba(38,24,16,0.34)');
        sc.addColorStop(1, 'rgba(38,24,16,0)');
        g.fillStyle = sc;
        g.fillRect(tx, ty, cell, cell);
      }
      g.fillStyle = 'rgba(40,30,22,0.35)';
      for (let i = 0; i < 4; i++) {
        g.fillRect(x * cell + cellHash(x, y, i + 11) * cell, y * cell + cellHash(x, y, i + 23) * cell, 2, 2);
      }
      g.strokeStyle = 'rgba(46,36,28,0.55)';
      g.lineWidth = 1;
      g.strokeRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
    }
  }
  // Wall ledge shadows (M5): walls throw a soft shadow onto the
  // floor cells south and east of them, so the room reads as a
  // raised brick enclosure instead of a flat checkerboard.
  for (let y = 0; y < chamber.rows; y++) {
    for (let x = 0; x < chamber.cols; x++) {
      if (!chamber.walls[y][x]) continue;
      if (y + 1 < chamber.rows && !chamber.walls[y + 1][x]) {
        const sh = g.createLinearGradient(0, (y + 1) * cell, 0, (y + 1) * cell + cell * 0.3);
        sh.addColorStop(0, 'rgba(20,12,6,0.38)');
        sh.addColorStop(1, 'rgba(20,12,6,0)');
        g.fillStyle = sh;
        g.fillRect(x * cell, (y + 1) * cell, cell, cell * 0.3);
      }
      if (x + 1 < chamber.cols && !chamber.walls[y][x + 1]) {
        const sh = g.createLinearGradient((x + 1) * cell, 0, (x + 1) * cell + cell * 0.22, 0);
        sh.addColorStop(0, 'rgba(20,12,6,0.26)');
        sh.addColorStop(1, 'rgba(20,12,6,0)');
        g.fillStyle = sh;
        g.fillRect((x + 1) * cell, y * cell, cell * 0.22, cell);
      }
    }
  }
  // Heat vents: cold grates in M1 (dim ember deep below).
  for (const v of chamber.vents) {
    const x0 = v.x * cell, y0 = v.y * cell;
    g.fillStyle = '#241a13';
    g.fillRect(x0 + cell * 0.12, y0 + cell * 0.12, cell * 0.76, cell * 0.76);
    g.strokeStyle = '#4a3826';
    g.lineWidth = Math.max(2, cell * 0.05);
    g.strokeRect(x0 + cell * 0.12, y0 + cell * 0.12, cell * 0.76, cell * 0.76);
    g.fillStyle = 'rgba(232,163,61,0.13)';
    g.fillRect(x0 + cell * 0.2, y0 + cell * 0.2, cell * 0.6, cell * 0.6);
    g.fillStyle = '#17100b';
    for (let i = 0; i < 3; i++) {
      g.fillRect(x0 + cell * (0.24 + i * 0.2), y0 + cell * 0.16, cell * 0.09, cell * 0.68);
    }
  }
  // Kiln shelves: raised brick ledges with painted shape marks.
  for (const s of chamber.shelves) {
    const x0 = s.x * cell, y0 = s.y * cell;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x0 + cell * 0.06, y0 + cell * 0.16, cell * 0.92, cell * 0.86); // ledge shadow
    g.fillStyle = '#7c3f2a';
    g.fillRect(x0 + cell * 0.06, y0 + cell * 0.06, cell * 0.88, cell * 0.88); // front face
    g.fillStyle = '#9a5a3c';
    g.fillRect(x0 + cell * 0.06, y0 + cell * 0.06, cell * 0.88, cell * 0.66); // top face
    // Plank grain on the ledge top + iron brackets on the front (M5).
    g.strokeStyle = 'rgba(70,40,22,0.45)';
    g.lineWidth = Math.max(1, cell * 0.018);
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(x0 + cell * 0.1, y0 + cell * (0.18 + i * 0.18));
      g.bezierCurveTo(x0 + cell * 0.35, y0 + cell * (0.15 + i * 0.18), x0 + cell * 0.65, y0 + cell * (0.21 + i * 0.18), x0 + cell * 0.9, y0 + cell * (0.18 + i * 0.18));
      g.stroke();
    }
    g.fillStyle = '#33241a';
    g.fillRect(x0 + cell * 0.16, y0 + cell * 0.74, cell * 0.07, cell * 0.16);
    g.fillRect(x0 + cell * 0.77, y0 + cell * 0.74, cell * 0.07, cell * 0.16);
    g.strokeStyle = 'rgba(46,28,18,0.8)';
    g.lineWidth = Math.max(1, cell * 0.03);
    g.strokeRect(x0 + cell * 0.06, y0 + cell * 0.06, cell * 0.88, cell * 0.88);
    g.beginPath();
    g.moveTo(x0 + cell * 0.06, y0 + cell * 0.72);
    g.lineTo(x0 + cell * 0.94, y0 + cell * 0.72);
    g.stroke();
    // Painted shape mark (cream paint, worn).
    g.strokeStyle = 'rgba(243,229,207,0.85)';
    g.lineWidth = Math.max(2, cell * 0.05);
    const cx = x0 + cell * 0.5, cy = y0 + cell * 0.39, r = cell * 0.17;
    g.beginPath();
    if (s.shape === 'round') g.arc(cx, cy, r, 0, Math.PI * 2);
    else if (s.shape === 'tall') g.ellipse(cx, cy, r * 0.62, r * 1.15, 0, 0, Math.PI * 2);
    else g.rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7);
    g.stroke();
  }
  // Brick walls: courses with mortar, per-brick variation, top light.
  for (let y = 0; y < chamber.rows; y++) {
    for (let x = 0; x < chamber.cols; x++) {
      if (!chamber.walls[y][x]) continue;
      const x0 = x * cell, y0 = y * cell;
      // Clip bricks to the wall cell: courses are offset half a brick
      // and must never spill onto the floor or a neighbouring shelf.
      g.save();
      g.beginPath();
      g.rect(x0, y0, cell, cell);
      g.clip();
      g.fillStyle = '#4a2c1c';
      g.fillRect(x0, y0, cell, cell);
      const rows = 3;
      const bh = cell / rows;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * cell * 0.25;
        for (let bx = -1; bx < 2; bx++) {
          const v = cellHash(x * 3 + bx, y * 3 + r, 5);
          const red = 118 + Math.floor(v * 34);
          g.fillStyle = `rgb(${red},${Math.floor(red * 0.52)},${Math.floor(red * 0.36)})`;
          g.fillRect(x0 + bx * cell * 0.5 + offset + 1, y0 + r * bh + 1, cell * 0.5 - 2, bh - 2);
        }
      }
      g.fillStyle = 'rgba(255,214,170,0.13)';
      g.fillRect(x0, y0, cell, Math.max(2, cell * 0.07)); // top light catch
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(x0, y0 + cell - Math.max(2, cell * 0.08), cell, Math.max(2, cell * 0.08));
      g.restore();
    }
  }
  staticLayer.canvas = c;
  staticLayer.key = chamber.id + ':' + cell;
  return c;
}
function staticLayerFor(chamber, cell) {
  if (staticLayer.key !== chamber.id + ':' + cell || !staticLayer.canvas) {
    return buildStaticLayer(chamber, cell);
  }
  return staticLayer.canvas;
}

// Workshop backdrop (M5 PEAK pass): the chamber room sits inside a
// dressed pottery workshop instead of floating in a void. Static
// dressing is pre-rendered per canvas size — plank back wall, top
// beam with hanging tools, side shelves crowded with dim pot
// silhouettes, wood-plank floor, and the brick kiln-mouth arch at
// bottom center (its flame flickers per frame). Everything is
// authored for this game's terracotta/brick/ash identity.
const workshopLayer = { canvas: null, key: null };
function buildWorkshopLayer(W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const u = Math.min(W, H) / 720; // scale unit so dressing tracks size
  // Plank back wall: vertical boards with seams + per-board tone.
  const plankW = Math.max(48, 92 * u);
  for (let x = 0, i = 0; x < W; x += plankW, i++) {
    const v = cellHash(i, 3, 41);
    g.fillStyle = `rgba(${52 + Math.floor(v * 14)},${34 + Math.floor(v * 9)},${22 + Math.floor(v * 6)},0.55)`;
    g.fillRect(x, 0, plankW, H);
    g.fillStyle = 'rgba(12,7,4,0.5)';
    g.fillRect(x, 0, 2, H);
    g.fillStyle = 'rgba(255,214,170,0.05)';
    g.fillRect(x + 2, 0, 1, H);
  }
  // Wood-plank floor along the bottom.
  const floorY = H * 0.84;
  g.fillStyle = '#2a1a0f';
  g.fillRect(0, floorY, W, H - floorY);
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const y = floorY + (H - floorY) * (r / rows);
    g.fillStyle = `rgba(${66 + r * 7},${42 + r * 5},${24 + r * 3},0.5)`;
    g.fillRect(0, y, W, (H - floorY) / rows - 2);
    g.fillStyle = 'rgba(10,6,3,0.6)';
    g.fillRect(0, y + (H - floorY) / rows - 2, W, 2);
    for (let x = (r % 2) * W * 0.22; x < W; x += W * 0.44) g.fillRect(x, y, 2, (H - floorY) / rows - 2);
  }
  // Top beam with pegs.
  const beamH = Math.max(26, 46 * u);
  g.fillStyle = '#3a2413';
  g.fillRect(0, 0, W, beamH);
  g.fillStyle = 'rgba(255,214,170,0.10)';
  g.fillRect(0, beamH - 3, W, 3);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = plankW * 0.5; x < W; x += plankW) g.fillRect(x, beamH * 0.35, 4, 4);
  // Hanging tools from the beam (silhouettes on strings): tongs,
  // paddle, brush, wire cutter — the keeper's trade, readable in
  // the margins around the room.
  const toolXs = [0.06, 0.16, 0.84, 0.94];
  toolXs.forEach((fx, i) => {
    const x = W * fx;
    const len = (54 + (i % 2) * 26) * u;
    g.strokeStyle = 'rgba(20,12,6,0.8)';
    g.lineWidth = Math.max(1, 2 * u);
    g.beginPath(); g.moveTo(x, beamH); g.lineTo(x, beamH + len); g.stroke();
    g.fillStyle = '#241708';
    const ty = beamH + len;
    if (i % 4 === 0) { // tongs: two prongs
      g.fillRect(x - 7 * u, ty, 4 * u, 34 * u);
      g.fillRect(x + 3 * u, ty, 4 * u, 34 * u);
      g.fillRect(x - 7 * u, ty, 14 * u, 5 * u);
    } else if (i % 4 === 1) { // paddle
      g.beginPath(); g.ellipse(x, ty + 18 * u, 11 * u, 18 * u, 0, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 2 * u, ty - 6 * u, 4 * u, 12 * u);
    } else if (i % 4 === 2) { // brush
      g.fillRect(x - 3 * u, ty, 6 * u, 16 * u);
      g.beginPath();
      g.moveTo(x - 8 * u, ty + 16 * u); g.lineTo(x + 8 * u, ty + 16 * u); g.lineTo(x + 4 * u, ty + 34 * u); g.lineTo(x - 4 * u, ty + 34 * u);
      g.closePath(); g.fill();
    } else { // wire cutter: loop + handles
      g.beginPath(); g.arc(x, ty + 10 * u, 9 * u, 0, Math.PI * 2); g.stroke();
      g.fillRect(x - 2 * u, ty + 16 * u, 4 * u, 18 * u);
    }
    g.fillStyle = 'rgba(255,190,120,0.16)'; // warm rim light
    g.fillRect(x + 6 * u, ty, 2 * u, 30 * u);
  });
  // Side shelf units crowded with dim finished pots (left + right
  // margins; the room covers the center, these read as depth).
  const drawShelfUnit = (x0, w) => {
    const top = H * 0.2, shelfGap = H * 0.17;
    g.fillStyle = 'rgba(16,9,5,0.55)';
    g.fillRect(x0, top - 8 * u, w, shelfGap * 3 + 16 * u);
    for (let s = 0; s < 3; s++) {
      const y = top + s * shelfGap;
      g.fillStyle = '#4a2f18';
      g.fillRect(x0, y + shelfGap * 0.62, w, Math.max(3, 6 * u));
      const n = 3;
      for (let i = 0; i < n; i++) {
        const px = x0 + w * (0.2 + i * 0.3);
        const py = y + shelfGap * 0.62;
        const pr = Math.min(w * 0.11, 17 * u) * (0.8 + cellHash(s, i, 7) * 0.4);
        const shape = (s + i) % 3;
        g.fillStyle = `rgba(${150 + Math.floor(cellHash(i, s, 9) * 40)},${86},${52},0.75)`;
        g.beginPath();
        if (shape === 0) g.arc(px, py - pr, pr, 0, Math.PI * 2);
        else if (shape === 1) g.ellipse(px, py - pr * 1.15, pr * 0.7, pr * 1.15, 0, 0, Math.PI * 2);
        else g.roundRect(px - pr * 0.85, py - pr * 1.8, pr * 1.7, pr * 1.7, pr * 0.3);
        g.fill();
        g.fillStyle = 'rgba(243,229,207,0.35)';
        g.fillRect(px - pr * 0.7, py - pr * 1.35, pr * 1.4, Math.max(1, pr * 0.16));
      }
    }
  };
  const unitW = Math.min(W * 0.17, 220 * u);
  if (W > 700) { drawShelfUnit(W * 0.015, unitW); drawShelfUnit(W - W * 0.015 - unitW, unitW); }
  // Kiln-mouth arch at bottom center (brick arch + dark mouth; the
  // flame inside is animated per frame in drawKilnFlame).
  const archR = Math.min(W, H) * 0.17;
  const ax = W / 2, ay = H + archR * 0.25;
  g.fillStyle = '#241208';
  g.beginPath(); g.arc(ax, ay, archR * 1.18, Math.PI, 0); g.lineTo(ax + archR * 1.18, H); g.lineTo(ax - archR * 1.18, H); g.closePath(); g.fill();
  for (let ring = 0; ring < 2; ring++) {
    const rr = archR * (1.05 + ring * 0.13);
    const bricks = 9;
    for (let i = 0; i < bricks; i++) {
      const a0 = Math.PI + (i / bricks) * Math.PI;
      const a1 = Math.PI + ((i + 0.86) / bricks) * Math.PI;
      const v = cellHash(i, ring, 13);
      g.strokeStyle = `rgb(${118 + Math.floor(v * 30)},${Math.floor(66 + v * 16)},${Math.floor(44 + v * 10)})`;
      g.lineWidth = archR * 0.11;
      g.beginPath(); g.arc(ax, ay, rr, a0, a1); g.stroke();
    }
  }
  g.fillStyle = '#120a05';
  g.beginPath(); g.arc(ax, ay, archR * 0.92, Math.PI, 0); g.lineTo(ax + archR * 0.92, H); g.lineTo(ax - archR * 0.92, H); g.closePath(); g.fill();
  workshopLayer.canvas = c;
  workshopLayer.key = W + 'x' + H;
  return c;
}
function workshopLayerFor(W, H) {
  if (workshopLayer.key !== W + 'x' + H || !workshopLayer.canvas) return buildWorkshopLayer(W, H);
  return workshopLayer.canvas;
}
// Animated kiln flame inside the arch mouth + two swaying lanterns
// with warm light pools (M5 lighting layer).
function drawKilnFlame(now, W, H) {
  const archR = Math.min(W, H) * 0.17;
  const ax = W / 2, ay = H + archR * 0.25;
  const flick = 0.75 + 0.25 * Math.sin(now * 9) * Math.sin(now * 5.3 + 1.7);
  const glow = ctx.createRadialGradient(ax, ay - archR * 0.3, 0, ax, ay - archR * 0.3, archR * 1.5);
  glow.addColorStop(0, `rgba(255,150,50,${0.34 * flick})`);
  glow.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(ax - archR * 1.5, ay - archR * 1.8, archR * 3, archR * 1.8);
  for (let i = -1; i <= 1; i++) {
    const fx = ax + i * archR * 0.34;
    const fh = archR * (0.5 + 0.16 * Math.sin(now * 7 + i * 2.1)) * flick;
    ctx.fillStyle = i === 0 ? 'rgba(255,190,90,0.85)' : 'rgba(240,130,45,0.7)';
    ctx.beginPath();
    ctx.ellipse(fx, ay - fh * 0.5, archR * 0.13, fh * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
function drawLanterns(now, W, H) {
  const u = Math.min(W, H) / 720;
  for (const [fx, phase] of [[0.09, 0], [0.91, 2.2]]) {
    const sway = Math.sin(now * 0.7 + phase) * 0.07;
    const x = W * fx + Math.sin(sway) * 60 * u;
    const y = Math.max(30, 64 * u) + Math.cos(sway) * 8 * u;
    ctx.strokeStyle = 'rgba(16,10,5,0.85)';
    ctx.lineWidth = Math.max(1, 2 * u);
    ctx.beginPath(); ctx.moveTo(W * fx, 0); ctx.lineTo(x, y); ctx.stroke();
    const pool = ctx.createRadialGradient(x, y + 10 * u, 0, x, y + 10 * u, 150 * u);
    pool.addColorStop(0, 'rgba(255,180,90,0.20)');
    pool.addColorStop(1, 'rgba(255,160,70,0)');
    ctx.fillStyle = pool;
    ctx.fillRect(x - 150 * u, y - 140 * u, 300 * u, 300 * u);
    ctx.fillStyle = '#2a1a0d';
    ctx.fillRect(x - 9 * u, y, 18 * u, 24 * u);
    ctx.fillStyle = `rgba(255,196,100,${0.75 + 0.2 * Math.sin(now * 6 + phase)})`;
    ctx.fillRect(x - 5 * u, y + 5 * u, 10 * u, 14 * u);
    ctx.fillStyle = '#17100b';
    ctx.fillRect(x - 11 * u, y - 3 * u, 22 * u, 4 * u);
    ctx.fillRect(x - 11 * u, y + 24 * u, 22 * u, 3 * u);
  }
}

// Pot silhouettes by shape (top-down: body + rim + highlight).
function drawPot(g, pot, cx, cy, cell, shelved, wedged, now) {
  const r = cell * 0.34;
  // Ground shadow.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(cx + cell * 0.04, cy + cell * 0.10, r * 1.02, r * 0.8, 0, 0, Math.PI * 2);
  g.fill();
  if (shelved) {
    const glow = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.1);
    const pulse = 0.5 + 0.18 * Math.sin(now * 3 + pot.x * 1.7 + pot.y);
    glow.addColorStop(0, `rgba(255,170,60,${0.5 * pulse + 0.25})`);
    glow.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(cx, cy, r * 2.1, 0, Math.PI * 2);
    g.fill();
  }
  const body = wedged ? '#7d5a40' : '#c26a3d';
  const bodyDark = wedged ? '#5d4130' : '#9a4f2a';
  const rim = wedged ? '#8a6a4c' : '#d98a54';
  g.fillStyle = bodyDark;
  g.beginPath();
  if (pot.shape === 'round') g.arc(cx, cy, r, 0, Math.PI * 2);
  else if (pot.shape === 'tall') g.ellipse(cx, cy, r * 0.72, r * 1.02, 0, 0, Math.PI * 2);
  else g.roundRect(cx - r * 0.88, cy - r * 0.88, r * 1.76, r * 1.76, r * 0.3);
  g.fill();
  g.fillStyle = body;
  g.beginPath();
  if (pot.shape === 'round') g.arc(cx, cy - r * 0.08, r * 0.88, 0, Math.PI * 2);
  else if (pot.shape === 'tall') g.ellipse(cx, cy - r * 0.08, r * 0.6, r * 0.9, 0, 0, Math.PI * 2);
  else g.roundRect(cx - r * 0.76, cy - r * 0.94, r * 1.52, r * 1.52, r * 0.26);
  g.fill();
  // Authored pot detail (M5): lug handles, a worn cream painted
  // band, and a glassy top-left highlight so each pot reads as a
  // thrown clay vessel, not a flat disc. Tall pots get rib lines;
  // square pots get corner studs.
  g.strokeStyle = bodyDark;
  g.lineWidth = Math.max(2, cell * 0.045);
  if (pot.shape === 'round') {
    g.beginPath(); g.arc(cx - r * 0.95, cy, r * 0.22, Math.PI * 0.4, Math.PI * 1.6); g.stroke();
    g.beginPath(); g.arc(cx + r * 0.95, cy, r * 0.22, Math.PI * 1.4, Math.PI * 0.6); g.stroke();
  } else if (pot.shape === 'tall') {
    g.strokeStyle = 'rgba(120,62,32,0.55)';
    g.lineWidth = Math.max(1, cell * 0.025);
    for (const fx of [-0.34, 0, 0.34]) {
      g.beginPath(); g.moveTo(cx + r * fx, cy - r * 0.75); g.lineTo(cx + r * fx, cy + r * 0.6); g.stroke();
    }
  } else {
    g.fillStyle = bodyDark;
    for (const [sx, sy] of [[-0.62, -0.8], [0.62, -0.8], [-0.62, 0.42], [0.62, 0.42]]) {
      g.beginPath(); g.arc(cx + r * sx, cy + r * sy, r * 0.09, 0, Math.PI * 2); g.fill();
    }
  }
  g.strokeStyle = 'rgba(243,229,207,0.55)';
  g.lineWidth = Math.max(2, cell * 0.05);
  g.beginPath();
  if (pot.shape === 'round') g.arc(cx, cy - r * 0.08, r * 0.7, Math.PI * 1.15, Math.PI * 1.85);
  else if (pot.shape === 'tall') g.ellipse(cx, cy - r * 0.08, r * 0.47, r * 0.72, 0, Math.PI * 1.1, Math.PI * 1.9);
  else { g.moveTo(cx - r * 0.6, cy - r * 0.62); g.lineTo(cx + r * 0.6, cy - r * 0.62); }
  g.stroke();
  g.fillStyle = 'rgba(255,240,220,0.28)';
  g.beginPath();
  g.ellipse(cx - r * 0.34, cy - r * 0.42, r * 0.2, r * 0.11, -0.6, 0, Math.PI * 2);
  g.fill();
  // Rim / mouth.
  g.fillStyle = rim;
  g.beginPath();
  if (pot.shape === 'round') g.arc(cx, cy - r * 0.08, r * 0.5, 0, Math.PI * 2);
  else if (pot.shape === 'tall') g.ellipse(cx, cy - r * 0.08, r * 0.34, r * 0.46, 0, 0, Math.PI * 2);
  else g.roundRect(cx - r * 0.42, cy - r * 0.5, r * 0.84, r * 0.84, r * 0.16);
  g.fill();
  g.fillStyle = '#3a2415';
  g.beginPath();
  if (pot.shape === 'round') g.arc(cx, cy - r * 0.08, r * 0.36, 0, Math.PI * 2);
  else if (pot.shape === 'tall') g.ellipse(cx, cy - r * 0.08, r * 0.24, r * 0.34, 0, 0, Math.PI * 2);
  else g.roundRect(cx - r * 0.3, cy - r * 0.38, r * 0.6, r * 0.6, r * 0.12);
  g.fill();
  if (wedged) {
    // Hairline crack: this pot is done for.
    g.strokeStyle = 'rgba(30,18,10,0.8)';
    g.lineWidth = Math.max(1, cell * 0.025);
    g.beginPath();
    g.moveTo(cx - r * 0.5, cy - r * 0.6);
    g.lineTo(cx - r * 0.1, cy - r * 0.1);
    g.lineTo(cx + r * 0.25, cy + r * 0.35);
    g.lineTo(cx + r * 0.1, cy + r * 0.7);
    g.stroke();
  }
}

// Glaze jar (top-down): squat jar with a cream glaze band and a
// glassy highlight — reads as "pick me up" against the ash floor.
function drawJar(g, cx, cy, cell) {
  const r = cell * 0.2;
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(cx + cell * 0.03, cy + cell * 0.07, r * 1.05, r * 0.8, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#8a5a34';
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f3e5cf'; // cream glaze band
  g.beginPath();
  g.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#5d3d22'; // jar mouth
  g.beginPath();
  g.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.55)'; // glassy highlight
  g.beginPath();
  g.arc(cx - r * 0.32, cy - r * 0.32, r * 0.16, 0, Math.PI * 2);
  g.fill();
}

// Keeper (top-down): canvas apron body, head with terracotta cap,
// brim toward the facing direction, walk bob while tweening. Held
// glaze jars ride on the apron belt (M4 world-visible inventory).
function drawKeeper(g, vis, cx, cy, cell, held = 0) {
  const bob = Math.sin(vis.bobT) * cell * 0.03;
  const r = cell * 0.3;
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(cx + cell * 0.03, cy + cell * 0.1, r * 1.05, r * 0.82, 0, 0, Math.PI * 2);
  g.fill();
  // Apron body (bleached canvas) + straps, with a dark silhouette
  // outline so the keeper pops against any floor (M5 hero lift).
  g.fillStyle = '#e6d3ae';
  g.beginPath();
  g.roundRect(cx - r, cy - r * 0.72 + bob, r * 2, r * 1.6, r * 0.5);
  g.fill();
  g.strokeStyle = '#4a3826';
  g.lineWidth = Math.max(2, cell * 0.04);
  g.stroke();
  g.strokeStyle = '#8a6a44';
  g.lineWidth = Math.max(1, cell * 0.03);
  g.beginPath();
  g.moveTo(cx - r * 0.55, cy - r * 0.72 + bob);
  g.lineTo(cx - r * 0.55, cy + r * 0.88 + bob);
  g.moveTo(cx + r * 0.55, cy - r * 0.72 + bob);
  g.lineTo(cx + r * 0.55, cy + r * 0.88 + bob);
  g.stroke();
  // Arms at the sides (sleeves + hands), reaching toward the
  // facing side when pushing reads in the silhouette.
  const fdx = DIRS[vis.facing].x, fdy = DIRS[vis.facing].y;
  for (const side of [-1, 1]) {
    const ax = cx + side * r * 1.02 + fdx * r * 0.18;
    const ay = cy + r * 0.18 + bob + fdy * r * 0.18;
    g.fillStyle = '#c9b294';
    g.beginPath(); g.ellipse(ax, ay, r * 0.2, r * 0.34, side * 0.35, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d9a877';
    g.beginPath(); g.arc(ax + fdx * r * 0.1, ay + r * 0.3 + fdy * r * 0.1, r * 0.13, 0, Math.PI * 2); g.fill();
  }
  // Apron pocket with stitching + belt line.
  g.strokeStyle = '#a98f6d';
  g.lineWidth = Math.max(1, cell * 0.022);
  g.strokeRect(cx - r * 0.3, cy + r * 0.18 + bob, r * 0.6, r * 0.42);
  g.fillStyle = '#7a5230';
  g.fillRect(cx - r, cy + r * 0.62 + bob, r * 2, r * 0.14);
  g.fillStyle = '#e8a33d';
  g.fillRect(cx - r * 0.1, cy + r * 0.62 + bob, r * 0.2, r * 0.14);
  // Head + cap.
  const hx = cx, hy = cy - r * 0.28 + bob;
  g.fillStyle = '#d9a877';
  g.beginPath();
  g.arc(hx, hy, r * 0.52, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#a34d2c';
  g.beginPath();
  g.arc(hx, hy, r * 0.52, Math.PI * 0.95, Math.PI * 2.05);
  g.fill();
  // Brim toward facing.
  const fx = DIRS[vis.facing].x, fy = DIRS[vis.facing].y;
  g.fillStyle = '#8a3f22';
  g.beginPath();
  g.ellipse(hx + fx * r * 0.55, hy + fy * r * 0.55, r * (fx !== 0 ? 0.42 : 0.52), r * (fy !== 0 ? 0.42 : 0.3), 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#c26a3d';
  g.beginPath();
  g.arc(hx, hy, r * 0.2, 0, Math.PI * 2);
  g.fill();
  // Glaze jars on the belt (one per jar in hand, max GLAZE_CAPACITY).
  for (let i = 0; i < held; i++) {
    const jx = cx - r * 0.55 + i * r * 0.55;
    const jy = cy + r * 0.72 + bob;
    g.fillStyle = '#8a5a34';
    g.beginPath();
    g.arc(jx, jy, r * 0.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f3e5cf';
    g.beginPath();
    g.arc(jx, jy, r * 0.12, 0, Math.PI * 2);
    g.fill();
  }
}

function draw(run, vis, dt) {
  const W = canvas.width;
  const H = canvas.height;
  const now = performance.now() / 1000;
  // Dusk backdrop: deep brown-violet sky, warm kiln glow low.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#241612');
  sky.addColorStop(0.55, '#33200f');
  sky.addColorStop(1, '#1c120c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  const kilnGlow = ctx.createRadialGradient(W / 2, H * 0.92, 0, W / 2, H * 0.92, Math.max(W, H) * 0.75);
  const pulse = 0.5 + 0.16 * Math.sin(now * 1.6);
  kilnGlow.addColorStop(0, `rgba(232,140,50,${0.30 * pulse + 0.12})`);
  kilnGlow.addColorStop(0.5, 'rgba(160,80,35,0.10)');
  kilnGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = kilnGlow;
  ctx.fillRect(0, 0, W, H);
  // Dressed workshop backdrop (M5) + animated flame/lanterns.
  ctx.drawImage(workshopLayerFor(W, H), 0, 0);
  drawKilnFlame(now, W, H);
  drawLanterns(now, W, H);
  if (!run) { drawMotes(now); drawVignette(W, H); return; }
  const chamber = run.chamber;
  const { cell, ox, oy } = computeLayout(chamber);
  const px = (gx) => ox + gx * cell;
  const py = (gy) => oy + gy * cell;

  const shakeAmp = feel.trauma * feel.trauma * 12 * save.settings.shake;
  const sx = (Math.random() - 0.5) * 2 * shakeAmp;
  const sy = (Math.random() - 0.5) * 2 * shakeAmp;
  ctx.save();
  ctx.translate(W / 2 + sx, H / 2 + sy);
  const zoom = 1 + (feel.zoomT > 0 ? feel.zoomT * 0.06 : 0);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);

  // Room shadow + static layer.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(px(0) - 6, py(0) - 2, cell * chamber.cols + 12, cell * chamber.rows + 14);
  ctx.drawImage(staticLayerFor(chamber, cell), px(0), py(0));
  ctx.strokeStyle = '#2e1c0d';
  ctx.lineWidth = 3;
  ctx.strokeRect(px(0), py(0), cell * chamber.cols, cell * chamber.rows);

  // Shelf glow states (M3): an empty shelf shimmers faintly at its
  // painted mark; a shelf holding a shelved pot breathes ember light
  // onto the ledge. State is readable in one still frame.
  for (const s of chamber.shelves) {
    const cx = px(s.x + 0.5), cy = py(s.y + 0.5);
    const occupant = run.pots.find((p) => p.x === s.x && p.y === s.y);
    const shelvedHere = occupant && potShelved(chamber, run, occupant);
    if (shelvedHere) {
      const pulse = 0.5 + 0.18 * Math.sin(now * 3 + s.x * 1.7 + s.y);
      const glow = ctx.createRadialGradient(cx, cy, cell * 0.1, cx, cy, cell * 0.95);
      glow.addColorStop(0, `rgba(255,170,60,${0.34 * pulse + 0.16})`);
      glow.addColorStop(1, 'rgba(255,140,40,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.95, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const shimmer = 0.05 + 0.03 * Math.sin(now * 2 + s.x + s.y * 1.3);
      ctx.fillStyle = `rgba(255,214,170,${shimmer})`;
      ctx.beginPath();
      ctx.arc(cx, cy - cell * 0.11, cell * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Coated-shelf sheen (M4, contrast lifted in M5 per playtest
  // carry-over): a glossy cream glaze wash with a bright diagonal
  // gloss streak, a lit rim and drip streaks — a coated shelf
  // reads instantly in a still frame, even under a pot.
  chamber.shelves.forEach((s, si) => {
    if (!run.coatedShelves.has(si)) return;
    const x0 = px(s.x), y0 = py(s.y);
    ctx.fillStyle = 'rgba(246,232,200,0.42)';
    ctx.fillRect(x0 + cell * 0.06, y0 + cell * 0.06, cell * 0.88, cell * 0.66);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.moveTo(x0 + cell * 0.14, y0 + cell * 0.66);
    ctx.lineTo(x0 + cell * 0.42, y0 + cell * 0.08);
    ctx.lineTo(x0 + cell * 0.58, y0 + cell * 0.08);
    ctx.lineTo(x0 + cell * 0.3, y0 + cell * 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,246,224,0.85)';
    ctx.lineWidth = Math.max(2, cell * 0.035);
    ctx.strokeRect(x0 + cell * 0.06, y0 + cell * 0.06, cell * 0.88, cell * 0.66);
    ctx.fillStyle = 'rgba(246,232,200,0.55)';
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(x0 + cell * (0.2 + i * 0.26), y0 + cell * 0.66, cell * 0.06, cell * 0.24);
    }
  });

  // Live vent overlay (M4): pulsing ember heat in the grate plus a
  // chevron naming the blow direction — hazard state, never a hint.
  if (chamber.ventSchedule) {
    const vd = DIRS[chamber.ventSchedule.dir];
    for (const v of chamber.vents) {
      const cx = px(v.x + 0.5), cy = py(v.y + 0.5);
      const pulse = 0.5 + 0.3 * Math.sin(now * 4 + v.x + v.y);
      const glow = ctx.createRadialGradient(cx, cy, cell * 0.05, cx, cy, cell * 0.55);
      glow.addColorStop(0, `rgba(255,150,50,${0.35 * pulse + 0.15})`);
      glow.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,214,170,0.85)';
      ctx.beginPath();
      const tipX = cx + vd.x * cell * 0.22, tipY = cy + vd.y * cell * 0.22;
      const perpX = vd.y, perpY = vd.x;
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(cx - vd.x * cell * 0.1 + perpX * cell * 0.13, cy - vd.y * cell * 0.1 + perpY * cell * 0.13);
      ctx.lineTo(cx - vd.x * cell * 0.1 - perpX * cell * 0.13, cy - vd.y * cell * 0.1 - perpY * cell * 0.13);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Glaze jars on the floor (untaken).
  for (const jar of run.jars) {
    if (!jar.taken) drawJar(ctx, px(jar.x + 0.5), py(jar.y + 0.5), cell);
  }

  // Pots. A pot on a wrong-marked shelf gets a cream ring at its
  // base (state cue: "this won't set here") in place of ember glow.
  const wrongSet = new Set(wrongShelfPots(run).map((w) => w.pot));
  run.pots.forEach((p, i) => {
    const v = vis.pots[i] || p;
    const shelved = potShelved(chamber, run, p);
    const wedged = run.wedged.includes(i);
    if (wrongSet.has(i)) {
      ctx.strokeStyle = 'rgba(243,229,207,0.8)';
      ctx.lineWidth = Math.max(2, cell * 0.045);
      ctx.setLineDash([cell * 0.09, cell * 0.06]);
      ctx.beginPath();
      ctx.arc(px(v.x + 0.5), py(v.y + 0.5), cell * 0.42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    drawPot(ctx, p, px(v.x + 0.5), py(v.y + 0.5), cell, shelved, wedged, now);
  });
  // Keeper (belt jars = glaze in hand).
  drawKeeper(ctx, vis, px(vis.keeper.x + 0.5), py(vis.keeper.y + 0.5), cell, run.glazeHeld);

  // Shockwave rings (grid space).
  for (const s of feel.shockwaves) {
    const k = s.t / s.life;
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.8;
    ctx.strokeStyle = '#ffb84d';
    ctx.lineWidth = Math.max(1, cell * 0.07 * (1 - k));
    ctx.beginPath();
    ctx.arc(px(s.x), py(s.y), k * cell * 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Particles (grid space).
  for (const p of feel.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(px(p.x) - 2, py(p.y) - 2, 4, 4);
  }
  ctx.globalAlpha = 1;

  // Score pops.
  ctx.font = `bold ${Math.max(14, cell * 0.38)}px Georgia, serif`;
  ctx.textAlign = 'center';
  for (const pop of feel.pops) {
    ctx.globalAlpha = Math.max(0, 1 - pop.t / 0.9);
    ctx.fillStyle = '#ffb84d';
    ctx.fillText(pop.text, px(pop.x), py(pop.y) - pop.t * 30);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawMotes(now);
  drawVignette(W, H);

  if (feel.flashT > 0 && save.settings.flash) {
    ctx.fillStyle = `rgba(${feel.flashColor},${(feel.flashT / Math.max(0.01, feel.flashMax)) * 0.32})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawMotes(now) {
  const W = canvas.width;
  const H = canvas.height;
  for (const m of feel.motes) {
    const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(now * 1.3 + m.ph));
    ctx.globalAlpha = 0.28 * tw;
    ctx.fillStyle = '#ffb84d';
    ctx.beginPath();
    ctx.arc(m.x * W, m.y * H, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawVignette(W, H) {
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(8,4,2,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}

// ------------------------------------------------------------------ main loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;

  fpsFrames++; fpsTime += rawDt;
  if (fpsTime >= 1) {
    fpsShown = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    const pr = $('perf-readout');
    if (pr) pr.textContent = `${fpsShown} fps`;
  }

  feel.trauma = Math.max(0, feel.trauma - rawDt * 1.6);
  feel.flashT = Math.max(0, feel.flashT - rawDt);
  feel.zoomT = Math.max(0, feel.zoomT - rawDt);
  feel.slowMoT = Math.max(0, feel.slowMoT - rawDt);
  feel.hitStopT = Math.max(0, feel.hitStopT - rawDt);
  feel.timeScale = feel.hitStopT > 0 ? 0.05 : (feel.slowMoT > 0 ? 0.35 : 1);
  for (let i = feel.particles.length - 1; i >= 0; i--) {
    const p = feel.particles[i];
    p.t += rawDt; p.x += p.vx * rawDt; p.y += p.vy * rawDt; p.vy += 1.2 * rawDt;
    if (p.t >= p.life) feel.particles.splice(i, 1);
  }
  for (let i = feel.pops.length - 1; i >= 0; i--) {
    feel.pops[i].t += rawDt;
    if (feel.pops[i].t >= 0.9) feel.pops.splice(i, 1);
  }
  for (let i = feel.shockwaves.length - 1; i >= 0; i--) {
    feel.shockwaves[i].t += rawDt;
    if (feel.shockwaves[i].t >= feel.shockwaves[i].life) feel.shockwaves.splice(i, 1);
  }
  for (const m of feel.motes) {
    m.x += m.vx * rawDt; m.y += m.vy * rawDt;
    if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
    if (m.x < -0.02) m.x = 1.02; else if (m.x > 1.02) m.x = -0.02;
  }

  const dt = rawDt * feel.timeScale;

  if (state.phase === 'playing' && state.run) {
    state.run.time += dt;
    const timeText = `Time ${formatTime(state.run.time)}`;
    const timeEl = $('hud-time');
    if (timeEl.textContent !== timeText) timeEl.textContent = timeText;
    if (state.autopilot) {
      state.autopilotTimer -= rawDt;
      if (state.autopilotTimer <= 0) {
        if (state.autopilotPath.length === 0 && state.run.phase === 'playing') {
          const sol = solveFrom(state.run);
          state.autopilotPath = sol ? [...sol.path] : [];
        }
        const next = state.autopilotPath.shift();
        if (next !== undefined) {
          if (typeof next === 'object') tryCoat(next.coat); else tryStep(next);
          state.autopilotTimer = 0.22;
        }
      }
    }
    syncVis(state.vis, state.run, rawDt);
    // Ambient embers (M5): shelved pots breathe a slow ember mote
    // every beat — progress visible in the world, not just the HUD.
    feel.emberT += rawDt;
    if (feel.emberT > 0.4) {
      feel.emberT = 0;
      const shelvedPots = state.run.pots.filter((p) => potShelved(state.run.chamber, state.run, p));
      if (shelvedPots.length > 0) {
        const p = shelvedPots[Math.floor(Math.random() * shelvedPots.length)];
        burst(p.x + 0.5, p.y + 0.4, '#ffb84d', 2);
      }
    }
    draw(state.run, state.vis, dt);
  } else if (state.phase === 'menu' || state.phase === 'chambers' || state.phase === 'howto' || state.phase === 'settings') {
    // Live attract demo: a demo keeper pushes pots along the solver
    // route behind the panels, cycling through the chambers. The
    // solution path is solved ONCE per chamber and replayed step by
    // step (cached) — re-solving every step would saturate the main
    // thread on the largest chamber.
    if (!state.demoRun) {
      state.demoRun = startRun(state.demoChamber);
      state.demoVis = makeVis(state.demoRun);
      const sol = cachedSolution(state.demoRun.chamber);
      state.demoPath = sol ? [...sol.path] : [];
      state.demoTimer = 0.8;
    }
    state.demoTimer -= rawDt;
    if (state.demoTimer <= 0) {
      if (state.demoRun.phase === 'won' || state.demoRun.phase === 'lost' || state.demoPath.length === 0) {
        // Demo cycles the first three chambers only: their solver
        // paths compute in milliseconds, while late chambers take
        // seconds of BFS — a menu must never freeze for the demo.
        state.demoChamber = state.demoChamber >= 3 ? 1 : state.demoChamber + 1;
        state.demoRun = startRun(state.demoChamber);
        state.demoVis = makeVis(state.demoRun);
        const sol = cachedSolution(state.demoRun.chamber);
        state.demoPath = sol ? [...sol.path] : [];
        state.demoTimer = 1.1;
      } else {
        const next = state.demoPath.shift();
        const before = potsShelved(state.demoRun);
        if (typeof next === 'object') { coatShelf(state.demoRun, next.coat); state.demoTimer = 0.42; syncVis(state.demoVis, state.demoRun, rawDt); draw(state.demoRun, state.demoVis, dt); return; }
        state.demoVis.facing = next;
        step(state.demoRun, next);
        const ev = state.demoRun.lastEvent;
        if (ev && ev.kind === 'push') {
          const pot = state.demoRun.pots[ev.pot];
          burst(pot.x + 0.5, pot.y + 0.9, '#c9b294', 5);
        }
        if (potsShelved(state.demoRun) > before) {
          for (const p of state.demoRun.pots) {
            if (potShelved(state.demoRun.chamber, state.demoRun, p)) burst(p.x + 0.5, p.y + 0.5, '#ffb84d', 10);
          }
        }
        state.demoTimer = 0.42;
      }
    }
    syncVis(state.demoVis, state.demoRun, rawDt);
    draw(state.demoRun, state.demoVis, dt);
  } else if (state.run && state.vis) {
    syncVis(state.vis, state.run, rawDt);
    draw(state.run, state.vis, dt);
  }
}

// ------------------------------------------------------------------ hooks (tests + playtests)
function info() {
  const run = state.run || state.demoRun;
  if (!run) return { time: 0, shelved: 0, total: 0, steps: 0, stepsLeft: 0, score: 0, phase: 'menu', keeper: { x: 0, y: 0 }, pots: [], wedged: [] };
  const layout = computeLayout(run.chamber);
  return {
    time: run.time,
    shelved: potsShelved(run),
    total: run.chamber.potStarts.length,
    steps: run.steps,
    stepsLeft: run.chamber.budget - run.steps,
    score: run.score,
    phase: run.phase,
    keeper: { ...run.keeper },
    pots: run.pots.map((p) => ({ ...p })),
    wedged: [...run.wedged],
    glazeHeld: run.glazeHeld,
    glazeEnabled: run.chamber.glazeEnabled,
    coatedShelves: [...run.coatedShelves],
    jars: run.jars.map((j) => ({ ...j })),
    wrongShelf: wrongShelfPots(run).map((w) => w.pot),
    ventSchedule: run.chamber.ventSchedule,
    coatMode: state.coatMode,
    layout: { cell: layout.cell, ox: layout.ox, oy: layout.oy, gw: layout.gw, gh: layout.gh, portrait: layout.portrait, W: canvas.width, H: canvas.height },
  };
}

function cellScreen(x, y) {
  const run = state.run || state.demoRun;
  if (!run) return null;
  const layout = computeLayout(run.chamber);
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width / canvas.width;
  const scaleY = rect.height / canvas.height;
  return {
    x: rect.left + (layout.ox + (x + 0.5) * layout.cell) * scaleX,
    y: rect.top + (layout.oy + (y + 0.5) * layout.cell) * scaleY,
  };
}

window.__kiln = {
  version: VERSION,
  state,
  save,
  chambers: () => CHAMBERS.map((c) => ({ id: c.id, name: c.name, parSteps: c.parSteps, budget: c.budget, pots: c.potStarts.length })),
  solution: (n) => {
    const c = chamberById(n);
    if (!c) return null;
    const sol = cachedSolution(c);
    return sol ? { steps: sol.steps, path: sol.path.map((a) => (typeof a === 'object' ? 'COAT' + a.coat : DIRS[a].name)) } : null;
  },
  info,
  feel: () => ({
    trauma: feel.trauma, timeScale: feel.timeScale, flashT: feel.flashT, flashMax: feel.flashMax,
    zoomT: feel.zoomT, slowMoT: feel.slowMoT, particlesAlive: feel.particles.length,
    pops: feel.pops.length, shockwaves: feel.shockwaves.length,
    motes: feel.motes.length,
    shakeSetting: save.settings.shake,
    shakeAmp: feel.trauma * feel.trauma * 12 * save.settings.shake,
    flashEnabled: save.settings.flash,
    fxCounts: { ...feel.fxCounts },
    workshop: !!workshopLayer.canvas,
    shelfGlows: (state.run || state.demoRun) ? potsShelved(state.run || state.demoRun) : 0,
  }),
  audio: () => ({ ...audioState, musicOn: save.settings.music, lift: musicLift(), voices: musicVoices() }),
  fps: () => ({ fps: fpsShown }),
  startChamber,
  step: (dir) => tryStep(dir),
  coat: (shelfIdx) => tryCoat(shelfIdx),
  coatMode: () => toggleCoatMode(),
  restart: restartCurrent,
  autopilot: (on) => { state.autopilot = !!on; state.autopilotPath = []; state.autopilotTimer = 0; },
  pause: pauseGame,
  resume: resumeGame,
  quitToMenu,
  cellScreen,
  setShake: (v) => { save.settings.shake = v; persist(); },
  setFlash: (v) => { save.settings.flash = !!v; persist(); },
  setMusic,
  setTextSize: (v) => { save.settings.textSize = v; applySettings(); persist(); },
  setContrast: (v) => { save.settings.contrast = !!v; applySettings(); persist(); },
  debugFlash: () => { feel.flashT = 0.3; feel.flashMax = 0.3; },
  debugToast: (msg, ms) => toast(msg, ms),
};

// ------------------------------------------------------------------ boot
resize();
applySettings();
seedMotes();
// Create the attract demo before the first frame so the menu's first
// paint already shows the live workshop.
state.demoRun = startRun(state.demoChamber);
state.demoVis = makeVis(state.demoRun);
{ const sol = cachedSolution(state.demoRun.chamber); state.demoPath = sol ? [...sol.path] : []; }
state.demoTimer = 0.8;
{ const pr = $('perf-readout'); if (pr) pr.textContent = '— fps'; }
const params = new URLSearchParams(location.search);
if (params.get('unlock') === '1') state.sessionUnlock = true;
const deepChamber = parseInt(params.get('chamber') || '', 10);
if (deepChamber >= 1 && deepChamber <= CHAMBERS.length) {
  state.sessionUnlock = true;
  startChamber(deepChamber);
} else {
  state.phase = 'menu';
  showScreen('menu');
}
requestAnimationFrame(frame);
