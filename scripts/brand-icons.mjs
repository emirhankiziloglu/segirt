// Renders every icon from the one logo source, branding/segirt-mark.svg:
//   branding/segirt-icon.png (1024 px), extension/icons/icon{16,32,48,64,128}.png,
//   then src-tauri/icons (tauri icon) and packaging/msix/Assets (build-msix --assets).
// Run: npm run icons
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

function findBrowser() {
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  return [process.env.CHROME, path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe')]
    .filter(Boolean)
    .find((p) => fs.existsSync(p));
}

const browser = findBrowser();
if (!browser) fail('No Chrome or Edge found to render the icons. Set CHROME to its executable.');
const svg = fs.readFileSync(path.join(root, 'branding', 'segirt-mark.svg'), 'utf8');
const uri = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-icons-'));

function render(dest, size) {
  const page = path.join(tmp, `page-${size}.html`);
  fs.writeFileSync(page, `<!doctype html><meta charset=utf-8><style>*{margin:0}html,body{width:${size}px;height:${size}px;overflow:hidden;background:transparent}img{display:block;width:100%;height:100%}</style><img src="${uri}">`);
  fs.rmSync(dest, { force: true });
  spawnSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--force-device-scale-factor=1', `--user-data-dir=${path.join(tmp, 'profile')}`, `--window-size=${size},${size}`, '--default-background-color=00000000', `--screenshot=${dest}`, 'file:///' + page.replaceAll('\\', '/')], { stdio: 'ignore', timeout: 60000 });
  if (!fs.existsSync(dest)) fail(`Could not render ${dest}`);
  const png = fs.readFileSync(dest);
  if (png.readUInt32BE(16) !== size || png.readUInt32BE(20) !== size) fail(`${dest} is not ${size}x${size}`);
  console.log(`${path.relative(root, dest)}  ${size}x${size}`);
}

render(path.join(root, 'branding', 'segirt-icon.png'), 1024);
for (const size of [16, 32, 48, 64, 128]) render(path.join(root, 'extension', 'icons', `icon${size}.png`), size);
fs.rmSync(tmp, { recursive: true, force: true });

const run = (args) => {
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) fail(`Failed: node ${args.join(' ')}`);
};
run([path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'), 'icon', 'branding/segirt-icon.png', '-o', 'src-tauri/icons']);
// Segirt ships for Windows only: drop the phone icon sets tauri icon also writes.
// store/art/src/verify-art.ps1 checks the store artwork against this copy of the icon.
fs.copyFileSync(path.join(root, 'branding', 'segirt-icon.png'), path.join(root, 'src-tauri', 'icons', 'app-icon.png'));
for (const dir of ['android', 'ios']) fs.rmSync(path.join(root, 'src-tauri', 'icons', dir), { recursive: true, force: true });
run([path.join(root, 'scripts', 'build-msix.mjs'), '--assets']);
