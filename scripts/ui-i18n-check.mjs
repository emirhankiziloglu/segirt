// Lists the English source strings of the React UI (ui/src) that lang/tr.ini does not translate.
// Usage: node scripts/ui-i18n-check.mjs [--json out.json]
import fs from 'node:fs';
import path from 'node:path';
import { root } from './lib.mjs';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const EXTRA = [
  'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
  'Connecting', 'Preparing', 'Fetching metadata', 'Merging', 'Converting', 'Finishing', 'Verifying',
  'Waiting for the network', 'Waiting (the site asks to wait)', 'Refreshing the link', 'Reconnecting',
  'All downloads', 'In progress', 'Completed', 'Paused or failed', 'Downloading'
];

const keys = new Set(EXTRA);
const call = /\bt\(\s*'((?:[^'\\]|\\.)*)'/g;
const label = /\blabel: '((?:[^'\\]|\\.)*)'/g;
for (const file of walk(path.join(root, 'ui', 'src')).filter((f) => /\.tsx?$/.test(f))) {
  const text = fs.readFileSync(file, 'utf8');
  // An empty label (a settings group without a heading) is not a string to translate.
  for (const re of [call, label]) for (const m of text.matchAll(re)) if (m[1]) keys.add(m[1].replace(/\\'/g, "'"));
}

export function iniKeys(file) {
  const out = new Set();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    let i = 0;
    while ((i = line.indexOf('=', i)) !== -1 && line[i - 1] === '\\') i++;
    if (i > 0) out.add(line.slice(0, i).replace(/\\=/g, '='));
  }
  return out;
}

const have = iniKeys(path.join(root, 'lang', 'tr.ini'));
const missing = [...keys].filter((k) => !have.has(k)).sort();
const out = process.argv.indexOf('--json');
if (out > 0) fs.writeFileSync(process.argv[out + 1], JSON.stringify(missing, null, 1));
console.log(`${keys.size} UI strings, ${missing.length} without a Turkish translation`);
if (out < 0) for (const k of missing) console.log('  ' + k);
process.exitCode = missing.length ? 1 : 0;
