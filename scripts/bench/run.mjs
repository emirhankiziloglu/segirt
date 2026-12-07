// Repeatable download benchmark: Segirt engine vs aria2 on the same Windows machine.
//
//   node scripts/bench/run.mjs --local            controlled loopback server (scripts/bench/server.py)
//   node scripts/bench/run.mjs --internet URL     one public test file (counts against your bandwidth)
//
// Options: --repeats N (default 3) --size-mib N --rate-kib N --latency-ms N
//          --segirt PATH (segirt-bench.exe) --aria2 PATH --label NAME --out results.json
//          --ab   also run Segirt with --closed-ranges (the engine before segment takeover)
//
// Every run downloads into an empty folder, checks SHA-256 against the source and
// records wall time, CPU time, bytes written by the process and (local server only)
// payload bytes served and HTTP requests answered.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : def;
};
const has = (name) => process.argv.includes(name);

const repeats = Number(arg('--repeats', 3));
const sizeMib = Number(arg('--size-mib', 128));
const rateKib = Number(arg('--rate-kib', 4096));
const latencyMs = Number(arg('--latency-ms', 40));
const reqRate = Number(arg('--req-rate', 0));
const lineKib = Number(arg('--line-kib', 0));
const reqBurst = Number(arg('--req-burst', 2));
const label = arg('--label', 'segirt');
const segirt = arg('--segirt', path.join(root, 'src-tauri', 'target', 'release', 'examples', 'segirt-bench.exe'));
const aria2 = arg('--aria2', 'aria2c');
const outFile = arg('--out', path.join(root, 'docs', 'segirt', 'bench', `results-${Date.now()}.json`));
const internet = arg('--internet', null);
const prewarm = has('--prewarm');
const ab = has('--ab');
// --pause-s N: wait between runs, so a public server's limit from the previous run has passed.
const pauseS = Number(arg('--pause-s', 0));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-bench-'));

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest('hex');
}

function measure(exe, args, killAfterMs = 0) {
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'measure.ps1'), '-Exe', exe, '-ArgsJson', JSON.stringify(args), '-KillAfterMs', String(killAfterMs)],
    { encoding: 'utf8', maxBuffer: 64 << 20 }
  );
  const line = r.stdout.trim().split(/\r?\n/).pop();
  return JSON.parse(line);
}

async function http(url, method = 'GET') {
  const res = await fetch(url, { method });
  return res.json();
}

