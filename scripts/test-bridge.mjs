// Simulated browser-extension test against a running Segirt (not a real browser).
// It sends the same HTTP requests the extension sends to the local bridge and
// checks pairing, origin checks, an accepted hand-off (file + SHA-256) and the
// "let the browser keep it" answer.
//
//   1. Start scripts/bench/server.py (port 8642) for the payload.
//   2. Start Segirt with this extension origin approved and confirmBrowserDownloads off.
//   3. node scripts/test-bridge.mjs --dir <Segirt download folder> [--port 6871]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : d;
};
const port = Number(arg('--port', 6871));
const dir = arg('--dir', null);
const payload = arg('--payload', 'http://127.0.0.1:8642/file.bin');
const expectSha = arg('--sha256', null);
const EXT = 'chrome-extension://afjdfgobmpjmokondhhiekhkpnniidfa';
const base = `http://127.0.0.1:${port}/api`;
const results = [];

async function call(pathname, { origin, body } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}/${pathname}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const ping = await call('ping', { origin: EXT });
check('ping answers as Segirt', ping.status === 200 && ping.data?.name === 'segirt', `name=${ping.data?.name} paired=${ping.data?.paired}`);
check('the approved extension is paired', ping.data?.paired === true);

const web = await call('ping', { origin: 'https://evil.example' });
check('a web page origin is refused', web.status === 403, `HTTP ${web.status}`);

const stranger = await call('download', { origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', body: { url: payload, kind: 'auto', browserFallback: true } });
check('an unapproved extension cannot add downloads', stranger.status === 401, `HTTP ${stranger.status} ${JSON.stringify(stranger.data)}`);

const before = dir && fs.existsSync(dir) ? new Set(fs.readdirSync(dir, { recursive: true }).map(String)) : new Set();
const accepted = await call('download', { origin: EXT, body: { url: payload, kind: 'auto', filename: 'bridge-test.bin', browserFallback: true, referrer: 'http://127.0.0.1:8642/' } });
check('an approved hand-off is accepted', accepted.status === 200 && accepted.data?.ok === true && !accepted.data?.browser, JSON.stringify(accepted.data));

const html = await call('download', { origin: EXT, body: { url: 'http://127.0.0.1:8642/stats', kind: 'auto', browserFallback: true } });
check('a link Segirt cannot take is handed back to the browser', html.data?.browser === true || html.data?.ok === false, `HTTP ${html.status} ${JSON.stringify(html.data)}`);

const missing = await call('download', { origin: EXT, body: { url: 'http://127.0.0.1:8642/missing.bin', kind: 'auto', browserFallback: true } });
check('a 404 link is handed back to the browser', missing.data?.browser === true || missing.data?.ok === false, `HTTP ${missing.status} ${JSON.stringify(missing.data)}`);

if (dir) {
  let found = null;
  for (let i = 0; i < 120 && !found; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const files = fs.readdirSync(dir, { recursive: true }).map(String);
    found = files.find((f) => !before.has(f) && /bridge-test.*\.bin$/.test(f) && !f.endsWith('.part'));
  }
  if (found) {
    const file = path.join(dir, found);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    check('the handed-off file arrives in its category folder', true, found);
    if (expectSha) check('SHA-256 of the handed-off file matches', sha === expectSha, sha);
  } else {
    check('the handed-off file arrives in its category folder', false, 'not found within 120 s');
  }
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
