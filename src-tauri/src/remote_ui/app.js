(() => {
  const $ = (id) => document.getElementById(id);
  let token = sessionStorage.getItem('segirt-remote') || '';

  // A paired device signs its requests: its secret came in the QR code's #fragment, which
  // the browser never sends, and it never crosses the network afterwards either. The page
  // runs over plain HTTP, where crypto.subtle is missing, so SHA-256 and HMAC are here.
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  function sha256(bytes) {
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const len = bytes.length;
    const total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total);
    m.set(bytes);
    m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor((len * 8) / 0x100000000));
    dv.setUint32(total - 4, (len * 8) >>> 0);
    const w = new Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < total; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    const out = new Uint8Array(32);
    const view = new DataView(out.buffer);
    H.forEach((v, i) => view.setUint32(i * 4, v >>> 0));
    return out;
  }
  const utf8 = (text) => new TextEncoder().encode(text);
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  function hmac(key, message) {
    let k = utf8(key);
    if (k.length > 64) k = sha256(k);
    const pad = (x) => { const p = new Uint8Array(64).fill(x); k.forEach((b, i) => (p[i] ^= b)); return p; };
    const join = (a, b) => { const r = new Uint8Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
    return sha256(join(pad(0x5c), sha256(join(pad(0x36), utf8(message)))));
  }
  const DEVICE_KEY = 'segirt-device';
  let device = null;
  try { device = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null'); } catch (_) { device = null; }
  const pairing = /^#pair=([0-9a-f]{16})\.([0-9a-f]{64})$/.exec(location.hash);
  if (pairing) {
    device = { id: pairing[1], secret: pairing[2] };
    try { localStorage.setItem(DEVICE_KEY, JSON.stringify(device)); } catch (_) {}
    history.replaceState(null, '', location.pathname);
  }
  function signedHeaders(method, path, bodyText) {
    const time = String(Date.now());
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const text = [method, path, time, nonce, hex(sha256(utf8(bodyText)))].join('\n');
    return {
      'X-Segirt-Device': device.id,
      'X-Segirt-Time': time,
      'X-Segirt-Nonce': nonce,
      'X-Segirt-Sig': hex(hmac(device.secret, text)),
    };
  }
  function forgetDevice() {
    device = null;
    try { localStorage.removeItem(DEVICE_KEY); } catch (_) {}
  }
  let state = null;
  let filter = 'all';
  let query = '';
  const selected = new Set();
  let timer = null;
  let busy = false;

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const size = (n) => {
    if (n == null) return '?';
    let v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(i ? 1 : 0)} ${units[i]}`;
  };
  const speed = (n) => (n ? `${size(n)}/s` : '0 KB/s');
  const eta = (s) => {
    if (s == null) return '';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}h ${m}m` : m ? `${m}m ${r}s` : `${r}s`;
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  async function api(path, body) {
    const method = body === undefined ? 'GET' : 'POST';
    const bodyText = body === undefined ? '' : JSON.stringify(body);
    const headers = { 'Content-Type': 'application/json' };
    if (device && path !== '/api/login') Object.assign(headers, signedHeaders(method, path, bodyText));
    else headers.Authorization = `Bearer ${token}`;
    const res = await fetch(path, { method, headers, body: body === undefined ? undefined : bodyText });
    if (res.status === 401 && path !== '/api/login') {
      const why = await res.json().catch(() => ({}));
      if (why.device && /not paired/.test(why.error || '')) {
        forgetDevice();
        showLogin('This device was removed in Segirt. Pair it again from Settings → Remote control.');
      } else if (why.device) {
        toast(why.error || 'Signature refused');
      } else {
        showLogin();
      }
      throw new Error(why.error || 'Log in again');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function showLogin(message) {
    $('loginError').textContent = message || '';
    token = '';
    sessionStorage.removeItem('segirt-remote');
    clearInterval(timer);
    timer = null;
    $('app').classList.add('hidden');
    $('login').classList.remove('hidden');
    $('password').focus();
  }

  function showApp() {
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    refresh();
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) refresh(); }, 1500);
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginError').textContent = '';
    try {
      const r = await api('/api/login', { password: $('password').value });
      token = r.token;
      sessionStorage.setItem('segirt-remote', token);
      $('password').value = '';
      showApp();
    } catch (err) {
      $('loginError').textContent = err.message;
    }
  });

  $('logout').addEventListener('click', async () => {
    try { await api('/api/logout', {}); } catch (_) {}
    // A paired device forgets its secret; Segirt still lists it until it is removed there.
    forgetDevice();
    showLogin();
  });

  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      state = await api('/api/state');
      render();
    } catch (_) {
    } finally {
      busy = false;
    }
  }

  const TABS = [
    ['all', 'All'], ['active', 'Downloading'], ['queued', 'Waiting'], ['paused', 'Paused'], ['completed', 'Finished'], ['failed', 'Failed'],
  ];

  function render() {
    if (!state) return;
    $('version').textContent = `Segirt ${state.version}`;
    $('sSpeed').textContent = speed(state.speed);
    $('sActive').textContent = state.active;
    $('sQueued').textContent = state.queued;
    if (document.activeElement !== $('limit')) $('limit').value = state.limitKb;
    $('addCard').classList.toggle('hidden', !state.canAdd);
    document.querySelectorAll('[data-bulk="remove"],[data-bulk="delete"]').forEach((b) => b.classList.toggle('hidden', !state.canDelete));

    const counts = { all: state.downloads.length };
    for (const d of state.downloads) counts[d.status] = (counts[d.status] || 0) + 1;
    $('tabs').innerHTML = TABS.map(([id, label]) => `<button class="tab ${filter === id ? 'on' : ''}" data-tab="${id}">${label}<b>${counts[id] || 0}</b></button>`).join('');

    const q = query.toLowerCase();
    const shown = state.downloads.filter((d) => (filter === 'all' || d.status === filter) && (!q || d.name.toLowerCase().includes(q) || (d.host || '').includes(q)));
    for (const id of [...selected]) if (!state.downloads.some((d) => d.id === id)) selected.delete(id);

    if (!shown.length) {
      $('list').innerHTML = `<div class="empty">${state.downloads.length ? 'Nothing here.' : 'No downloads yet.'}</div>`;
    } else {
      $('list').innerHTML = shown.map((d) => {
        const pct = d.total ? Math.min(100, (d.downloaded / d.total) * 100) : d.status === 'completed' ? 100 : 0;
        const meta = [
          `<span class="badge b-${d.status}">${esc(d.phase && d.status === 'active' ? d.phase : d.status)}</span>`,
          d.total ? `<span>${size(d.downloaded)} / ${size(d.total)} (${pct.toFixed(0)}%)</span>` : `<span>${size(d.downloaded)}</span>`,
          d.status === 'active' ? `<span>${speed(d.speed)}</span>` : '',
          d.status === 'active' && d.eta != null ? `<span>${eta(d.eta)} left</span>` : '',
          d.status === 'active' && d.connections ? `<span class="hide-sm">${d.connections} connections</span>` : '',
          d.host ? `<span class="hide-sm">${esc(d.host)}</span>` : '',
        ].join('');
        const canPause = d.status === 'active' || d.status === 'queued';
        const canResume = d.status === 'paused' || d.status === 'failed';
        return `<div class="item st-${d.status} ${selected.has(d.id) ? 'sel' : ''}">
          <input type="checkbox" data-sel="${esc(d.id)}" ${selected.has(d.id) ? 'checked' : ''}>
          <div style="min-width:0">
            <div class="name" title="${esc(d.name)}">${esc(d.name)}</div>
            <div class="meta">${meta}</div>
            ${d.status === 'failed' && d.error ? `<div class="meta" style="color:var(--bad)">${esc(d.error).slice(0, 220)}</div>` : ''}
            <div class="prog"><i style="width:${pct}%"></i></div>
          </div>
          <div class="acts">
            ${canPause ? `<button class="btn small" data-act="pause" data-id="${esc(d.id)}">Pause</button>` : ''}
            ${canResume ? `<button class="btn small" data-act="resume" data-id="${esc(d.id)}">${d.status === 'failed' ? 'Retry' : 'Resume'}</button>` : ''}
            ${state.canDelete ? `<button class="btn small danger" data-act="remove" data-id="${esc(d.id)}">Remove</button>` : ''}
          </div>
        </div>`;
      }).join('');
    }
    $('selbar').classList.toggle('hidden', selected.size === 0);
    $('selCount').textContent = `${selected.size} selected`;
  }

  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    filter = b.dataset.tab;
    render();
  });
  $('search').addEventListener('input', (e) => { query = e.target.value.trim(); render(); });

  $('list').addEventListener('change', (e) => {
    const id = e.target.dataset.sel;
    if (!id) return;
    if (e.target.checked) selected.add(id); else selected.delete(id);
    render();
  });

  async function act(action, ids) {
    if ((action === 'remove' || action === 'delete') && !confirm(action === 'delete'
      ? `Remove ${ids.length} download(s) and delete their files from the computer?`
      : `Remove ${ids.length} download(s) from the list? The files stay on the computer.`)) return;
    try {
      const r = await api('/api/action', { ids, action });
      if (r.errors && r.errors.length) toast(r.errors[0]);
      if (action === 'remove' || action === 'delete') ids.forEach((id) => selected.delete(id));
      refresh();
    } catch (err) {
      toast(err.message);
    }
  }

  $('list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) act(b.dataset.act, [b.dataset.id]);
  });
  document.querySelectorAll('[data-bulk]').forEach((b) => b.addEventListener('click', () => act(b.dataset.bulk, [...selected])));
  $('selClear').addEventListener('click', () => { selected.clear(); render(); });

  $('pauseAll').addEventListener('click', async () => { try { await api('/api/all', { action: 'pause' }); refresh(); } catch (err) { toast(err.message); } });
  $('resumeAll').addEventListener('click', async () => { try { await api('/api/all', { action: 'resume' }); refresh(); } catch (err) { toast(err.message); } });

  $('setLimit').addEventListener('click', async () => {
    const kb = Math.max(0, Math.round(Number($('limit').value) || 0));
    try {
      const r = await api('/api/limit', { kb });
      toast(r.limitKb ? `Speed limit set to ${r.limitKb} KB/s` : 'Speed limit removed');
      refresh();
    } catch (err) {
      toast(err.message);
    }
  });

  $('addBtn').addEventListener('click', async () => {
    const links = $('links').value.trim();
    if (!links) return;
    $('addBtn').disabled = true;
    $('addMsg').textContent = '';
    try {
      const r = await api('/api/add', { links, paused: $('addPaused').checked });
      $('links').value = r.failed.length ? r.failed.map((f) => f.url).join('\n') : '';
      if (r.failed.length) $('addMsg').textContent = `${r.failed.length} could not be added: ${r.failed[0].error}`;
      toast(`${r.added} download(s) added`);
      refresh();
    } catch (err) {
      $('addMsg').textContent = err.message;
    } finally {
      $('addBtn').disabled = false;
    }
  });

  if (token || device) showApp(); else showLogin();
})();
