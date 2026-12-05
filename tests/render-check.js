// Kilnkeeper v1.0.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser,
// and asserts the M1 build by hook and by eye:
//   - the menu renders over a LIVE demo (a demo keeper pushes pots
//     along the solver route behind the panels), with no version/engine
//     text anywhere the player can see, one clear primary Play action,
//     and 12 chamber cards
//   - Play starts chamber 1 with the HUD; real keyboard steps, real
//     step-button taps and a real adjacent-cell click all move/push
//   - named denied cues: stepping into a wall names the reason (Tide
//     lesson), never silence; a pot pushed into a bare corner is
//     named wedged; locked glaze/vent slots name their lock
//   - the autopilot (solver, real steps) clears chamber 1 at exactly
//     par in the real browser; the complete screen shows score +
//     parts + rank S; the best score is saved; chamber 2 unlocks
//   - restart (R) resets the chamber; pause focuses Resume; Enter resumes
//   - budget fail: pacing out the steps ends the run with a summary
//   - ?chamber=2 jumps straight in; ?unlock=1 unlocks all cards
//   - accessibility toggles (shake/flash/music/text/contrast) apply
//     and persist; portrait layout fits with the HUD visible
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Firefox by default — headless
// Chromium throttles rAF in this VM; PW_BROWSER=chromium for the shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'kilnkeeper-render-check');

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../neon-surge/node_modules/playwright-core',
    '../../neon-hexfall/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in kilnkeeper, neon-surge and neon-hexfall node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
