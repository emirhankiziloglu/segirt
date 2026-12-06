// Merges a JSON map of "English source": "translation" into a lang/*.ini file.
// Existing keys are updated, new ones are appended to [strings].
// Usage: node scripts/ini-merge.mjs lang/tr.ini additions.json
import fs from 'node:fs';

const [file, json] = process.argv.slice(2);
const add = JSON.parse(fs.readFileSync(json, 'utf8'));
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/=/g, '\\=').replace(/\n/g, '\\n');
const keyOf = (line) => {
  let i = 0;
  while ((i = line.indexOf('=', i)) !== -1) {
    if (i > 0 && line[i - 1] === '\\') {
      i++;
      continue;
    }
    return line.slice(0, i);
  }
  return null;
};

const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const index = new Map();
lines.forEach((l, n) => {
  const k = keyOf(l);
  if (k !== null) index.set(k, n);
});
let added = 0;
let replaced = 0;
for (const [k, v] of Object.entries(add)) {
  const line = `${esc(k)}=${esc(v)}`;
  const at = index.get(esc(k));
  if (at !== undefined) {
    if (lines[at] !== line) {
      lines[at] = line;
      replaced++;
    }
  } else {
    lines.push(line);
    added++;
  }
}
while (lines.length && lines[lines.length - 1] === '') lines.pop();
fs.writeFileSync(file, lines.join('\n') + '\n');
console.log(`${file}: ${added} added, ${replaced} updated`);
