// Renders the store screenshots and promo images into store/assets/ with a headless Chromium browser.
//
//   npm run store:assets            all images
//   npm run store:assets -- --no-ui skip the real-UI screenshot (no dev server is started)
//
// Browser: set CHROME to a Chrome/Edge/Chromium executable, otherwise Edge, Chrome or the Playwright
// Chromium are looked for in their usual Windows places.
// The real-UI screenshot starts `npm --prefix ui run dev` (Vite, port 5173) with the built-in Tauri mock,
// photographs it and stops the server again. A server that is already running on 5173 is used and left alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { root } from './lib.mjs';

const assets = path.join(root, 'store', 'assets');
const src = path.join(assets, 'src');
const withUi = !process.argv.includes('--no-ui');
const PORT = 5173;

function findBrowser() {
  const local = process.env.LOCALAPPDATA ?? '';
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const playwright = path.join(local, 'ms-playwright');
  const found = fs.existsSync(playwright)
    ? fs
        .readdirSync(playwright)
        .filter((d) => d.startsWith('chromium-'))
        .sort()
        .reverse()
        .map((d) => path.join(playwright, d, 'chrome-win64', 'chrome.exe'))
    : [];
  const candidates = [
    process.env.CHROME,
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ...found
  ].filter(Boolean);
  const exe = candidates.find((p) => fs.existsSync(p));
  if (!exe) {
    console.error('No Chrome, Edge or Chromium found. Set the CHROME environment variable to its executable.');
    process.exit(1);
  }
  return exe;
}

const browser = findBrowser();

function shot(url, out, width, height, { budget = 4000, transparent = false, scale = 1 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-shot-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    `--force-device-scale-factor=${scale}`,
    '--allow-file-access-from-files',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    `--virtual-time-budget=${budget}`,
    ...(transparent ? ['--default-background-color=00000000'] : []),
    `--screenshot=${out}`,
    url
  ];
  const r = spawnSync(browser, args, { stdio: 'ignore', timeout: 90000 });
  fs.rmSync(profile, { recursive: true, force: true });
  if (!fs.existsSync(out)) {
    console.error(`Rendering failed: ${path.relative(root, out)} (exit ${r.status})`);
    process.exit(1);
  }
  const png = fs.readFileSync(out);
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  if (w !== Math.round(width * scale) || h !== Math.round(height * scale)) {
    console.error(`${path.relative(root, out)} is ${w}x${h}, expected ${Math.round(width * scale)}x${Math.round(height * scale)}`);
    process.exit(1);
  }
  console.log(`${path.relative(root, out)}  ${w}x${h}`);
}

const fileUrl = (p) => 'file:///' + p.replaceAll('\\', '/');
// Relative to the generated stub, so the committed file holds no local path.
const stubUrl = (p) => path.relative(src, p).replaceAll('\\', '/');