// Headless-shell screenshots over the animated canvas are slow under
// software rendering; fall back to a canvas capture on timeout so the
// eye-check record still exists (neon-trace pattern).
async function shot(page, name) {
  try {
    await page.screenshot({ timeout: 45000, path: path.join(SHOTS_DIR, name) });
    return;
  } catch (err) {
    console.log(`  (screenshot ${name} timed out — falling back to canvas capture)`);
  }
  const dataUrl = await page.evaluate(() => document.getElementById('game').toDataURL('image/png'));
  fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'firefox';
const errors = [];
let browser;
try {
  // Firefox by default: headless Chromium throttles rAF in this VM,
  // which starves the demo/autopilot timers (skill guidance).
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
    timezoneId: 'Asia/Bangkok',
  });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    // Firefox infra flake: during page.goto navigations, a music-timer
    // tick on the dying document logs this exact InvalidStateError.
    // It is a browser navigation artifact, not a game error (observed
    // 2026-12-05: 20 copies on one run, zero on the previous clean
    // 57/57 run). Filter only this exact string; every other console
    // error still fails the gate.
    if (msg.text().includes('InvalidStateError: Navigated away from page')) return;
    errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kiln, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const menuText = await page.evaluate(() => document.body.innerText);
  check('menu shows the game title', /KILN\s*KEEPER/i.test(menuText));
  check('menu has one clear primary Play action', await page.evaluate(() => {
    const primaries = [...document.querySelectorAll('#menu button.primary')];
    return primaries.length === 1 && primaries[0].id === 'btn-play';
  }));
  check('menu shows the game version (M2 fix: live version verifiable by eye)', /Kilnkeeper v1\.0\.0/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|canvas 2d|webgl/i.test(menuText));
  check('menu lists 12 chambers (M2)', await page.evaluate(() => window.__kiln.chambers().length === 12));
  check('hook reports version 1.0.0', await page.evaluate(() => window.__kiln.version === '1.0.0'));
  check('M5: dressed workshop backdrop is built behind the menu', await page.evaluate(() =>
    window.__kiln.feel().workshop === true));
  check('hook certifies pars 9/19/27/28/31/32/36/37/44/47/58/71 (M5 re-certified: wedged-on-vent fix exposed C6 true par 32, C5 retuned to 31)', await page.evaluate(() => {
    const cs = window.__kiln.chambers();
    const want = [9, 19, 27, 28, 31, 32, 36, 37, 44, 47, 58, 71];
    return cs.length === 12 && cs.every((c, i) => c.parSteps === want[i]);
  }));
  const demo1 = await page.evaluate(() => ({ info: window.__kiln.info(), demoChamber: window.__kiln.state.demoChamber }));
  check('live demo runs behind the menu (keeper + pots present)', demo1.info.total >= 1 && demo1.info.keeper.x >= 0, JSON.stringify(demo1));
  check('ember motes drift behind the menu', await page.evaluate(() => window.__kiln.feel().motes > 0));
  await page.waitForTimeout(4500);
  const demo2 = await page.evaluate(() => ({ info: window.__kiln.info(), demoChamber: window.__kiln.state.demoChamber }));
  check('live demo plays behind the menu (steps advance / chamber cycles)',
    demo2.info.steps !== demo1.info.steps || demo2.demoChamber !== demo1.demoChamber || demo2.info.keeper.x !== demo1.info.keeper.x,
    JSON.stringify({ demo1, demo2 }));
  await shot(page, 'menu-1280x720.png');

  await page.click('#btn-chambers');
  await page.waitForFunction(() => !document.getElementById('chambers').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(1200);
  check('chamber select shows 12 chamber cards', await page.evaluate(() => document.querySelectorAll('#chamber-grid .level-card').length === 12));
  check('chamber 1 unlocked, chambers 2-12 locked on a fresh save', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#chamber-grid .level-card')];
    return cards.length === 12 && !cards[0].disabled && cards.slice(1).every((c) => c.disabled);
  }));
  await shot(page, 'chambers-1280x720.png');
  await page.click('#btn-chambers-back');
  await page.waitForFunction(() => window.__kiln.state.phase === 'menu', null, { timeout: 5000 });

  await page.click('#btn-play');
  await page.waitForFunction(() => window.__kiln.state.phase === 'playing', null, { timeout: 5000 });
  check('Play starts chamber 1', await page.evaluate(() => window.__kiln.state.chamberId === 1));
  check('HUD is visible while playing', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
  check('step buttons are visible while playing', await page.evaluate(() => !document.getElementById('dpad').classList.contains('hidden')));
  check('HUD clock shows run time (Time M:SS)', await page.evaluate(() =>
    /^Time \d+:\d{2}$/.test(document.getElementById('hud-time').textContent)));
  check('HUD shows current state only (no best/max in HUD)', await page.evaluate(() => {
    const hud = document.getElementById('hud').textContent;
    return !/best|max/i.test(hud) && /Pots \d+\/\d+/.test(hud) && /Steps left \d+/.test(hud) && /Score \d+/.test(hud);
  }), await page.evaluate(() => document.getElementById('hud').textContent.slice(0, 200)));
  check('dynamic hint names pots to shelve (current state, no oracle)', await page.evaluate(() =>
    /pot to shelve|pots to shelve/.test(document.getElementById('hud-hint').textContent)),
    await page.evaluate(() => document.getElementById('hud-hint').textContent));
  check('M5: HUD shows one shape pip per pot (round pip, unshelved)', await page.evaluate(() => {
    const pips = document.querySelectorAll('#hud-pots-pips .pot-pip');
    return pips.length === 1 && pips[0].classList.contains('pip-round') && !pips[0].classList.contains('shelved');
  }));
  const audio = await page.evaluate(() => window.__kiln.audio());
  check('music loop runs after Play (audio live, scheduler on)', audio.hasAudio && audio.musicOn && audio.musicPlaying, JSON.stringify(audio));
  check('chamber 1 starts unwon with the pot unshelved', await page.evaluate(() => {
    const i = window.__kiln.info();
    return i.phase === 'playing' && i.shelved === 0 && i.total === 1 && i.steps === 0;
  }));

  // Real keyboard step: ArrowRight pushes the pot east (keeper starts west of it).
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.__kiln.info().steps === 1, null, { timeout: 5000 });
  const afterKey = await page.evaluate(() => ({ info: window.__kiln.info(), feel: window.__kiln.feel() }));
  check('real key step pushes the pot (step counted, pot moved east)',
    afterKey.info.pots[0].x === 4 && afterKey.info.keeper.x === 3, JSON.stringify(afterKey.info));
  check('push bundle fires (push counter + dust particles)',
    afterKey.feel.fxCounts.push >= 1 && afterKey.feel.particlesAlive >= 3, JSON.stringify(afterKey.feel));
  check('HUD steps counter follows the step', await page.evaluate(() =>
    /Steps left 17/.test(document.getElementById('hud-steps').textContent)));

  // Real step-button tap: the wooden east button pushes again.
  await page.click('#btn-right');
  await page.waitForFunction(() => window.__kiln.info().steps === 2, null, { timeout: 5000 });
  check('real step-button tap pushes the pot again', await page.evaluate(() => window.__kiln.info().pots[0].x === 5));

  // Real adjacent-cell click: click the cell east of the keeper (the pot).
  const clickPoint = await page.evaluate(() => {
    const i = window.__kiln.info();
    return window.__kiln.cellScreen(i.keeper.x + 1, i.keeper.y);
  });
  await page.mouse.click(clickPoint.x, clickPoint.y);
  await page.waitForFunction(() => window.__kiln.info().steps === 3, null, { timeout: 5000 });
  check('real adjacent-cell click steps/pushes', await page.evaluate(() => window.__kiln.info().pots[0].x === 6));

  // Denied step names its reason (wall ahead), free of charge.
  await page.evaluate(() => window.__kiln.startChamber(1));
  await page.waitForFunction(() => window.__kiln.info().steps === 0, null, { timeout: 5000 });
  await page.keyboard.press('ArrowUp'); // keeper (2,2)->(2,1)
  await page.waitForFunction(() => window.__kiln.info().steps === 1, null, { timeout: 5000 });
  // Same-evaluate read: trauma decays in ~0.1s, so capture the denied
  // bundle in the frame it fires.
  const denied = await page.evaluate(() => {
    window.__kiln.step('N'); // into the north wall: denied
    const toast = document.getElementById('hud-toast');
    return { steps: window.__kiln.info().steps, toast: toast.textContent, hidden: toast.classList.contains('hidden'), deniedFx: window.__kiln.feel().fxCounts.denied, trauma: window.__kiln.feel().trauma };
  });
  check('stepping into a wall is denied with a named reason (never silence)',
    denied.steps === 1 && denied.deniedFx >= 1 && !denied.hidden && /wall/i.test(denied.toast), JSON.stringify(denied));
  check('denied bundle includes shake (full tier)', denied.trauma > 0.02, JSON.stringify(denied));

  // M3: plain-step bundle (dust at the boots) + pot-blocked denial.
  const m3 = await page.evaluate(() => {
    window.__kiln.startChamber(1);
    window.__kiln.step('N'); // plain step north (no pot): step bundle
    const stepFx = { ...window.__kiln.feel().fxCounts };
    const stepParticles = window.__kiln.feel().particlesAlive;
    window.__kiln.startChamber(1);
    for (const d of ['E', 'E', 'E', 'E']) window.__kiln.step(d); // pot to (7,2)
    window.__kiln.step('E'); // pot against the east wall: potblocked
    const toast = document.getElementById('hud-toast');
    return {
      stepFx, stepParticles,
      steps: window.__kiln.info().steps,
      toast: toast.textContent, toastHidden: toast.classList.contains('hidden'),
      deniedFx: window.__kiln.feel().fxCounts.denied,
    };
  });
  check('M3: plain step fires its bundle (counter + boot dust)',
    m3.stepFx.step >= 1 && m3.stepParticles >= 1, JSON.stringify(m3));
  check('M3: pot-blocked denial names its reason, free of charge',
    m3.steps === 4 && m3.deniedFx >= 1 && !m3.toastHidden && /blocked/i.test(m3.toast), JSON.stringify(m3));

  // Locked depth-system slots name their lock.
  await page.click('#chip-glaze');
  await page.waitForTimeout(200);
  check('locked glaze slot names its lock', await page.evaluate(() =>
    /locked/i.test(document.getElementById('hud-toast').textContent) && !document.getElementById('hud-toast').classList.contains('hidden')),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));
  await page.click('#chip-vents');
  await page.waitForTimeout(200);
  check('cold vents slot names why (no schedule in this chamber)', await page.evaluate(() =>
    /cold/i.test(document.getElementById('hud-toast').textContent)),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));

  // Wedged naming: shove the pot into the NE bare corner (7,1).
  await page.evaluate(() => {
    window.__kiln.startChamber(1);
    for (const d of ['E', 'E', 'E', 'E', 'S', 'E', 'N']) window.__kiln.step(d);
  });
  await page.waitForTimeout(300);
  const wedged = await page.evaluate(() => ({
    info: window.__kiln.info(),
    toast: document.getElementById('hud-toast').textContent,
    wedgedFx: window.__kiln.feel().fxCounts.wedged,
    hint: document.getElementById('hud-hint').textContent,
  }));
  check('pot pushed into a bare corner is named wedged (state + toast + hint)',
    wedged.info.wedged.includes(0) && /wedged/i.test(wedged.toast) && wedged.wedgedFx >= 1 && /wedged/i.test(wedged.hint),
    JSON.stringify(wedged));

  // Restart resets the chamber (R key).
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__kiln.info().steps === 0 && window.__kiln.info().wedged.length === 0, null, { timeout: 5000 });
  check('R restarts the chamber (steps 0, pot home, no wedged)', await page.evaluate(() => {
    const i = window.__kiln.info();
    return i.pots[0].x === 3 && i.pots[0].y === 2 && i.keeper.x === 2 && i.keeper.y === 2;
  }));
  check('M3: restart bundle fired (counter + named reset toast)', await page.evaluate(() =>
    window.__kiln.feel().fxCounts.restart >= 1 &&
    /Chamber reset/.test(document.getElementById('hud-toast').textContent)),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));

  // Solver route clears chamber 1 at exactly par (autopilot, real steps).
  await page.evaluate(() => { window.__kiln.startChamber(1); window.__kiln.autopilot(true); });
  await shot(page, 'gameplay-1280x720.png');
  await page.waitForFunction(() => window.__kiln.state.phase === 'complete', null, { timeout: 90000 });
  const final = await page.evaluate(() => ({ state: window.__kiln.state, info: window.__kiln.info() }));
  check('autopilot (solver) clears chamber 1 in the real browser', final.state.won === true && final.state.chamberId === 1, JSON.stringify(final.state));
  check('solver route clears at exactly par (9 steps)', final.info.steps === 9, JSON.stringify(final.info));
  check('score at par is 1950 (1000 + 500 + 50×9)', final.info.score === 1950, `score=${final.info.score}`);
  check('complete screen shows the score', await page.evaluate(() => /Score 1950/.test(document.getElementById('complete-score').textContent)));
  check('solve + shelf bundles fired', await page.evaluate(() => {
    const f = window.__kiln.feel().fxCounts;
    return f.solve >= 1 && f.shelf >= 1;
  }));
  check('M3: shelved shelf glows ember (shelf glow state)', await page.evaluate(() =>
    window.__kiln.feel().shelfGlows === 1),
    JSON.stringify(await page.evaluate(() => window.__kiln.feel())));
  check('music lifts with pots shelved (1 pot: lift 2, 2 voices)', await page.evaluate(() => {
    const a = window.__kiln.audio();
    return a.lift === 2 && a.voices === 2;
  }), JSON.stringify(await page.evaluate(() => window.__kiln.audio())));
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear 1000 \+ Pots 500 \+ Steps left 450 = 1950/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows rank S at par', await page.evaluate(() => /RANK S/.test(document.getElementById('complete-rank').textContent)));
  check('complete screen names par steps (rank transparency)', await page.evaluate(() =>
    /cleared in 9 steps \(par 9\)/.test(document.getElementById('complete-detail').textContent)),
    await page.evaluate(() => document.getElementById('complete-detail').textContent));
  check('best score saved and chamber 2 unlocked', await page.evaluate(() =>
    !!window.__kiln.save.best[1] && window.__kiln.save.best[1].score === 1950 && window.__kiln.save.unlocked >= 2));
  await page.evaluate(() => window.__kiln.autopilot(false));

  // Pause focuses Resume; Enter resumes.
  await page.click('#btn-next');
  await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 2, null, { timeout: 5000 });
  check('Next Chamber starts chamber 2', true);
  await page.evaluate(() => window.__kiln.pause());
  await page.waitForFunction(() => window.__kiln.state.phase === 'pause', null, { timeout: 5000 });
  check('pause focuses Resume', await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__kiln.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes from pause', true);

  // M3: music lifts to the top tier with 2 pots shelved (chamber 2).
  await page.evaluate(() => window.__kiln.autopilot(true));
  await page.waitForFunction(() => window.__kiln.state.phase === 'complete', null, { timeout: 90000 });
  check('M3: music top tier with 2 pots shelved (lift 4, 3 voices)', await page.evaluate(() => {
    const a = window.__kiln.audio();
    return a.lift === 4 && a.voices === 3 && window.__kiln.feel().shelfGlows === 2;
  }), JSON.stringify(await page.evaluate(() => window.__kiln.audio())));
  await page.evaluate(() => window.__kiln.autopilot(false));

  // Budget fail: pace the steps away without shelving.
  await page.evaluate(() => window.__kiln.startChamber(1));
  await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 1, null, { timeout: 5000 });
  await page.evaluate(() => { for (let i = 0; i < 18; i++) window.__kiln.step(i % 2 === 0 ? 'N' : 'S'); });
  await page.waitForFunction(() => window.__kiln.state.phase === 'gameover', null, { timeout: 10000 });
  check('budget-fail bundle fired (fail counter + game-over screen)', await page.evaluate(() =>
    window.__kiln.feel().fxCounts.fail >= 1 &&
    !document.getElementById('gameover').classList.contains('hidden') &&
    /Out of Steps/.test(document.getElementById('gameover-title').textContent)));
  await shot(page, 'fail-1280x720.png');
  await page.click('#btn-retry');
  await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.info().steps === 0, null, { timeout: 5000 });
  check('Try Again restarts chamber 1 fresh', true);
  await page.evaluate(() => window.__kiln.quitToMenu());
  await page.waitForFunction(() => window.__kiln.state.phase === 'menu', null, { timeout: 5000 });

  // Chamber card carries the saved best + RANK badge.
  await page.click('#btn-chambers');
  await page.waitForFunction(() => !document.getElementById('chambers').classList.contains('hidden'), null, { timeout: 5000 });
  check('chamber card shows saved best + RANK badge', await page.evaluate(() => {
    const card = document.querySelectorAll('#chamber-grid .level-card')[0];
    return /Best 1950/.test(card.textContent) && /RANK S/.test(card.textContent);
  }), await page.evaluate(() => document.querySelectorAll('#chamber-grid .level-card')[0].textContent));
  await page.click('#btn-chambers-back');
  await page.waitForFunction(() => window.__kiln.state.phase === 'menu', null, { timeout: 5000 });

  // M4 depth systems: glaze economy (chamber 4) + heat vents (chamber 6).
  await page.goto(`http://127.0.0.1:${port}/?chamber=4`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kiln && window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 4, null, { timeout: 60000 });
  check('M4: glaze chip is live in chamber 4 (pips, not a ? slot)', await page.evaluate(() => {
    const chip = document.getElementById('chip-glaze');
    return chip.classList.contains('live') && /Glaze/.test(chip.textContent) && !/\?/.test(chip.textContent);
  }), await page.evaluate(() => document.getElementById('chip-glaze').textContent));
  // Keeper starts at (2,5); the jar sits at (2,7) — two steps south collect it.
  const jarTest = await page.evaluate(() => {
    window.__kiln.step('S');
    window.__kiln.step('S');
    const i = window.__kiln.info();
    return { held: i.glazeHeld, jarFx: window.__kiln.feel().fxCounts.jar, chip: document.getElementById('chip-glaze').textContent };
  });
  check('M4: stepping onto a jar collects it (held + bundle + chip pip)',
    jarTest.held === 1 && jarTest.jarFx >= 1 && /●/.test(jarTest.chip), JSON.stringify(jarTest));
  // Arm coat mode via the chip, then a REAL canvas click on shelf (1,8) coats it.
  await page.click('#chip-glaze');
  await page.waitForTimeout(200);
  check('M4: Glaze chip arms coat mode', await page.evaluate(() =>
    window.__kiln.info().coatMode === true && /Tap a shelf/.test(document.getElementById('chip-glaze').textContent)));
  const shelfPoint = await page.evaluate(() => window.__kiln.cellScreen(1, 8));
  await page.mouse.click(shelfPoint.x, shelfPoint.y);
  await page.waitForTimeout(300);
  check('M4: tapping a shelf in coat mode spends the jar and glazes it', await page.evaluate(() => {
    const i = window.__kiln.info();
    return i.coatedShelves.includes(2) && i.glazeHeld === 0 && window.__kiln.feel().fxCounts.coat >= 1;
  }), JSON.stringify(await page.evaluate(() => window.__kiln.info())));
  await shot(page, 'glaze-chamber4-1280x720.png');

  await page.goto(`http://127.0.0.1:${port}/?chamber=6`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kiln && window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 6, null, { timeout: 60000 });
  check('M4: vents chip names the schedule in chamber 6 (blow north, countdown)', await page.evaluate(() =>
    /Vents N · \d+/.test(document.getElementById('chip-vents').textContent)),
    await page.evaluate(() => document.getElementById('chip-vents').textContent));
  // M5: an empty blow (schedule fires, no pot on a grate) still
  // fires its feedback bundle — never silence. Keeper paces east
  // along row 2; step 4 fires the schedule with no pot on a grate.
  const emptyBlow = await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.__kiln.step('E');
    const f = window.__kiln.feel().fxCounts;
    return { ventBlow: f.ventBlow, vent: f.vent, steps: window.__kiln.info().steps };
  });
  check('M5: empty vent blow fires its bundle (ventBlow counter, no slides)',
    emptyBlow.steps === 4 && emptyBlow.ventBlow >= 1 && emptyBlow.vent === 0, JSON.stringify(emptyBlow));
  await page.evaluate(() => window.__kiln.startChamber(6));
  // Replay the solver route through public hooks; the vent lift must fire.
  const ventTest = await page.evaluate(() => {
    const sol = window.__kiln.solution(6);
    let ventFx = 0;
    for (const a of sol.path) {
      if (a.startsWith('COAT')) window.__kiln.coat(parseInt(a.slice(4), 10));
      else window.__kiln.step(a);
      ventFx = window.__kiln.feel().fxCounts.vent;
      if (window.__kiln.info().phase !== 'playing') break;
    }
    const i = window.__kiln.info();
    return { ventFx, phase: i.phase, steps: i.steps, coatFx: window.__kiln.feel().fxCounts.coat };
  });
  check('M4: chamber 6 solver route wins using BOTH systems (vent lift + coat)',
    ventTest.phase === 'won' && ventTest.ventFx >= 1 && ventTest.coatFx >= 1, JSON.stringify(ventTest));
  await page.waitForFunction(() => window.__kiln.state.phase === 'complete', null, { timeout: 10000 });
  await shot(page, 'ventlift-chamber6-1280x720.png');
  await page.evaluate(() => window.__kiln.quitToMenu());
  await page.waitForFunction(() => window.__kiln.state.phase === 'menu', null, { timeout: 5000 });

  // Deep links.
  await page.goto(`http://127.0.0.1:${port}/?chamber=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kiln && window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 2, null, { timeout: 60000 });
  check('?chamber=2 jumps straight into chamber 2', true);
  check('chamber 2 has 2 pots and a vent cell drawn', await page.evaluate(() => {
    const i = window.__kiln.info();
    return i.total === 2 && window.__kiln.state.run.chamber.vents.length >= 1;
  }));
  await shot(page, 'chamber2-1280x720.png');

  await page.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kiln && window.__kiln.state.phase === 'menu', null, { timeout: 60000 });
  await page.click('#btn-chambers');
  await page.waitForFunction(() => !document.getElementById('chambers').classList.contains('hidden'), null, { timeout: 5000 });
  check('?unlock=1 unlocks all chamber cards', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#chamber-grid .level-card')];
    return cards.length === 12 && cards.every((c) => !c.disabled);
  }));
  await page.click('#btn-chambers-back');
  await page.waitForFunction(() => window.__kiln.state.phase === 'menu', null, { timeout: 5000 });

  // Feel returns to rest; toggles work.
  await page.waitForTimeout(2500);
  const rest = await page.evaluate(() => window.__kiln.feel());
  check('feel state returns to rest (trauma/flash/zoom settled)',
    rest.trauma < 0.05 && rest.flashT === 0 && rest.zoomT === 0, JSON.stringify(rest));
  await page.evaluate(() => { window.__kiln.setShake(0); window.__kiln.setFlash(false); window.__kiln.setMusic(false); });
  const toggled = await page.evaluate(() => ({ feel: window.__kiln.feel(), audio: window.__kiln.audio() }));
  check('shake/flash/music toggles take effect',
    toggled.feel.shakeSetting === 0 && toggled.feel.flashEnabled === false && toggled.audio.musicOn === false, JSON.stringify(toggled));
  await page.evaluate(() => { window.__kiln.setShake(1); window.__kiln.setFlash(true); window.__kiln.setMusic(true); });

  const a11y = await page.evaluate(() => {
    window.__kiln.setTextSize('large');
    window.__kiln.setContrast(true);
    const large = document.body.classList.contains('text-large');
    const contrast = document.body.classList.contains('high-contrast');
    const saved = JSON.parse(localStorage.getItem('kilnkeeper-save-v1'));
    window.__kiln.setTextSize('normal');
    window.__kiln.setContrast(false);
    const cleared = !document.body.classList.contains('text-large') && !document.body.classList.contains('high-contrast');
    return { large, contrast, savedLarge: saved.settings.textSize === 'large', savedContrast: saved.settings.contrast === true, cleared };
  });
  check('accessibility toggles (large text + high contrast) apply + persist + clear',
    a11y.large && a11y.contrast && a11y.savedLarge && a11y.savedContrast && a11y.cleared, JSON.stringify(a11y));
  check('settings performance readout shows fps', await page.evaluate(() =>
    /fps/.test(document.getElementById('perf-readout').textContent)),
    await page.evaluate(() => document.getElementById('perf-readout').textContent));

  // Portrait layout fits with the HUD visible.
  await page.setViewportSize({ width: 540, height: 1170 });
  await page.goto(`http://127.0.0.1:${port}/?chamber=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__kiln && window.__kiln.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const portrait = await page.evaluate(() => {
    const i = window.__kiln.info();
    const hud = document.getElementById('hud');
    return { layout: i.layout, hudVisible: !hud.classList.contains('hidden') };
  });
  check('portrait layout fits (grid inside viewport, HUD visible)',
    portrait.hudVisible && portrait.layout.ox >= 0 && portrait.layout.ox + portrait.layout.gw <= portrait.layout.W + 2,
    JSON.stringify(portrait));
  check('portrait grid sits below the stacked HUD (oy ≥ 19% H)',
    portrait.layout.portrait && portrait.layout.oy >= portrait.layout.H * 0.19,
    JSON.stringify(portrait.layout));
  await shot(page, 'portrait-gameplay.png');

  check('zero console/page errors', errors.length === 0, errors.join(' | '));
  console.log(`render-check: ${passed}/${passed + failed} passed — shots in ${SHOTS_DIR} — INSPECT BY EYE`);
  if (failed > 0) process.exitCode = 1;
} catch (err) {
  console.error('render-check: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
