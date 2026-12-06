// Interruption and resume: how much data is downloaded twice, and whether a
// changed remote file is ever stitched onto old parts.
//   node scripts/bench/resume.mjs [--segirt PATH] [--aria2 PATH] [--out FILE]
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : d;
};
const segirt = arg('--segirt', path.join(root, 'src-tauri', 'target', 'release', 'examples', 'segirt-bench.exe'));
const aria2 = arg('--aria2', 'aria2c');
const outFile = arg('--out', path.join(root, 'docs', 'segirt', 'bench', `resume-${Date.now()}.json`));
const SIZE_MIB = 128;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-resume-'));

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const run = (exe, args, killAfterMs = 0) => {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'measure.ps1'), '-Exe', exe, '-ArgsJson', JSON.stringify(args), '-KillAfterMs', String(killAfterMs)], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

function server() {
  return new Promise((resolve, reject) => {
    const p = spawn('python', ['-I', path.join(here, 'server.py'), '--size-mib', String(SIZE_MIB), '--rate-kib', '4096', '--latency-ms', '40'], { stdio: ['ignore', 'pipe', 'inherit'] });
    p.stdout.once('data', (d) => resolve({ p, info: JSON.parse(String(d).trim().split('\n')[0]) }));
    p.once('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
}

const { p: srv, info } = await server();
const base = `http://127.0.0.1:${info.port}`;
const url = `${base}/file.bin`;
const reset = () => fetch(`${base}/stats/reset`, { method: 'POST' }).then((r) => r.json());
const stats = () => fetch(`${base}/stats`).then((r) => r.json());
const etag = (v) => fetch(`${base}/etag/${v}`).then((r) => r.json());
const size = SIZE_MIB * 2 ** 20;
const rows = [];

try {
  const segirtRun = async (name, { changeEtag = false, killAfterMs = 0, every = 1000 } = {}) => {
    await etag('v1');
    const out = path.join(work, `${name}.bin`);
    const state = path.join(work, `${name}.json`);
    await reset();
    const firstArgs = [url, out, '--threads', '8', '--no-grow', '--state', state, '--state-every-ms', String(every)];
    if (killAfterMs) run(segirt, firstArgs, killAfterMs);
    else run(segirt, [...firstArgs, '--stop-after', String(size / 2)]);
    const first = await stats();
    if (changeEtag) await etag('v2');
    await reset();
    const m = run(segirt, [url, out, '--threads', '8', '--no-grow', '--state', state, '--resume']);
    const second = await stats();
    let engine = null;
    try {
      engine = JSON.parse(m.stdout.trim().split('\n').pop());
    } catch {}
    const ok = fs.existsSync(out) && sha(out) === info.sha256;
    return {
      served_first_mib: first.bytes / 2 ** 20,
      served_second_mib: second.bytes / 2 ** 20,
      redownloaded_mib: (first.bytes + second.bytes - size) / 2 ** 20,
      resume_requests: second.requests,
      restarted: engine?.restarted ?? null,
      sha256_ok: ok,
      exit: m.exit
    };
  };
  rows.push({ case: 'Segirt: paused at 50 %, resumed', ...(await segirtRun('pause')) });
  rows.push({ case: 'Segirt: remote file changed (ETag v1 -> v2) before resume', ...(await segirtRun('etag', { changeEtag: true })) });
  rows.push({ case: 'Segirt: process killed mid-way, state saved every 5 s (old cadence)', ...(await segirtRun('kill5', { killAfterMs: 2200, every: 5000 })) });
  rows.push({ case: 'Segirt: process killed mid-way, state saved every 1 s (new cadence)', ...(await segirtRun('kill1', { killAfterMs: 2200, every: 1000 })) });
  // 3. aria2: killed at about half, then -c.
  {
    await etag('v1');
    const out = path.join(work, 'aria.bin');
    const args = ['--allow-overwrite=true', '--auto-file-renaming=false', '--console-log-level=warn', '--summary-interval=0', '-d', work, '-o', 'aria.bin', '-x8', '-s8', '-k1M', url];
    await reset();
    run(aria2, args, 2200);
    const first = await stats();
    await reset();
    const m = run(aria2, ['-c', ...args]);
    const second = await stats();
    const ok = fs.existsSync(out) && sha(out) === info.sha256;
    rows.push({ case: 'aria2: killed mid-way, resumed with -c', served_first_mib: first.bytes / 2 ** 20, served_second_mib: second.bytes / 2 ** 20, redownloaded_mib: (first.bytes + second.bytes - size) / 2 ** 20, resume_requests: second.requests, sha256_ok: ok, exit: m.exit });
  }
} finally {
  srv.kill();
  fs.rmSync(work, { recursive: true, force: true });
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify({ when: new Date().toISOString(), sizeMib: SIZE_MIB, rows }, null, 2));
console.table(rows);
