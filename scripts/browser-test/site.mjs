// Local test site for the real-browser extension test (docs/segirt/TEST-REPORT.md).
//
//   node scripts/browser-test/site.mjs [--port 8660] [--log browser-test.jsonl] [--rate 8]
//
// Open http://127.0.0.1:<port>/ in the browser that has the Segirt extension. Every
// request is written to the log as one JSON line, so the result of each case can be
// read afterwards: who fetched the file (the browser sends Sec-Fetch-* headers,
// Segirt's engine does not), with which Range, and whether a cookie came along.
import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const PORT = Number(arg('port', 8660));
const LOG = arg('log', 'browser-test.jsonl');
const RATE = Number(arg('rate', 8)) * 1024 * 1024; // bytes per second, per connection
const SECRET = randomBytes(16);
const MiB = 1024 * 1024;

const FILES = {
  'dogrudan-64mb.bin': { size: 64 * MiB, seed: 1 },
  'sag-tik-24mb.bin': { size: 24 * MiB, seed: 2 },
  'oturum-8mb.bin': { size: 8 * MiB, seed: 3 },
  'imzali-8mb.bin': { size: 8 * MiB, seed: 4 },
  'yonlendirilen-8mb.bin': { size: 8 * MiB, seed: 5 },
  'post-4mb.bin': { size: 4 * MiB, seed: 6 },
  'kapaliyken-16mb.bin': { size: 16 * MiB, seed: 7 },
  'istisna-4mb.bin': { size: 4 * MiB, seed: 8 }
};

const cache = new Map();
function content(name) {
  if (cache.has(name)) return cache.get(name);
  const { size, seed } = FILES[name];
  const buf = Buffer.allocUnsafe(size);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = 0; i < size; i += 4) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    buf.writeUInt32LE(x, i);
  }
  const entry = { buf, sha256: createHash('sha256').update(buf).digest('hex'), etag: `"segirt-${seed}-${size}"` };
  cache.set(name, entry);
  return entry;
}

function who(req) {
  const ua = req.headers['user-agent'] || '';
  const browser = Object.keys(req.headers).some((h) => h.startsWith('sec-fetch-'));
  const family = /Edg\//.test(ua) ? 'edge' : /Firefox\//.test(ua) ? 'firefox' : /Chrome\//.test(ua) ? 'chrome' : /Segirt\//.test(ua) ? 'segirt-ua' : 'other';
  return { by: browser ? 'browser' : 'app', family };
}

