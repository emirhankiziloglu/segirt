// Builds the browser-extension packages for the stores.
//
//   npm run store:extensions   ->   dist/store/
//     segirt-extension-chrome.zip    Chrome Web Store and Microsoft Edge Add-ons (same MV3 package)
//     segirt-extension-firefox.zip   addons.mozilla.org (from extension-build/firefox)
//
// Differences from the sideload packages (dist/segirt-browser-extension-*.zip, scripts/package-extension.mjs):
// - `key` is removed. The unpacked ID comes from `key`; the stores assign their own ID. The Chrome Web
//   Store dashboard rejects a manifest that contains it ("key field is not allowed in manifest",
//   as widely reported; the official docs only describe `key` for development IDs:
//   https://developer.chrome.com/docs/extensions/reference/manifest/key). Edge Add-ons is handled the
//   same way, so one package serves both.
// - LICENSE (a generated copy of the root GPL text) and build.json (the dev build stamp that makes
//   the sideloaded extension reload itself when the app is rebuilt) are left out. Without build.json
//   the store build never reloads itself; the stores update it.
// - No source-code package for AMO: the extension is plain, unminified JavaScript with no build step
//   (https://extensionworkshop.com/documentation/publish/source-code-submission/ asks for source only
//   for minified, concatenated or transpiled code).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { root, zipDirectory } from './lib.mjs';

execFileSync(process.execPath, [path.join(root, 'scripts', 'extension-builds.mjs')], { stdio: 'inherit' });

const outDir = path.join(root, 'dist', 'store');
const EXCLUDE = new Set(['LICENSE', 'build.json']);
const DEV_FILE = /(^|\/)(\.[^/]+|.*\.(map|md|pem|crx|zip|log)|Thumbs\.db|desktop\.ini)$/i;
const problems = [];

function copyTree(from, to, rel = '') {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) copyTree(path.join(from, entry.name), path.join(to, entry.name), r);
    else if (!EXCLUDE.has(r) && !DEV_FILE.test(r)) fs.copyFileSync(path.join(from, entry.name), path.join(to, entry.name));
  }
}

function localizedKeys(dir, manifest) {
  const text = JSON.stringify(manifest);
  return [...text.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)].map((m) => m[1]).filter((k) => {
    const file = path.join(dir, '_locales', manifest.default_locale ?? 'en', 'messages.json');
    return !fs.existsSync(file) || !(k in JSON.parse(fs.readFileSync(file, 'utf8')));
  });
}

function referencedFiles(m) {
  const files = new Set();
  const add = (f) => f && files.add(f);
  add(m.background?.service_worker);
  (m.background?.scripts ?? []).forEach(add);
  add(m.action?.default_popup);
  Object.values(m.icons ?? {}).forEach(add);
  Object.values(m.action?.default_icon ?? {}).forEach(add);
  for (const cs of m.content_scripts ?? []) [...(cs.js ?? []), ...(cs.css ?? [])].forEach(add);
  return [...files];
}

function build(label, srcDir, outFile, check) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), `segirt-store-${label}-`));
  try {
    copyTree(srcDir, stage);
    const file = path.join(stage, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete manifest.key;
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');

    if (manifest.manifest_version !== 3) problems.push(`${label}: manifest_version is not 3`);
    if ('key' in manifest) problems.push(`${label}: manifest still has "key"`);
    for (const f of referencedFiles(manifest)) if (!fs.existsSync(path.join(stage, f))) problems.push(`${label}: manifest references missing file ${f}`);
    for (const k of localizedKeys(stage, manifest)) problems.push(`${label}: __MSG_${k}__ is not in the default locale`);
    if (!fs.existsSync(path.join(stage, 'icons', 'icon128.png'))) problems.push(`${label}: icons/icon128.png is required by the stores`);
    check?.(manifest);

    fs.mkdirSync(outDir, { recursive: true });
    const count = zipDirectory(stage, outFile);
    const kib = (fs.statSync(outFile).size / 1024).toFixed(0);
    console.log(`${path.relative(root, outFile)}  (${count} files, ${kib} KiB, version ${manifest.version})`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

build('chrome', path.join(root, 'extension'), path.join(outDir, 'segirt-extension-chrome.zip'), (m) => {
  if (m.browser_specific_settings) problems.push('chrome: browser_specific_settings should not be present');
});
build('firefox', path.join(root, 'extension-build', 'firefox'), path.join(outDir, 'segirt-extension-firefox.zip'), (m) => {
  if (!m.browser_specific_settings?.gecko?.id) problems.push('firefox: browser_specific_settings.gecko.id is required by AMO');
  if (!m.background?.scripts) problems.push('firefox: background.scripts expected (Firefox MV3 has no service worker)');
});

if (problems.length) {
  console.error('\nStore package problems:\n- ' + problems.join('\n- '));
  process.exit(1);
}
