import { useSelector } from '../../../lib/useSelector';
import { api, errorText } from '../../../lib/api';
import { getState, toast } from '../../../lib/store';
import { t } from '../../../lib/i18n';
import type { BrowserCookie } from '../../../types';

export type LinkStatus = 'checking' | 'online' | 'offline' | 'unknown';
export type FileType = 'video' | 'audio' | 'archive' | 'document' | 'image' | 'program' | 'page' | 'web' | 'other';
export type Priority = 'normal' | 'high' | 'low';

export interface LinkOptions {
  note: string;
  extractPassword: string;
  autoExtract: boolean | null;
  loginUser: string;
  loginPassword: string;
  priority: Priority;
}

export interface GrabberPrefs {
  scanPages: boolean;
  scanSubpages: boolean;
  autoCheck: boolean;
  showOffline: boolean;
  sameSite: boolean;
  hiddenTypes: FileType[];
  optionsOpen: boolean;
  checkTypes: FileType[];
  parallel: number;
  pageTimeout: number;
  subpageLimit: number;
}

export interface GrabLink {
  id: number;
  url: string;
  name: string;
  size: number | null;
  status: LinkStatus;
  host: string;
  pkg: string;
  source: string;
  kind: string;
  referrer: string | null;
  cookies: BrowserCookie[];
  userAgent: string | null;
  error: string | null;
  tag?: string;
  text?: string | null;
  page?: string | null;
  opts?: LinkOptions | null;
}

interface NewItem {
  url: string;
  kind?: string;
  filename?: string | null;
  name?: string | null;
  referrer?: string | null;
  tag?: string;
  text?: string | null;
}

export interface GrabberState {
  links: GrabLink[];
  prefs: GrabberPrefs;
  scanning: number;
  scanned: number;
  checkTotal: number;
  checkDone: number;
  addOpen: boolean;
}

const STORE_KEY = 'mdm-linkgrabber';
const PREFS_KEY = 'mdm-linkgrabber-prefs';
export const DEFAULT_CHECK_TYPES: FileType[] = ['video', 'audio', 'archive', 'document', 'program', 'other'];
export const SPEED_DEFAULTS = { parallel: 8, pageTimeout: 25, subpageLimit: 25 };
const MAX_LINKS = 5000;

const TYPES: [FileType, RegExp][] = [
  ['archive', /\.(zip|rar|7z|tar|gz|tgz|bz2|xz|zst|iso|r\d{2}|\d{3})$/i],
  ['video', /\.(mp4|mkv|avi|mov|wmv|webm|flv|m4v|mpg|mpeg|ts|m2ts|3gp)$/i],
  ['audio', /\.(mp3|m4a|aac|flac|wav|ogg|opus|wma|alac|ape)$/i],
  ['image', /\.(jpe?g|png|gif|webp|bmp|svg|tiff?|heic|avif|ico)$/i],
  ['document', /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|txt|rtf|epub|mobi|azw3|csv|md)$/i],
  ['program', /\.(exe|msi|msix|apk|dmg|pkg|deb|rpm|appimage|bat|cmd|sh|jar)$/i],
  ['web', /\.(css|js|mjs|json|xml|rss|atom|woff2?|ttf|otf|eot|map|wasm|webmanifest)$/i],
  ['page', /\.(html?|xhtml|php\d?|aspx?|jsp|cgi|shtml|cfm)$/i]
];

export function extOf(name: string) {
  const m = name.match(/\.([a-z0-9]{1,8})$/i);
  return m ? m[1].toLowerCase() : '';
}

export function fileType(name: string, url?: string): FileType {
  for (const [type, re] of TYPES) if (re.test(name)) return type;
  if (url && !url.toLowerCase().startsWith('magnet:') && !extOf(name)) {
    try {
      const path = new URL(url).pathname;
      if (path.endsWith('/') || !extOf(path.split('/').pop() ?? '')) return 'page';
    } catch {
      return 'other';
    }
  }
  return 'other';
}

export function hostOf(url: string) {
  if (url.toLowerCase().startsWith('magnet:')) return 'magnet';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function nameOf(url: string) {
  if (url.toLowerCase().startsWith('magnet:')) {
    const dn = url.match(/[?&]dn=([^&]+)/i);
    try {
      return dn ? decodeURIComponent(dn[1].replace(/\+/g, ' ')) : 'magnet';
    } catch {
      return 'magnet';
    }
  }
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : hostOf(url);
  } catch {
    return url;
  }
}

