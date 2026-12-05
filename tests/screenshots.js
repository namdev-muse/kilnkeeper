// Kilnkeeper v1.0.0 — size sweep screenshots.
// Serves the game dir over local HTTP and captures the menu + gameplay
// at 1280x720, 2560x1080 and 1080x2340 (portrait), plus chamber 2,
// chamber 3, the chamber 6 vent lift, a late chamber 12 active-play
// shot and a fail state at 1280x720 (M4 scorecard evidence: late-game
// + fail states). Inspect every shot by eye: no clipped or
// overlapping elements, no cut-off text, HUD fits. The 1280x720 menu
// + gameplay shots are also copied to docs/screenshots/ for the README.
//
// Run: node tests/screenshots.js (Firefox by default — headless
// Chromium throttles rAF in this VM; PW_BROWSER=chromium for the shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'kilnkeeper-size-sweep');
const DOCS_DIR = path.join(GAME_DIR, 'docs', 'screenshots');
const SIZES = [
  { name: '1280x720', width: 1280, height: 720, deviceScaleFactor: 1 },
  { name: '2560x1080', width: 2560, height: 1080, deviceScaleFactor: 0.5 },
  { name: '1080x2340', width: 1080, height: 2340, deviceScaleFactor: 0.5 },
];

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json',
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
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.deviceScaleFactor,
      timezoneId: 'Asia/Bangkok',
    });
    await context.addInitScript(() => {
      localStorage.setItem('kilnkeeper-save-v1', JSON.stringify({
        version: 1,
        best: {
          1: { score: 1950, steps: 9, rank: 'S' },
          2: { score: 2450, steps: 19, rank: 'S' },
        },
        unlocked: 3,
        settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
      }));
    });
    const page = await context.newPage();
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${size.name} console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`${size.name} pageerror: ${String(err)}`));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__kiln, null, { timeout: 30000 });
    await page.waitForTimeout(5000); // menu pop-in + demo running
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `menu-${size.name}.png`) });
    // Mid-play gameplay shot: deep-link chamber 1 and push the pot
    // east twice so the room reads mid-route with the HUD up.
    await page.goto(`http://127.0.0.1:${port}/?chamber=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__kiln.state.phase === 'playing', null, { timeout: 5000 });
    await page.evaluate(() => { window.__kiln.step('E'); window.__kiln.step('E'); });
    await page.waitForTimeout(900); // step tweens settle
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `gameplay-${size.name}.png`) });
    if (size.name === '1280x720') {
      // Chamber 2 + chamber 3 + fail state (active-play evidence).
      await page.goto(`http://127.0.0.1:${port}/?chamber=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 2, null, { timeout: 5000 });
      await page.evaluate(() => { window.__kiln.step('E'); window.__kiln.step('E'); window.__kiln.step('E'); });
      await page.waitForTimeout(900);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'chamber2-1280x720.png') });
      await page.goto(`http://127.0.0.1:${port}/?chamber=3`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 3, null, { timeout: 5000 });
      await page.evaluate(() => { window.__kiln.step('E'); window.__kiln.step('E'); });
      await page.waitForTimeout(900);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'chamber3-1280x720.png') });
      // M4: chamber 6 vent lift — push the tall pot onto the shaft
      // grates so the shot shows live vents + glaze chip mid-play.
      await page.goto(`http://127.0.0.1:${port}/?chamber=6`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 6, null, { timeout: 5000 });
      await page.evaluate(() => {
        const sol = window.__kiln.solution(6);
        for (const a of sol.path.slice(0, 14)) {
          if (a.startsWith('COAT')) window.__kiln.coat(parseInt(a.slice(4), 10));
          else window.__kiln.step(a);
        }
      });
      await page.waitForTimeout(900);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'ventlift-chamber6-1280x720.png') });
      // M5: motion sequence for the signature push (anticipation →
      // slide → settle with dust), 3 frames across one push tween.
      await page.goto(`http://127.0.0.1:${port}/?chamber=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__kiln.state.phase === 'playing', null, { timeout: 5000 });
      await page.evaluate(() => window.__kiln.step('E'));
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'motion-push-1-1280x720.png') });
      await page.waitForTimeout(180);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'motion-push-2-1280x720.png') });
      await page.waitForTimeout(420);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'motion-push-3-1280x720.png') });
      // M4: late-game active play (chamber 12, vent finale).
      await page.goto(`http://127.0.0.1:${port}/?chamber=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__kiln.state.phase === 'playing' && window.__kiln.state.chamberId === 12, null, { timeout: 5000 });
      await page.evaluate(() => {
        const sol = window.__kiln.solution(12);
        for (const a of sol.path.slice(0, 20)) {
          if (a.startsWith('COAT')) window.__kiln.coat(parseInt(a.slice(4), 10));
          else window.__kiln.step(a);
        }
      });
      await page.waitForTimeout(900);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'late-chamber12-1280x720.png') });
      // Fail state: pace out the budget, capture the game-over screen.
      await page.goto(`http://127.0.0.1:${port}/?chamber=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__kiln.state.phase === 'playing', null, { timeout: 5000 });
      await page.evaluate(() => { for (let i = 0; i < 18; i++) window.__kiln.step(i % 2 === 0 ? 'N' : 'S'); });
      await page.waitForFunction(() => window.__kiln.state.phase === 'gameover', null, { timeout: 10000 });
      await page.waitForTimeout(600);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'fail-1280x720.png') });
    }
    await page.evaluate(() => window.__kiln.quitToMenu());
    await page.waitForFunction(() => window.__kiln.state.phase === 'menu', null, { timeout: 5000 });
    await page.click('#btn-chambers');
    await page.waitForFunction(() => !document.getElementById('chambers').classList.contains('hidden'), null, { timeout: 5000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `chambers-${size.name}.png`) });
    console.log(`size-sweep: ${size.name} captured (menu, gameplay, chambers)`);
    await context.close();
  }
  for (const name of ['menu-1280x720.png', 'gameplay-1280x720.png']) {
    fs.copyFileSync(path.join(SHOTS_DIR, name), path.join(DOCS_DIR, name));
  }
  console.log(`size-sweep: docs copies written to ${DOCS_DIR}`);
  if (errors.length > 0) {
    console.error('size-sweep: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    throw new Error(`${errors.length} console/page error(s)`);
  }
  console.log(`size-sweep: PASS — shots in ${SHOTS_DIR} — INSPECT BY EYE at all 3 sizes (no clipped/overlapping elements)`);
} catch (err) {
  console.error('size-sweep: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
