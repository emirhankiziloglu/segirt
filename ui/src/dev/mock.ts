/*
 * Development-only stand-in for the Tauri backend, so the UI can be reviewed in a
 * normal browser (`npm --prefix ui run dev`, then open http://localhost:5173/?mock).
 * It is never bundled: main.tsx imports it only when import.meta.env.DEV is true
 * and the page runs outside Tauri.
 */
import type { Download, RemoteDevice, Settings } from '../types';
// Real backend defaults (regenerate with the ignored test settings::segirt_defaults::dump_default_settings).
import defaults from './default-settings.json';

const now = Date.now();
const MB = 1024 * 1024;
let remoteDevices: RemoteDevice[] = [{ id: 'a1b2c3d4e5f60718', name: 'iPhone (Safari)', created: now - 3 * 86400_000, lastSeen: now - 120_000, used: true }];

function dl(p: Partial<Download> & Pick<Download, 'id' | 'name' | 'status' | 'category'>): Download {
  return {
    kind: 'http',
    url: `https://files.example.com/${encodeURIComponent(p.name)}`,
    dir: 'C:\\Users\\Emir\\Downloads\\Segirt',
    total: 100 * MB,
    downloaded: 0,
    threads: 8,
    resumable: true,
    segments: [],
    createdAt: now - 3600_000,
    completedAt: null,
    error: null,
    referrer: null,
    speedLimit: 0,
    queueOrder: 0,
    queuePos: null,
    priority: 0,
    media: null,
    torrent: null,
    sha256Expected: null,
    sha256Actual: null,
    hashState: 'none',
    scanState: '',
    speed: 0,
    eta: null,
    connections: 0,
    uploadSpeed: 0,
    peers: 0,
    seeding: false,
    phase: null,
    itemIndex: null,
    itemCount: null,
    toolName: null,
    toolDownloaded: 0,
    toolTotal: null,
    ...p
  } as Download;
}

const downloads: Download[] = [
  dl({ id: '1', name: 'ubuntu-24.04.2-desktop-amd64.iso', category: 'archives', status: 'active', total: 6114 * MB, downloaded: 2380 * MB, speed: 18.4 * MB, eta: 205, connections: 8, phase: 'downloading', segments: Array.from({ length: 8 }, (_, i) => ({ start: i * 764 * MB, end: (i + 1) * 764 * MB, pos: i * 764 * MB + (250 + i * 40) * MB })) }),
  dl({ id: '2', name: 'Yıllık Faaliyet Raporu 2026 - Çalışma Taslağı (Son Sürüm).pdf', category: 'documents', status: 'active', total: 48 * MB, downloaded: 41 * MB, speed: 2.1 * MB, eta: 4, connections: 4, phase: 'downloading' }),
  dl({ id: '3', name: 'VSCodeUserSetup-x64-1.104.exe', category: 'programs', status: 'queued', queuePos: 1, total: 112 * MB, priority: 1 }),
  dl({ id: '4', name: 'konferans-kaydi-istanbul.mp4', category: 'video', status: 'queued', queuePos: 2, total: 1450 * MB }),
  dl({ id: '5', name: 'podcast-bolum-42.mp3', category: 'music', status: 'paused', total: 86 * MB, downloaded: 30 * MB }),
  dl({ id: '6', name: 'dataset-2026-q3.zip', category: 'archives', status: 'failed', total: 2200 * MB, downloaded: 900 * MB, error: 'Sunucu dosyanın değiştiğini bildirdi (ETag farklı); indirme baştan başlatılmalı' }),
  dl({ id: '6b', name: 'kurulum-paketi-v4.zip', category: 'archives', status: 'failed', total: 1400 * MB, downloaded: 1010 * MB, linkExpired: true, referrer: 'https://files.example.com/paket/v4', error: 'the download link has expired. Start the download again on the page it came from: Segirt continues it from where it stopped' }),
  dl({ id: '7', name: 'manzara-fotograflari.zip', category: 'archives', status: 'completed', total: 340 * MB, downloaded: 340 * MB, completedAt: now - 600_000 }),
  dl({ id: '8', name: 'logo-taslak.png', category: 'images', status: 'completed', total: 2.4 * MB, downloaded: 2.4 * MB, completedAt: now - 7200_000 }),
  dl({ id: '9', name: 'sozlesme.docx', category: 'documents', status: 'completed', total: 0.3 * MB, downloaded: 0.3 * MB, completedAt: now - 86400_000 }),
  dl({
    id: '10',
    name: 'Big Buck Bunny 1080p',
    kind: 'torrent',
    category: 'video',
    status: 'active',
    total: 920 * MB,
    downloaded: 310 * MB,
    speed: 6.2 * MB,
    uploadSpeed: 0.8 * MB,
    peers: 14,
    eta: 98,
    url: 'magnet:?xt=urn:btih:dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c',
    torrent: { infoHash: 'dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c', source: 'magnet:?xt=urn:btih:dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c', torrentFile: null, onlyFiles: null, files: [], uploaded: 120 * MB, trackers: [], userPaused: false }
  }),
  dl({ id: '11', name: 'Türkçe ders videosu', kind: 'media', category: 'video', status: 'active', total: 210 * MB, downloaded: 80 * MB, speed: 3 * MB, eta: 40, url: 'https://www.youtube.com/watch?v=abc', media: { quality: 'best', playlist: false, thumbnail: null, files: ['C:\Users\Emir\Downloads\Segirt\ders.mp4'] } })
];