export function packageOf(name: string, source: string) {
  const m = name.match(/^(.*?)(\.part\d+\.rar|\.r\d{2}|\.(?:7z|zip)\.\d{3}|\.rar|\.zip|\.7z)$/i);
  if (m && m[1]) return m[1];
  if (source) return source;
  return name.replace(/\.[^./]{1,5}$/, '') || name;
}

function statusOf(error: string | null, total: number | null, filename: string | null, contentType: string | null, service: string | null): LinkStatus {
  if (error) return /\b(404|410|451)\b|not found|gone|no longer|removed|offline|does not exist/i.test(error) ? 'offline' : 'unknown';
  if (contentType?.startsWith('text/html') && !service) return 'unknown';
  return total != null || filename ? 'online' : 'unknown';
}

function loadPrefs(): GrabberPrefs {
  const base: GrabberPrefs = { scanPages: true, scanSubpages: false, autoCheck: true, showOffline: true, sameSite: false, hiddenTypes: [], optionsOpen: false, checkTypes: [...DEFAULT_CHECK_TYPES], ...SPEED_DEFAULTS };
  try {
    const p = { ...base, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<GrabberPrefs>) };
    const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
    return {
      ...p,
      hiddenTypes: Array.isArray(p.hiddenTypes) ? p.hiddenTypes : [],
      checkTypes: Array.isArray(p.checkTypes) ? p.checkTypes : [...DEFAULT_CHECK_TYPES],
      parallel: num(p.parallel, 1, 32, SPEED_DEFAULTS.parallel),
      pageTimeout: num(p.pageTimeout, 3, 300, SPEED_DEFAULTS.pageTimeout),
      subpageLimit: num(p.subpageLimit, 1, 200, SPEED_DEFAULTS.subpageLimit)
    };
  } catch {
    return base;
  }
}

function loadLinks(): { links: GrabLink[]; seq: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as GrabLink[];
    if (Array.isArray(saved)) {
      const links = saved.map((l) => ({ ...l, cookies: [], status: l.status === 'checking' ? ('unknown' as const) : l.status }));
      return { links, seq: links.reduce((m, l) => Math.max(m, l.id), 0) };
    }
  } catch {
    /* ignore */
  }
  return { links: [], seq: 0 };
}

const initial = loadLinks();
let state: GrabberState = {
  links: initial.links,
  prefs: loadPrefs(),
  scanning: 0,
  scanned: 0,
  checkTotal: 0,
  checkDone: 0,
  addOpen: false
};
let seq = initial.seq;
let queue: number[] = [];
let running = 0;
let gen = 0;
let pending = new Map<number, Partial<GrabLink>>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<GrabberState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribeGrabber(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getGrabber() {
  return state;
}

export function useGrabber<T>(select: (s: GrabberState) => T): T {
  return useSelector(subscribeGrabber, getGrabber, select);
}

let index: { links: GrabLink[]; map: Map<number, GrabLink> } = { links: [], map: new Map() };
function linkById(id: number) {
  if (index.links !== state.links) index = { links: state.links, map: new Map(state.links.map((l) => [l.id, l])) };
  return index.map.get(id);
}

export function isBusy(s: GrabberState) {
  return s.scanning > 0 || s.checkDone < s.checkTotal;
}

export function setPrefs(patch: Partial<GrabberPrefs>) {
  set({ prefs: { ...state.prefs, ...patch } });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
  } catch {
    /* ignore */
  }
}

export function setAddOpen(open: boolean) {
  set({ addOpen: open });
}

function save() {
  if (getState().settings?.privacyForgetLinkgrabber) {
    // The user asked not to keep link lists: drop anything stored earlier too.
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify(state.links.map((l) => ({ ...l, cookies: [], opts: l.opts ? { ...l.opts, loginPassword: '', extractPassword: '' } : null })))
    );
  } catch {
    /* ignore */
  }
}

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, 1500);
}

function flush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  if (!pending.size) return;
  const changes = pending;
  pending = new Map();
  set({
    links: state.links.map((l) => {
      const c = changes.get(l.id);
      return c ? { ...l, ...c } : l;
    })
  });
}