function startServer() {
  return new Promise((resolve, reject) => {
    const p = spawn('python', ['-I', path.join(here, 'server.py'), '--size-mib', String(sizeMib), '--rate-kib', String(rateKib), '--latency-ms', String(latencyMs), '--req-rate', String(reqRate), '--req-burst', String(reqBurst), '--line-kib', String(lineKib)], { stdio: ['ignore', 'pipe', 'inherit'] });
    p.stdout.once('data', (d) => {
      try {
        resolve({ proc: p, info: JSON.parse(String(d).trim().split('\n')[0]) });
      } catch (e) {
        reject(e);
      }
    });
    p.once('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
}

function tools(url, dir) {
  const out = (name) => path.join(dir, name);
  const segirtRun = (name, extra) => ({ exe: segirt, args: [url, out(name), ...extra, ...(prewarm ? ['--prewarm'] : [])], file: out(name) });
  const ariaRun = (name, x) => ({
    exe: aria2,
    args: ['--allow-overwrite=true', '--auto-file-renaming=false', '--console-log-level=warn', '--summary-interval=0', '--download-result=hide', '-d', dir, '-o', name, `-x${x}`, `-s${x}`, '-k1M', '--min-split-size=1M', url],
    file: out(name)
  });
  return [
    { scenario: 'single stream', tool: `${label} (1 connection)`, ...segirtRun('s1.bin', ['--threads', '1', '--no-grow']) },
    { scenario: 'single stream', tool: 'aria2 1.37 (-x1 -s1)', ...ariaRun('a1.bin', 1) },
    { scenario: 'parallel, default', tool: `${label} (default: 8, fast start, grow)`, ...segirtRun('s8.bin', []) },
    { scenario: 'parallel, 16 fixed', tool: `${label} (16 fixed)`, ...segirtRun('s16.bin', ['--threads', '16', '--no-grow']) },
    { scenario: 'parallel, 16 fixed', tool: 'aria2 1.37 (-x16 -s16 -k1M)', ...ariaRun('a16.bin', 16) },
    // --ab: the same Segirt build with closed ranges only, i.e. the engine before segment takeover.
    ...(ab
      ? [
          { scenario: 'parallel, default', tool: `${label} closed ranges (before takeover)`, ...segirtRun('c8.bin', ['--closed-ranges']) },
          { scenario: 'parallel, 16 fixed', tool: `${label} 16 fixed, closed ranges (before takeover)`, ...segirtRun('c16.bin', ['--threads', '16', '--no-grow', '--closed-ranges']) }
        ]
      : [])
  ];
}

function median(xs) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return NaN;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

async function main() {
  let server = null;
  let url = internet;
  let expect = null;
  if (!internet) {
    server = await startServer();
    url = `http://127.0.0.1:${server.info.port}/file.bin`;
    expect = server.info.sha256;
  }
  const machine = { os: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length, ramGiB: Math.round(os.totalmem() / 2 ** 30) };
  const results = [];
  try {
    for (let rep = 1; rep <= repeats; rep++) {
      for (const t of tools(url, work)) {
        if (pauseS > 0) await new Promise((r) => setTimeout(r, pauseS * 1000));
        try {
          fs.rmSync(t.file, { force: true });
          fs.rmSync(t.file + '.part', { force: true });
          fs.rmSync(t.file + '.aria2', { force: true });
        } catch {}
        if (server) await http(`http://127.0.0.1:${server.info.port}/stats/reset`, 'POST');
        const m = measure(t.exe, t.args);
        const served = server ? await http(`http://127.0.0.1:${server.info.port}/stats`) : null;
        let engine = null;
        try {
          engine = JSON.parse(m.stdout.trim().split(/\r?\n/).pop());
        } catch {}
        const ok = m.exit === 0 && fs.existsSync(t.file);
        const size = ok ? fs.statSync(t.file).size : 0;
        const hash = ok ? sha256(t.file) : null;
        if (!expect && hash && rep === 1 && t.tool.includes('1 connection')) expect = hash;
        const row = {
          rep,
          scenario: t.scenario,
          tool: t.tool,
          ok,
          wall_s: m.wall_ms / 1000,
          avg_mib_s: size / 2 ** 20 / (m.wall_ms / 1000),
          first_byte_ms: engine?.first_byte_ms ?? null,
          cpu_s: m.cpu_ms / 1000,
          written_mib: m.write_bytes / 2 ** 20,
          served_mib: served ? served.bytes / 2 ** 20 : null,
          requests: served ? served.requests : null,
          max_parallel: served ? served.max_parallel : null,
          refused: served ? served.refused : null,
          peak_connections: engine?.peak_connections ?? null,
          sha256_ok: expect ? hash === expect : null,
          error: ok ? null : (m.stderr || m.stdout).slice(-400)
        };
        results.push(row);
        console.log(JSON.stringify(row));
        fs.rmSync(t.file, { force: true });
      }
    }
  } finally {
    server?.proc.kill();
    fs.rmSync(work, { recursive: true, force: true });
  }
  const groups = new Map();
  for (const r of results) {
    const k = `${r.scenario}|${r.tool}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const summary = [...groups.values()].map((rs) => ({
    scenario: rs[0].scenario,
    tool: rs[0].tool,
    runs: rs.length,
    all_ok: rs.every((r) => r.ok && r.sha256_ok !== false),
    wall_s: median(rs.map((r) => r.wall_s)),
    avg_mib_s: median(rs.map((r) => r.avg_mib_s)),
    first_byte_ms: median(rs.map((r) => r.first_byte_ms ?? NaN)),
    cpu_s: median(rs.map((r) => r.cpu_s)),
    written_mib: median(rs.map((r) => r.written_mib)),
    served_mib: median(rs.map((r) => r.served_mib ?? NaN)),
    requests: median(rs.map((r) => r.requests ?? NaN)),
    max_parallel: median(rs.map((r) => r.max_parallel ?? NaN)),
    refused: median(rs.map((r) => r.refused ?? NaN))
  }));
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ when: new Date().toISOString(), machine, source: internet ? { url } : { url, sizeMib, rateKibPerConnection: rateKib, latencyMs, reqRate, reqBurst, lineKib }, repeats, summary, results }, null, 2));
  console.log('\nsummary (medians):');
  console.table(summary.map((s) => ({ ...s, wall_s: +s.wall_s.toFixed(2), avg_mib_s: +s.avg_mib_s.toFixed(1), first_byte_ms: +s.first_byte_ms.toFixed(0), cpu_s: +s.cpu_s.toFixed(2), written_mib: +s.written_mib.toFixed(0), served_mib: +s.served_mib.toFixed(0) })));
  console.log(`written to ${outFile}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