// The extension panel needs chrome.* APIs, so it is rendered from a generated page with a tiny stand-in
// that serves the real Turkish strings and a "connected, YouTube-like page" state. Real popup.html/css/js are used.
function writePopupStub() {
  const ext = path.join(root, 'extension');
  const messages = JSON.parse(fs.readFileSync(path.join(ext, '_locales', 'tr', 'messages.json'), 'utf8'));
  const flat = Object.fromEntries(Object.entries(messages).map(([k, v]) => [k, v.message]));
  const stub = `
const MESSAGES = ${JSON.stringify(flat)};
const SETTINGS = { themeMode: 'dark', accentMode: 'segirt', overlayStyle: 'glass', intercept: true, interceptMagnets: true, mediaButton: true, sendCookies: true, minSizeKB: 0, skipDomains: '', skipExtensions: '', port: 6871, pauseUntil: 0, videoFormat: 'default' };
const noop = { addListener() {} };
window.chrome = {
  i18n: { getMessage: (id, subs = []) => (MESSAGES[id] || '').replace(/\\$(\\d)/g, (_, n) => subs[n - 1] ?? '') },
  storage: { local: { get: async (k) => (typeof k === 'string' ? { [k]: SETTINGS[k] } : { ...(k || {}), ...SETTINGS }), set: async () => {} }, onChanged: noop },
  runtime: { sendMessage: async (m) => (m.type === 'ping' ? { paired: true, version: '1.1.0' } : m.type === 'sizes' ? { '2160': { size: 1.9e9 }, '1080': { size: 5.2e8, exact: true }, '720': { size: 2.9e8 }, '480': { size: 1.4e8 }, audio: { size: 6.1e6 } } : true) },
  tabs: { query: async () => [{ id: 1, url: 'https://www.youtube.com/watch?v=12345', title: 'Örnek video başlığı' }] },
  permissions: { contains: async () => true, request: async () => true }
};`;
  const html = fs
    .readFileSync(path.join(ext, 'popup.html'), 'utf8')
    .replace('<html lang="en">', '<html lang="tr">')
    .replace('href="popup.css"', `href="${stubUrl(path.join(ext, 'popup.css'))}"`)
    .replace('<script src="appearance.js"></script>', `<script>${stub}</script>\n  <script src="${stubUrl(path.join(ext, 'appearance.js'))}"></script>`)
    .replace('<script src="popup.js"></script>', `<script src="${stubUrl(path.join(ext, 'popup.js'))}"></script>`)
    .replaceAll('src="icons/', `src="${stubUrl(path.join(ext, 'icons'))}/`);
  fs.writeFileSync(path.join(src, 'popup-stub.html'), '<!-- generated by scripts/store-assets.mjs -->\n' + html);
}

async function realUiShot(out, scale = 1) {
  const url = `http://localhost:${PORT}/`;
  const up = async () => {
    try {
      return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok;
    } catch {
      return false;
    }
  };
  let server = null;
  if (!(await up())) {
    server = spawn('npm', ['--prefix', 'ui', 'run', 'dev', '--', '--port', String(PORT), '--strictPort'], { cwd: root, shell: true, stdio: 'ignore' });
    for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 1000));
    if (!(await up())) {
      stop(server);
      console.error('The UI dev server did not start on port ' + PORT);
      process.exit(1);
    }
  }
  try {
    // First load makes Vite compile everything; the second one is fast and complete.
    shot(url, out, 1280, 800, { budget: 15000, scale });
    shot(url, out, 1280, 800, { budget: 8000, scale });
  } finally {
    stop(server);
  }
}

function stop(server) {
  if (!server?.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill();
}

fs.mkdirSync(assets, { recursive: true });
writePopupStub();
const page = (name) => fileUrl(path.join(src, name));

// Microsoft Store wants desktop screenshots of at least 1366x768: the same scenes at 1.5x (1920x1200).
if (process.argv.includes('--msstore')) {
  const ms = path.join(root, 'store', 'microsoft', 'screenshots');
  fs.mkdirSync(ms, { recursive: true });
  writePopupStub();
  if (withUi) await realUiShot(path.join(ms, '1-uygulama-1920x1200.png'), 1.5);
  shot(fileUrl(path.join(src, 'shot-popup.html')), path.join(ms, '2-video-paneli-1920x1200.png'), 1280, 800, { scale: 1.5 });
  shot(fileUrl(path.join(src, 'shot-flow.html')), path.join(ms, '3-sag-tik-1920x1200.png'), 1280, 800, { scale: 1.5 });
  process.exit(0);
}

if (withUi) await realUiShot(path.join(assets, 'screenshot-1-uygulama-1280x800.png'));
shot(page('shot-popup.html'), path.join(assets, 'screenshot-2-video-paneli-1280x800.png'), 1280, 800);
shot(page('shot-flow.html'), path.join(assets, 'screenshot-3-sag-tik-1280x800.png'), 1280, 800);
shot(page('promo-small.html'), path.join(assets, 'promo-small-440x280.png'), 440, 280);
shot(page('promo-marquee.html'), path.join(assets, 'promo-marquee-1400x560.png'), 1400, 560);
shot(page('logo.html'), path.join(assets, 'logo-300x300.png'), 300, 300, { transparent: true });