let settings = {
  ...defaults,
  language: 'tr',
  theme: 'system',
  downloadDir: 'C:\\Users\\Emir\\Downloads\\Segirt',
  organizeByCategory: true,
  categoryFolders: {},
  categoryExtensions: {},
  customCategories: [],
  closeToTray: true,
  startMinimized: false,
  launchAtStartup: false,
  notifications: true,
  downloadNotices: true,
  soundOnComplete: false,
  threads: 8,
  autoConnections: true,
  fastStartBigFiles: true,
  replaceSlowConnections: true,
  retries: 6,
  speedLimit: 0,
  siteLimits: [{ host: 'cdn.example.org', maxConnections: 2, speedKb: 0, enabled: true }],
  maxConcurrent: 4,
  sequential: false,
  quickSmallFiles: true,
  autoRetryMinutes: 0,
  autoRetryMax: 3,
  resumeOnStartup: true,
  schedulerEnabled: false,
  schedulerStart: '02:00',
  schedulerStopEnabled: false,
  schedulerStop: '07:00',
  schedulerDays: [0, 1, 2, 3, 4, 5, 6],
  schedulerScope: 'later',
  whenDone: 'nothing',
  preventSleep: true,
  bridgeEnabled: true,
  bridgePort: 6871,
  confirmBrowserDownloads: true,
  bridgeRequirePairing: true,
  trustedExtensions: ['chrome-extension://afjdfgobmpjmokondhhiekhkpnniidfa'],
  extensionSetupDone: true,
  askBeforeStartingPrograms: true,
  deleteFilesByDefault: false
} as unknown as Settings;

import trIni from '../../../lang/tr.ini?raw';

/** Same rules as src-tauri/src/i18n.rs: "English=Türkçe", "\=" escapes "=". */
function parseIni(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^((?:[^=\\]|\\.)+)=(.*)$/.exec(line);
    if (!m || line.startsWith('[') || line.startsWith(';')) continue;
    const un = (v: string) => v.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
    out[un(m[1])] = un(m[2]);
  }
  return out;
}

const TR = parseIni(trIni);