function update(id: number, change: Partial<GrabLink>) {
  pending.set(id, { ...(pending.get(id) ?? {}), ...change });
  if (!flushTimer) flushTimer = setTimeout(flush, 250);
}

function enqueue(ids: number[]) {
  if (!ids.length) return;
  let { checkTotal, checkDone } = state;
  if (!running && !queue.length) {
    checkTotal = 0;
    checkDone = 0;
  }
  queue.push(...ids);
  set({ checkTotal: checkTotal + ids.length, checkDone });
  pump();
}

function pump() {
  const g = gen;
  while (running < state.prefs.parallel && queue.length) {
    const id = queue.shift()!;
    const link = linkById(id);
    if (!link) {
      set({ checkDone: state.checkDone + 1 });
      continue;
    }
    running++;
    api
      .checkLink(link.url, link.referrer, link.cookies)
      .then((p) => {
        if (g !== gen) return;
        const name = p.filename || link.name;
        const fixed = !!link.opts && !!link.source && link.pkg === link.source;
        update(id, {
          name,
          size: p.total,
          status: statusOf(p.error, p.total, p.filename, p.contentType, p.service),
          pkg: fixed ? link.pkg : packageOf(name, link.source),
          error: p.error
        });
      })
      .catch((e) => {
        if (g === gen) update(id, { status: 'unknown', error: errorText(e) });
      })
      .finally(() => {
        running--;
        if (g === gen) set({ checkDone: state.checkDone + 1 });
        if (!running && !queue.length) flush();
        saveSoon();
        pump();
      });
  }
}

export function cancel() {
  gen++;
  queue = [];
  flush();
  set({
    links: state.links.map((l) => (l.status === 'checking' ? { ...l, status: 'unknown' as const } : l)),
    scanning: 0,
    scanned: 0,
    checkTotal: 0,
    checkDone: 0
  });
  saveSoon();
}

export function addLinks(items: NewItem[], batch?: { pageUrl?: string | null; pageTitle?: string | null }, extra?: { pkg?: string; opts?: LinkOptions | null }) {
  const known = new Set(state.links.map((l) => l.url));
  const source = extra?.pkg || (items.length > 1 ? batch?.pageTitle || (batch?.pageUrl ? hostOf(batch.pageUrl) : '') : '');
  const check = state.prefs.autoCheck;
  const added: GrabLink[] = [];
  for (const item of items) {
    const url = item.url.trim();
    if (!url || known.has(url) || state.links.length + added.length >= MAX_LINKS) continue;
    known.add(url);
    const name = item.filename || item.name || nameOf(url);
    const magnet = url.toLowerCase().startsWith('magnet:');
    const skip = magnet || !check || !state.prefs.checkTypes.includes(fileType(name, url));
    added.push({
      id: ++seq,
      url,
      name,
      size: null,
      status: skip ? 'unknown' : 'checking',
      host: hostOf(url),
      pkg: extra?.pkg || packageOf(name, source),
      source,
      kind: magnet ? 'torrent' : item.kind || 'auto',
      referrer: item.referrer ?? batch?.pageUrl ?? null,
      cookies: [],
      userAgent: null,
      error: null,
      tag: item.tag,
      text: item.text ?? null,
      page: batch?.pageUrl ?? null,
      opts: extra?.opts ?? null
    });
  }
  if (!added.length) return 0;
  set({ links: [...state.links, ...added] });
  saveSoon();
  enqueue(added.filter((l) => l.status === 'checking').map((l) => l.id));
  return added.length;
}

export function recheck(ids?: number[]) {
  const wanted = new Set(ids ?? state.links.map((l) => l.id));
  flush();
  const queued = new Set(queue);
  const fresh: number[] = [];
  set({
    links: state.links.map((l) => {
      if (!wanted.has(l.id) || l.kind === 'torrent') return l;
      if (!queued.has(l.id)) fresh.push(l.id);
      return { ...l, status: 'checking' as const, error: null };
    })
  });
  enqueue(fresh);
}

export function removeLinks(ids: number[]) {
  const gone = new Set(ids);
  flush();
  const before = queue.length;
  queue = queue.filter((id) => !gone.has(id));
  set({
    links: state.links.filter((l) => !gone.has(l.id)),
    checkTotal: Math.max(state.checkDone, state.checkTotal - (before - queue.length))
  });
  save();
}