function log(req, status, bytes, started, extra = {}) {
  const line = {
    t: new Date().toISOString(),
    method: req.method,
    host: req.headers.host,
    path: req.url,
    ...who(req),
    range: req.headers.range || null,
    ifRange: req.headers['if-range'] || null,
    cookie: req.headers.cookie || null,
    authorization: req.headers.authorization ? 'present' : null,
    status,
    bytes,
    ms: Date.now() - started,
    ...extra
  };
  appendFileSync(LOG, JSON.stringify(line) + '\n');
  if (!req.url.startsWith('/favicon')) console.log(`${line.t.slice(11, 19)} ${line.by.padEnd(7)} ${line.family.padEnd(8)} ${req.method} ${req.headers.host}${req.url} ${status} ${line.range || ''} ${line.cookie ? 'cookie' : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendFile(req, res, name, started, { disposition = true } = {}) {
  const { buf, etag } = content(name);
  const total = buf.length;
  let start = 0;
  let end = total - 1;
  let status = 200;
  const range = req.headers.range;
  const ifRange = req.headers['if-range'];
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m && (!ifRange || ifRange === etag)) {
    if (m[1] === '') {
      start = Math.max(0, total - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== '') end = Math.min(total - 1, Number(m[2]));
    }
    if (start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return log(req, 416, 0, started);
    }
    status = 206;
  }
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': 'Sun, 06 Dec 2026 00:00:00 GMT',
    'Cache-Control': 'no-store'
  };
  if (disposition) headers['Content-Disposition'] = `attachment; filename="${name}"`;
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') {
    res.end();
    return log(req, status, 0, started);
  }
  let sent = 0;
  let pos = start;
  const chunk = 64 * 1024;
  let closed = false;
  res.on('close', () => (closed = true));
  const t0 = Date.now();
  while (pos <= end && !closed) {
    const next = Math.min(end + 1, pos + chunk);
    if (!res.write(buf.subarray(pos, next))) await new Promise((r) => res.once('drain', r));
    sent += next - pos;
    pos = next;
    const due = (sent / RATE) * 1000 - (Date.now() - t0);
    if (due > 5) await sleep(due);
  }
  res.end();
  log(req, status, sent, started, closed && pos <= end ? { aborted: true } : {});
}

function sign(name, exp) {
  return createHmac('sha256', SECRET).update(`${name}|${exp}`).digest('hex').slice(0, 32);
}

function cookieOf(req, name) {
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || '');
  return m ? m[1] : null;
}

function page(req) {
  const now = Math.floor(Date.now() / 1000);
  const fresh = now + 120;
  const stale = now - 60;
  const logged = cookieOf(req, 'segirt_test') === 'ok';
  const rows = Object.keys(FILES)
    .map((n) => `<tr><td><code>${n}</code></td><td>${(FILES[n].size / MiB).toFixed(0)} MiB</td><td><code>${content(n).sha256}</code></td></tr>`)
    .join('');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Segirt tarayıcı testi</title>
<style>
:root{color-scheme:light dark;--line:color-mix(in srgb,currentColor 15%,transparent)}
body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 6px}
.case{border-top:1px solid var(--line);padding:12px 0}.case b{display:inline-block;min-width:26px}
.exp{opacity:.75;font-size:14px;margin:4px 0 0 26px}
a,button{font:inherit}button{padding:4px 10px;cursor:pointer}
table{border-collapse:collapse;font-size:12px;margin-top:8px}td{border-top:1px solid var(--line);padding:4px 8px}
code{font-size:12px}.ok{color:#0F766E}.no{color:#B91C1C}
</style></head><body>
<h1>Segirt tarayıcı testi</h1>
<div>Yerel test sitesi. Her istek <code>${LOG}</code> dosyasına yazılıyor. Oturum çerezi: ${logged ? '<span class="ok">var</span>' : '<span class="no">yok</span>'}</div>

<h2>Devralma</h2>
<div class="case"><b>1</b><a href="/files/dogrudan-64mb.bin">dogrudan-64mb.bin (64 MiB) indir</a>
<div class="exp">Normal tıklayın. Beklenen: Segirt devralır, tarayıcının indirme listesinde kalmaz, dosya Segirt'te <i>Diğer</i> klasörüne iner. İlk seferde Segirt eşleştirme onayı ister.</div></div>
<div class="case"><b>2</b><a href="/files/sag-tik-24mb.bin" onclick="return false">sag-tik-24mb.bin (24 MiB)</a> (sol tık devre dışı)
<div class="exp">Sağ tıklayıp <b>Segirt ile indir</b> seçin. Beklenen: Segirt'e eklenir.</div></div>
<div class="case"><b>3</b>${logged ? 'Giriş yapıldı. ' : '<a href="/login">Önce giriş yapın (çerez koyar)</a>, sonra: '}<a href="/private/oturum-8mb.bin">oturum-8mb.bin (çerez ister)</a>
<div class="exp">Beklenen: Segirt çerezle indirir. Çerezsiz istek 403 alır.</div></div>
<div class="case"><b>4</b><a href="/signed/imzali-8mb.bin?exp=${fresh}&sig=${sign('imzali-8mb.bin', fresh)}">imzali-8mb.bin (2 dk geçerli imzalı bağlantı)</a> · <a href="/signed/imzali-8mb.bin?exp=${stale}&sig=${sign('imzali-8mb.bin', stale)}" download>süresi dolmuş bağlantı</a>
<div class="exp">İlki: Segirt indirir. Sayfa 2 dakikadan eskiyse önce yenileyin. İkincisi: sunucu 403 verir, Segirt almaz, tarayıcı kendi hatasını gösterir.</div></div>
<div class="case"><b>5</b><a href="/private-redirect/yonlendirilen-8mb.bin">yonlendirilen-8mb.bin (çerez ister, sonra <code>localhost</code>'a yönlendirir)</a>
<div class="exp">Önce 3'teki girişi yapın. Beklenen: dosya iner ve <code>localhost</code>'a giden isteklerde çerez <b>yoktur</b> (kayıtta görülür).</div></div>

<h2>Tarayıcıda kalması gerekenler</h2>
<div class="case"><b>6</b><form method="post" action="/post-download" style="display:inline"><input type="hidden" name="token" value="t1"><button>POST ile indir (post-4mb.bin)</button></form>
<div class="exp">Sunucu dosyayı yalnızca POST'a verir, GET'e 405 döner. Beklenen: Segirt alamaz, tarayıcı indirmeyi kendisi tamamlar.</div></div>
<div class="case"><b>7</b><button id="blob">blob: dosyası oluştur ve indir</button>
<div class="exp">Beklenen: Segirt karışmaz, tarayıcı indirir.</div></div>
<div class="case"><b>8</b><a href="/sayfa.html" download="sayfa.html">HTML sayfası (download özniteliğiyle)</a> · <a href="/files/yok.bin" download>olmayan dosya (404)</a>
<div class="exp">Beklenen: Segirt ikisini de tarayıcıya geri bırakır. HTML tarayıcıda iner, 404'te tarayıcı kendi hatasını gösterir.</div></div>

<h2>Uzantı ayarları</h2>
<div class="case"><b>9</b><a href="/files/istisna-4mb.bin">istisna-4mb.bin</a>
<div class="exp">Uzantı simgesine tıklayıp önce <b>Devralmayı duraklat</b> (15 dk) seçin ve tıklayın: tarayıcı indirmeli. Duraklatmayı kaldırın, <b>Bu siteden hiç devralma</b> deyin ve tekrar tıklayın: yine tarayıcı indirmeli. Sonra istisnayı uzantı ayarlarından silin.</div></div>
<div class="case"><b>10</b><a href="/files/kapaliyken-16mb.bin">kapaliyken-16mb.bin</a>
<div class="exp">Önce Segirt'i tepsi menüsünden <b>Segirt'ten çık</b> ile kapatın. Sonra tıklayın. Beklenen: uzantı Segirt'i başlatır ve dosya Segirt'te iner.</div></div>

<h2>Dosyalar</h2>
<table>${rows}</table>
<script>
document.getElementById('blob').onclick = () => {
  const data = new Uint8Array(1024 * 1024).map((_, i) => i % 251);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  a.download = 'blob-1mb.bin';
  a.click();
};
</script>
</body></html>`;
}

const handler = async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/') {
      const body = page(req);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return log(req, 200, body.length, started);
    }
    if (p === '/login') {
      res.writeHead(302, { 'Set-Cookie': 'segirt_test=ok; Path=/; SameSite=Lax', Location: '/' });
      res.end();
      return log(req, 302, 0, started);
    }
    if (p === '/sayfa.html') {
      const body = '<!doctype html><title>Sayfa</title><p>Bu bir HTML sayfasıdır, dosya değil.</p>';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(body);
      return log(req, 200, body.length, started);
    }
    if (p === '/post-download') {
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain' });
        res.end('POST gerekli');
        return log(req, 405, 0, started);
      }
      for await (const _ of req);
      return sendFile(req, res, 'post-4mb.bin', started);
    }
    let m;
    if ((m = /^\/files\/([^/]+)$/.exec(p)) && FILES[m[1]]) return sendFile(req, res, m[1], started);
    if ((m = /^\/private\/([^/]+)$/.exec(p)) && FILES[m[1]]) {
      if (cookieOf(req, 'segirt_test') !== 'ok') {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<p>Giriş gerekli</p>');
        return log(req, 403, 0, started);
      }
      return sendFile(req, res, m[1], started);
    }
    if ((m = /^\/private-redirect\/([^/]+)$/.exec(p)) && FILES[m[1]]) {
      if (cookieOf(req, 'segirt_test') !== 'ok') {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<p>Giriş gerekli</p>');
        return log(req, 403, 0, started);
      }
      res.writeHead(302, { Location: `http://localhost:${PORT}/files/${m[1]}` });
      res.end();
      return log(req, 302, 0, started);
    }
    if ((m = /^\/signed\/([^/]+)$/.exec(p)) && FILES[m[1]]) {
      const exp = Number(url.searchParams.get('exp'));
      const ok = url.searchParams.get('sig') === sign(m[1], exp) && exp > Date.now() / 1000;
      if (!ok) {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<p>Bağlantının süresi dolmuş</p>');
        return log(req, 403, 0, started, { signed: 'expired' });
      }
      return sendFile(req, res, m[1], started);
    }
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<p>Bulunamadı</p>');
    log(req, 404, 0, started);
  } catch (e) {
    if (!res.headersSent) res.writeHead(500);
    res.end();
    log(req, 500, 0, started, { error: String(e) });
  }
};

for (const n of Object.keys(FILES)) content(n);
// Loopback only (IPv4 and IPv6, so http://localhost works either way); nothing on the LAN.
createServer(handler).listen(PORT, '127.0.0.1', () => console.log(`Segirt browser test site: http://127.0.0.1:${PORT}/  log: ${LOG}`));
createServer(handler).listen(PORT, '::1').on('error', () => {});
