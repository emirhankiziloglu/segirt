// Builds the Microsoft Store package (MSIX) from the release build.
//
//   npm run store:msix                     Store build: needs real values in packaging/msix/identity.json
//   npm run store:msix -- --local-test     dummy identity (Segirt.LocalTest, CN=Segirt Local Test), unsigned
//   npm run store:msix -- --assets         only regenerate packaging/msix/Assets from branding/segirt-mark.svg
//   npm run store:msix -- --build          run the optimized release build first (tauri build --no-bundle)
//
// Output: dist/store/segirt-<version>-x64.msix  (local test: dist/store/segirt-local-test-x64.msix)
// The package is NOT signed: the Microsoft Store signs packages on submission
// (https://learn.microsoft.com/en-us/windows/msix/package/signing-package-overview, "Microsoft Store distribution").
// Nothing is installed and no certificate is created or trusted by this script.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { appVersion, root } from './lib.mjs';

const args = process.argv.slice(2);
const localTest = args.includes('--local-test');
const pkgDir = path.join(root, 'packaging', 'msix');
const assetsDir = path.join(pkgDir, 'Assets');
const exe = path.join(root, 'src-tauri', 'target', 'release', 'segirt.exe');
const outDir = path.join(root, 'dist', 'store');

function fail(message) {
  console.error('\n' + message);
  process.exit(1);
}

// ---------- visual assets (rendered once and committed; `--assets` regenerates them) ----------

// Square44x44Logo: scale-100..400 and targetsize-N (+ unplated for the taskbar); Square150x150Logo, Wide310x150Logo, StoreLogo.
const SCALES = [100, 125, 150, 200, 400];
function assetList() {
  const list = [];
  const scaled = (name, w, h) => SCALES.forEach((s) => list.push({ file: `${name}.scale-${s}.png`, w: Math.round((w * s) / 100), h: Math.round((h * s) / 100) }));
  scaled('Square44x44Logo', 44, 44);
  for (const t of [16, 24, 32, 48, 256]) {
    list.push({ file: `Square44x44Logo.targetsize-${t}.png`, w: t, h: t });
    list.push({ file: `Square44x44Logo.targetsize-${t}_altform-unplated.png`, w: t, h: t });
  }
  scaled('Square150x150Logo', 150, 150);
  scaled('Wide310x150Logo', 310, 150);
  scaled('StoreLogo', 50, 50);
  // Unqualified fallbacks named in the manifest.
  list.push({ file: 'Square44x44Logo.png', w: 44, h: 44 }, { file: 'Square150x150Logo.png', w: 150, h: 150 }, { file: 'Wide310x150Logo.png', w: 310, h: 150 }, { file: 'StoreLogo.png', w: 50, h: 50 });
  return list;
}

function findBrowser() {
  const local = process.env.LOCALAPPDATA ?? '';
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const pw = path.join(local, 'ms-playwright');
  const found = fs.existsSync(pw) ? fs.readdirSync(pw).filter((d) => d.startsWith('chromium-')).sort().reverse().map((d) => path.join(pw, d, 'chrome-win64', 'chrome.exe')) : [];
  return [process.env.CHROME, path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), ...found].filter(Boolean).find((p) => fs.existsSync(p));
}