export async function analyse(urls: string[], opts: LinkOptions | null, pkg: string) {
  const direct: string[] = [];
  const pages: string[] = [];
  for (const u of urls) (state.prefs.scanPages && /^https?:\/\//i.test(u) ? pages : direct).push(u);
  let added = 0;
  const g = gen;
  if (!state.scanning) set({ scanned: 0 });
  if (direct.length) added += addLinks(direct.map((url) => ({ url, kind: 'auto' })), undefined, { pkg, opts });
  const visited = new Set<string>();
  const scanOne = async (url: string, depth: number): Promise<void> => {
    if (g !== gen || visited.has(url) || visited.size > state.prefs.subpageLimit + urls.length) return;
    visited.add(url);
    set({ scanning: state.scanning + 1 });
    try {
      const scan = await api.scanPage(url, state.prefs.pageTimeout);
      if (g !== gen) return;
      if (scan.isFile || !scan.links.length) {
        added += addLinks([{ url, kind: 'auto' }], undefined, { pkg, opts });
        return;
      }
      const title = pkg || scan.title || hostOf(scan.url) || url;
      added += addLinks(
        scan.links.map((l) => ({ url: l.url, kind: 'auto', tag: l.tag, text: l.text })),
        { pageUrl: scan.url, pageTitle: title },
        { pkg: title, opts }
      );
      if (depth === 0 && state.prefs.scanSubpages) {
        const host = hostOf(scan.url);
        const subs = scan.links.filter((l) => l.tag === 'a' && hostOf(l.url) === host && fileType(nameOf(l.url), l.url) === 'page').slice(0, state.prefs.subpageLimit);
        for (let i = 0; i < subs.length && g === gen; i += 4) await Promise.all(subs.slice(i, i + 4).map((s) => scanOne(s.url, 1)));
      }
    } catch (e) {
      if (depth === 0 && g === gen) {
        added += addLinks([{ url, kind: 'auto' }], undefined, { pkg, opts });
        toast('error', hostOf(url) + ': ' + errorText(e));
      }
    } finally {
      if (g === gen) set({ scanning: Math.max(0, state.scanning - 1), scanned: state.scanned + 1 });
    }
  };
  await Promise.all(pages.map((p) => scanOne(p, 0)));
  return added;
}

export async function startLinks(ids: number[], dir: string | null, paused: boolean) {
  const want = new Set(ids);
  const chosen = state.links.filter((l) => want.has(l.id));
  const started: number[] = [];
  let failed = 0;
  for (const l of chosen) {
    try {
      const o = l.opts;
      const id = await api.add({
        url: l.url,
        kind: l.kind === 'torrent' ? 'torrent' : l.kind === 'media' ? 'media' : null,
        dir,
        filename: l.status === 'online' && l.kind !== 'torrent' ? l.name : null,
        referrer: l.referrer,
        userAgent: l.userAgent,
        cookies: l.cookies,
        startPaused: paused,
        note: o?.note || undefined,
        autoExtract: o?.autoExtract ?? null,
        extractPassword: o?.extractPassword || null,
        loginUser: o?.loginPassword ? o.loginUser || '' : null,
        loginPassword: o?.loginPassword || null
      });
      if (id && o?.priority === 'high') await api.moveInQueue(id, 'top').catch(() => {});
      if (id && o?.priority === 'low') await api.moveInQueue(id, 'bottom').catch(() => {});
      started.push(l.id);
    } catch (e) {
      failed++;
      update(l.id, { error: errorText(e) });
    }
  }
  removeLinks(started);
  if (failed) toast('error', `${failed} / ${chosen.length}`);
  return started.length;
}

// Links copied to the clipboard (settings.clipboardMonitor) land in the grabber, as upstream:
// the "N links copied" card in components/add/Overlays.tsx only points here.
if ('__TAURI_INTERNALS__' in window) {
  void import('@tauri-apps/api/event').then(({ listen }) =>
    listen<string[]>('app://clipboard-links', (e) => addLinks(e.payload.map((url) => ({ url })), undefined, { pkg: t('Copied links') }))
  );
}