const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
  get_bootstrap: () => ({ settings, downloads, version: '1.1.0', platform: 'windows', arch: 'x86_64', dataDir: '', toolsDir: '' }),
  get_downloads: () => downloads.map((d) => ({ ...d, browser: new URLSearchParams(location.search).get('browser') ?? undefined })),
  get_settings: () => settings,
  save_settings: (a) => (settings = a.settings as Settings),
  language_strings: () => TR,
  bridge_status: () => ({ running: true, port: 6871, error: null }),
  power_status: () => null,
  get_global_stats: () => ({ downloadSpeed: 20.5 * MB, uploadSpeed: 0, active: 2, queued: 2, torrent: null, altSpeed: false, monthBytes: 41.3e9, metered: /[?&]metered/.test(location.search), share: { limit: 6.2 * MB, upLimit: 0.4 * MB, baseMs: 18, nowMs: 31, activities: [{ kind: 'call', app: 'Discord', need: 256 * 1024 }, { kind: 'video', app: 'YouTube 1080p', need: 750_000 }], game: null } }),
  take_pending: () => [],
  browser_list: () => [
    { id: 'chrome', name: 'Google Chrome', engine: 'chromium', path: '', extensionsPage: 'chrome://extensions' },
    { id: 'edge', name: 'Microsoft Edge', engine: 'chromium', path: '', extensionsPage: 'edge://extensions' },
    { id: 'firefox', name: 'Mozilla Firefox', engine: 'firefox', path: '', extensionsPage: 'about:debugging' }
  ],
  probe_url: () => ({ kind: 'http', url: '', filename: 'ornek-dosya.zip', total: 734 * MB, resumable: true, service: null, contentType: 'application/zip', sha256: null, sha256Source: null, error: null }),
  share_to_phone: () => ({ url: 'http://192.168.1.20:52114/4f1c0b9e2a7d4c11b0e5a3f68d2c9e17/ubuntu-24.04.iso', name: 'ubuntu-24.04.iso', size: 734 * MB, expiresAt: Date.now() + 15 * 60_000, qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM9 9h3v3H9zM15 15h3v3h-3z"/></svg>' }),
  stop_phone_share: () => null,
  media_probe: () => ({ title: 'Türkçe ders videosu – Bölüm 3', thumbnail: null, duration: 1260, uploader: 'Örnek Kanal', site: 'YouTube', heights: [360, 720, 1080], isPlaylist: false, entries: null, filesize: 210 * MB, sizes: {} }),
  torrent_inspect: () => ({
    infoHash: 'dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c',
    name: 'Big Buck Bunny 1080p',
    total: 920 * MB,
    files: [
      { name: 'Big Buck Bunny 1080p/bbb.mkv', length: 900 * MB, included: true },
      { name: 'Big Buck Bunny 1080p/subtitles.srt', length: 0.1 * MB, included: true },
      { name: 'Big Buck Bunny 1080p/setup.exe', length: 19 * MB, included: true }
    ],
    trackers: [],
    private: false,
    pieceLength: 262144,
    comment: null
  }),
  find_duplicate: () => null,
  // Remote control pairing: one phone already paired, a new code waits until "scanned" (?scanned).
  remote_status: () => ({ running: true, port: 6880, addresses: ['http://192.168.1.20:6880', 'http://127.0.0.1:6880'], error: null }),
  remote_devices: () => remoteDevices,
  remote_pair: () => {
    const id = Math.random().toString(16).slice(2, 18).padEnd(16, '0');
    remoteDevices.push({ id, name: 'New device', created: Date.now(), lastSeen: null, used: /[?&]scanned/.test(location.search) });
    return { id, url: `http://192.168.1.20:6880/#pair=${id}.secret`, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM9 9h3v3H9zM15 15h3v3h-3z"/></svg>' };
  },
  remote_revoke: (a) => {
    remoteDevices = remoteDevices.filter((d) => d.id !== a.id);
    return true;
  },
  add_download: () => 'new',
  // Download windows: ?browser=chrome|edge|firefox|brave|opera|operagx and ?progress=<id> pick what to show.
  ask_request: () => {
    const q = new URLSearchParams(location.search);
    if (q.get('progress')) return null;
    return [{ url: 'https://files.example.com/raporlar/yillik-rapor-2026.pdf', filename: 'yillik-rapor-2026.pdf', total: 24.6 * MB, kind: 'auto', browser: q.get('browser') ?? 'chrome' }, settings];
  },
  ask_progress: () => {
    const q = new URLSearchParams(location.search);
    return q.get('progress') ? [q.get('progress'), settings] : null;
  },
  ask_started: () => null,
  default_browser: () => 'edge',
  notice_list: () =>
    new URLSearchParams(location.search).get('notice')
      ? [
          { id: 1, kind: 'done', title: 'Download complete', body: 'manzara-fotograflari.zip', download: '7', tone: 'ok' },
          { id: 2, kind: 'started', title: 'Download started', body: 'ubuntu-24.04.2-desktop-amd64.iso', download: '1', tone: 'accent' }
        ]
      : [],
  // A small fake site for the site grabber: /docs/ links to two levels of pages, files and another site.
  scan_page: (a) => {
    const url = String(a.url);
    const u = new URL(url);
    const level = (u.pathname.match(/\/p\d/g) ?? []).length;
    const links = [
      { url: `${u.origin}${u.pathname.replace(/\/?$/, '/')}a${level}.zip`, tag: 'a', text: 'zip' },
      { url: `${u.origin}${u.pathname.replace(/\/?$/, '/')}b${level}.pdf`, tag: 'a', text: 'pdf' },
      { url: `${u.origin}/style.css`, tag: 'link', text: null },
      { url: 'https://other.example.org/elsewhere.html', tag: 'a', text: 'other site' },
      ...(level < 3 ? [1, 2].map((n) => ({ url: `${u.origin}${u.pathname.replace(/\/?$/, '/')}p${n}/index.html`, tag: 'a', text: 'page' })) : [])
    ];
    return { url, title: 'Mock site', isFile: false, contentType: 'text/html', links };
  },
  download_history: () => {
    const now = Date.now();
    const H = 3_600_000;
    const D = 24 * H;
    const dl = 'C:\\Users\\Emir\\Downloads';
    const item = (id: string, name: string, sub: string, host: string, page: string, category: string, size: number, ago: number, kind = 'http') => ({
      id, name, url: `https://${host}/files/${encodeURIComponent(name)}`, size, kind, host, dir: `${dl}${sub}`, at: now - ago, page, category, path: `${dl}${sub}\\${name}`
    });
    return [
      item('l1', 'Kuzey Yıldızı - 1. Bölüm.mp4', '\\Video', 'youtube.com', 'https://www.youtube.com/watch?v=abc', 'video', 812 * MB, 2 * H, 'media'),
      item('l2', 'e-Fatura Kasım 2026.pdf', '\\Belgeler', 'turkiye.gov.tr', 'https://www.turkiye.gov.tr/fatura', 'documents', 184_000, 5 * H),
      item('l3', 'VSCodeUserSetup-x64-1.107.exe', '\\Programlar', 'code.visualstudio.com', 'https://code.visualstudio.com/download', 'programs', 98 * MB, D + 3 * H),
      item('l4', 'Tarkan - Kuzu Kuzu.m4a', '\\Müzik', 'youtube.com', 'https://www.youtube.com/watch?v=xyz', 'music', 6 * MB, D + 9 * H, 'media'),
      item('l5', 'ubuntu-26.04-desktop-amd64.iso', '\\Arşivler', 'ubuntu.com', 'https://ubuntu.com/download/desktop', 'archives', 6200 * MB, 3 * D),
      item('l6', 'tatil-fotograflari.zip', '\\Arşivler', 'drive.google.com', '', 'archives', 420 * MB, 4 * D),
      item('l7', 'Sunum - Q4 planı.pptx', '\\Belgeler', 'teams.microsoft.com', '', 'documents', 12 * MB, 12 * D),
      item('l8', 'manzara-4k.jpg', '\\Resimler', 'unsplash.com', 'https://unsplash.com/photos/manzara', 'images', 9 * MB, 40 * D),
      item('l9', 'Steam Kurulum.exe', '\\Programlar', 'store.steampowered.com', 'https://store.steampowered.com/about/', 'programs', 2 * MB, 70 * D)
    ];
  },
  library_check: (a) =>
    (a.ids as string[]).map((id) => ({
      id,
      state: id === 'l7' ? 'missing' : id === 'l2' ? 'moved' : 'here',
      path: id === 'l2' ? 'C:\\Users\\Emir\\Documents\\Faturalar\\e-Fatura Kasım 2026.pdf' : ''
    })),
  library_cleanup: () => [
    { id: 'l5', name: 'ubuntu-26.04-desktop-amd64.iso', path: 'C:\\Users\\Emir\\Downloads\\Arşivler\\ubuntu-26.04-desktop-amd64.iso', size: 6200 * MB, at: Date.now() - 120 * 86_400_000, reason: 'old', detail: '' },
    { id: 'l3', name: 'VSCodeUserSetup-x64-1.107.exe', path: 'C:\\Users\\Emir\\Downloads\\Programlar\\VSCodeUserSetup-x64-1.107.exe', size: 98 * MB, at: Date.now() - 2 * 86_400_000, reason: 'installed', detail: 'Microsoft Visual Studio Code (User)' },
    { id: 'l9', name: 'Steam Kurulum.exe', path: 'C:\\Users\\Emir\\Downloads\\Programlar\\Steam Kurulum.exe', size: 2 * MB, at: Date.now() - 70 * 86_400_000, reason: 'installed', detail: 'Steam' },
    { id: 'l6', name: 'tatil-fotograflari.zip', path: 'C:\\Users\\Emir\\Downloads\\Arşivler\\tatil-fotograflari.zip', size: 420 * MB, at: Date.now() - 4 * 86_400_000, reason: 'extracted', detail: 'C:\\Users\\Emir\\Downloads\\Arşivler\\tatil-fotograflari' }
  ],
  library_rule_hints: () => [{ key: 'host:turkiye.gov.tr', field: 'host', pattern: 'turkiye.gov.tr', target: 'C:\\Users\\Emir\\Documents\\Faturalar', count: 3 }],
  library_trash: (a) => (a.ids as string[]).length,
  auto_backups: () => ['C:/Users/Emir/AppData/Roaming/com.segirt.downloadmanager/backups', []],
  disk_space: () => ({ free: 182 * 1024 * MB, total: 953 * 1024 * MB })
};

// Commands that return a list in the real backend: the mock answers [] instead of null.
const LISTS = new Set(['captcha_list', 'discover_feeds', 'dns_presets', 'dns_test', 'download_history', 'network_adapters', 'notice_list', 'podcast_search', 'public_trackers', 'rss_feeds']);

export async function installMock() {
  const internals = {
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      const h = handlers[cmd];
      if (h) return structuredClone(h(args ?? {}));
      if (cmd.startsWith('plugin:event|')) return 0;
      if (LISTS.has(cmd)) return [];
      console.info('[mock] unhandled', cmd, args);
      return null;
    },
    transformCallback: () => 0,
    unregisterCallback: () => {},
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } }
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
}