function renderAssets() {
  const browser = findBrowser();
  if (!browser) fail('No Chrome, Edge or Chromium found to render the icons. Set CHROME to its executable.');
  const svg = fs.readFileSync(path.join(root, 'branding', 'segirt-mark.svg'), 'utf8');
  const uri = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  fs.mkdirSync(assetsDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-msix-'));
  const cache = new Map();
  for (const { file, w, h } of assetList()) {
    const key = `${w}x${h}`;
    const dest = path.join(assetsDir, file);
    if (cache.has(key)) {
      fs.copyFileSync(cache.get(key), dest);
      continue;
    }
    // Square: the mark fills the tile. Wide: dark tile with the square mark centred. Sizes are in pixels:
    // a percentage height inside the grid page let the SVG grow to its own 1024 px and get cut off.
    const wide = w > h;
    const html = `<!doctype html><meta charset=utf-8><style>*{margin:0}html,body{width:${w}px;height:${h}px;overflow:hidden;background:${wide ? '#18181b' : 'transparent'};display:grid;place-items:center}img{display:block;height:${wide ? Math.round(h * 0.86) : h}px;width:${wide ? Math.round(h * 0.86) : w}px}</style><img src="${uri}">`;
    const page = path.join(tmp, 'page.html');
    fs.writeFileSync(page, html);
    spawnSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--force-device-scale-factor=1', `--user-data-dir=${path.join(tmp, 'profile')}`, `--window-size=${w},${h}`, '--default-background-color=00000000', `--screenshot=${dest}`, 'file:///' + page.replaceAll('\\', '/')], { stdio: 'ignore', timeout: 60000 });
    if (!fs.existsSync(dest)) fail(`Could not render ${file}`);
    const png = fs.readFileSync(dest);
    if (png.readUInt32BE(16) !== w || png.readUInt32BE(20) !== h) fail(`${file} is ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}, expected ${w}x${h}`);
    cache.set(key, dest);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`Rendered ${assetList().length} images into ${path.relative(root, assetsDir)}`);
}

if (args.includes('--assets')) {
  renderAssets();
  process.exit(0);
}

// ---------- identity ----------

function loadIdentity() {
  if (localTest) {
    return { identityName: 'Segirt.LocalTest', publisher: 'CN=Segirt Local Test', publisherDisplayName: 'Segirt (local test)', displayName: 'Segirt (local test)' };
  }
  const file = path.join(pkgDir, 'identity.json');
  const id = JSON.parse(fs.readFileSync(file, 'utf8'));
  const unset = ['identityName', 'publisher', 'publisherDisplayName'].filter((k) => !id[k] || /SET_FROM_PARTNER_CENTER/.test(id[k]));
  if (unset.length) {
    fail(
      `packaging/msix/identity.json still has placeholder values for: ${unset.join(', ')}.\n` +
        'Reserve the app name in Partner Center, then copy Package/Identity/Name, Package/Identity/Publisher and\n' +
        'Package/Properties/PublisherDisplayName from Product management > Product identity into that file\n' +
        '(see store/microsoft/README.md). To try the packaging without them: npm run store:msix -- --local-test'
    );
  }
  if (!/^CN=/.test(id.publisher)) fail('identity.json: "publisher" must be the full subject string, starting with CN=');
  return { displayName: 'Segirt', ...id };
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- tools ----------

function sdkTool(name) {
  const bin = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin');
  const versions = fs.existsSync(bin) ? fs.readdirSync(bin).filter((d) => /^10\./.test(d)).sort().reverse() : [];
  const exeName = process.env[`MSIX_${name.toUpperCase()}`] || versions.map((v) => path.join(bin, v, 'x64', `${name}.exe`)).find((p) => fs.existsSync(p));
  if (!exeName) fail(`${name}.exe not found. Install the Windows 10/11 SDK (Windows Kits) or set MSIX_${name.toUpperCase()}.`);
  return exeName;
}

// ---------- build ----------

const identity = loadIdentity();
const version = `${appVersion()}.0`; // the Store reserves the 4th part; it must stay 0
if (!/^\d+\.\d+\.\d+\.0$/.test(version)) fail(`Version ${version} must be x.y.z.0`);

execFileSync(process.execPath, [path.join(root, 'scripts', 'extension-builds.mjs')], { stdio: 'inherit' });
if (args.includes('--build')) {
  const tauriCli = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  execFileSync(process.execPath, [tauriCli, 'build', '--no-bundle'], { cwd: root, stdio: 'inherit' });
}
if (!fs.existsSync(exe)) fail(`Missing ${path.relative(root, exe)}. Build it first (npm run build:windows:full) or pass --build.`);
const exeTime = fs.statSync(exe).mtimeMs;
for (const f of ['src-tauri/src/packaged.rs', 'src-tauri/src/nativehost.rs']) {
  if (fs.statSync(path.join(root, f)).mtimeMs > exeTime) {
    console.warn(`WARNING: ${f} is newer than segirt.exe. The exe lacks the packaged-app changes (alias host path, startup task). Rebuild with --build before uploading to the Store.`);
  }
}
if (!fs.existsSync(path.join(assetsDir, 'StoreLogo.png'))) renderAssets();

const layout = path.join(root, 'dist', 'msix', 'layout');
fs.rmSync(layout, { recursive: true, force: true });
fs.mkdirSync(layout, { recursive: true });
fs.copyFileSync(exe, path.join(layout, 'segirt.exe'));
for (const f of ['LICENSE', 'LICENSE-EXCEPTION.md', 'THIRD-PARTY-NOTICES.md', 'NOTICE-SEGIRT.md']) fs.copyFileSync(path.join(root, f), path.join(layout, f));
fs.cpSync(path.join(root, 'lang'), path.join(layout, 'lang'), { recursive: true });
fs.cpSync(path.join(root, 'extension'), path.join(layout, 'browser-extension'), { recursive: true });
fs.cpSync(path.join(root, 'extension-build', 'firefox'), path.join(layout, 'browser-extension-firefox'), { recursive: true });
fs.cpSync(assetsDir, path.join(layout, 'Assets'), { recursive: true });

const manifest = fs
  .readFileSync(path.join(pkgDir, 'AppxManifest.xml'), 'utf8')
  .replaceAll('@@IDENTITY_NAME@@', xml(identity.identityName))
  .replaceAll('@@PUBLISHER@@', xml(identity.publisher))
  .replaceAll('@@PUBLISHER_DISPLAY_NAME@@', xml(identity.publisherDisplayName))
  .replaceAll('@@DISPLAY_NAME@@', xml(identity.displayName))
  .replaceAll('@@VERSION@@', version);
if (/@@[A-Z_]+@@/.test(manifest)) fail('AppxManifest.xml still has unreplaced @@TOKENS@@.');
fs.writeFileSync(path.join(layout, 'AppxManifest.xml'), manifest);

// resources.pri lets Windows pick the scale-/targetsize- variants of the icons.
const makepri = sdkTool('makepri');
const priConfig = path.join(root, 'dist', 'msix', 'priconfig.xml');
execFileSync(makepri, ['createconfig', '/cf', priConfig, '/dq', 'en-US', '/pv', '10.0.0', '/o'], { stdio: 'ignore' });
execFileSync(makepri, ['new', '/pr', layout, '/cf', priConfig, '/mn', path.join(layout, 'AppxManifest.xml'), '/of', path.join(layout, 'resources.pri'), '/o'], { stdio: 'ignore' });

const makeappx = sdkTool('makeappx');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, localTest ? 'segirt-local-test-x64.msix' : `segirt-${version.replace(/\.0$/, '')}-x64.msix`);
fs.rmSync(out, { force: true });
const run = (tool, a) => {
  const r = spawnSync(tool, a, { encoding: 'utf8' });
  if (r.status !== 0) fail(`${path.basename(tool)} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
};
run(makeappx, ['pack', '/d', layout, '/p', out, '/o']);

// Round trip: unpack and compare the file list with the layout.
const check = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-msix-check-'));
run(makeappx, ['unpack', '/p', out, '/d', check, '/o']);
const list = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
const want = list(layout);
const got = list(check).filter((f) => !/^(AppxBlockMap\.xml|AppxSignature\.p7x|\[Content_Types\]\.xml|AppxMetadata\/)/.test(f));
fs.rmSync(check, { recursive: true, force: true });
const missing = want.filter((f) => !got.includes(f));
if (missing.length) fail(`Round trip lost files: ${missing.slice(0, 10).join(', ')}`);

console.log(`\n${path.relative(root, out)}  ${(fs.statSync(out).size / 1048576).toFixed(1)} MB, ${want.length} files, version ${version}`);
console.log(localTest ? 'Local test package (dummy identity, unsigned): not for upload. See store/microsoft/README.md "Yerelde deneme".' : 'Upload this file in Partner Center (the Store signs it). See store/microsoft/README.md.');
