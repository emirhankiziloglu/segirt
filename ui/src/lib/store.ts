import { useSelector } from './useSelector';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { api, errorText } from './api';
import { loadLanguage, t } from './i18n';
import type { AddRequest, BridgeStatus, CaptchaRequest, Download, GlobalStats, HistoryItem, Pending, PowerCountdown, Settings } from '../types';
import type { Page } from './model';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

/** A short in-window notice about one download (started, finished, failed). */
export interface InAppNotice {
  id: number;
  kind: 'started' | 'finished' | 'failed';
  downloadId: string;
  name: string;
}

export interface AppState {
  ready: boolean;
  error: string | null;
  settings: Settings | null;
  downloads: Download[];
  stats: GlobalStats | null;
  bridge: BridgeStatus | null;
  pending: Pending[];
  power: PowerCountdown | null;
  toasts: Toast[];
  version: string;
  selectId: string | null;
  /** Bumped when the language changes so the whole tree re-renders with new strings. */
  langRev: number;
  /** Navigation: which screen is open, and the settings section shown when it is settings. */
  page: Page;
  settingsSection: string;
  /** The add-link dialog: open state and an optional pre-filled request. */
  addOpen: boolean;
  addRequest: AddRequest | null;
  /** Per-download event log (last 200 lines), shown in the details panel. */
  logs: Record<string, string[]>;
  /** Per-download speed samples (last 120 ticks) for the details graph. */
  itemSpeeds: Record<string, { down: number[]; up: number[] }>;
  /** In-window notices (settings.inAppNotices). */
  notices: InAppNotice[];
  /** Sites waiting for a CAPTCHA, and whether their panel is open. */
  captchas: CaptchaRequest[];
  captchaPanel: boolean;
  /** Free and total space of the download folder's drive. */
  disk: { free: number; total: number } | null;
  /** The Library's entries (null until first loaded) and its category filter ("all", "missing" or a category). */
  library: HistoryItem[] | null;
  libraryFilter: string;
}

let state: AppState = {
  ready: false,
  error: null,
  settings: null,
  downloads: [],
  stats: null,
  bridge: null,
  pending: [],
  power: null,
  toasts: [],
  version: '',
  selectId: null,
  langRev: 0,
  page: 'downloads',
  settingsSection: 'appearance',
  addOpen: false,
  addRequest: null,
  logs: {},
  itemSpeeds: {},
  notices: [],
  captchas: [],
  captchaPanel: false,
  disk: null,
  library: null,
  libraryFilter: 'all'
};

const listeners = new Set<() => void>();

function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getState(): AppState {
  return state;
}

export function useApp<T>(select: (s: AppState) => T): T {
  return useSelector(subscribe, getState, select);
}

let toastId = 1;
export function toast(kind: Toast['kind'], message: string) {
  const t: Toast = { id: toastId++, kind, message };
  set({ toasts: [...state.toasts, t].slice(-4) });
}

export function dismissToast(id: number) {
  set({ toasts: state.toasts.filter((t) => t.id !== id) });
}

/** Runs a backend call and shows its error as a toast. */
export async function run<T>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const v = await fn();
    if (ok) toast('success', ok);
    return v;
  } catch (e) {
    toast('error', errorText(e));
    return undefined;
  }
}

/** Rising tones for a finished download, falling ones for a failed one. */
export function doneSound(failed = false) {
  tones(failed ? [523.25, 392] : [659.25, 783.99, 1046.5], failed ? 'triangle' : 'sine', 0.13);
}

function chime() {
  tones([880, 1320], 'sine', 0.12);
}

function tones(notes: number[], type: OscillatorType, step: number) {
  try {
    const ctx = new AudioContext();
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const at = ctx.currentTime + i * step;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + (i === notes.length - 1 ? 0.6 : 0.25));
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.65);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1500);
  } catch {
    /* no audio device */
  }
}

let noticeSeq = 1;
function pushNotice(kind: InAppNotice['kind'], d: Download) {
  if (!state.settings?.inAppNotices) return;
  const id = noticeSeq++;
  const name = state.settings?.privacyHideNames ? t('A download') : d.name || d.url;
  set({ notices: [...state.notices.filter((n) => n.downloadId !== d.id).slice(-3), { id, kind, downloadId: d.id, name }] });
  setTimeout(() => dismissNotice(id), kind === 'started' ? 6000 : 9000);
}

export function dismissNotice(id: number) {
  set({ notices: state.notices.filter((n) => n.id !== id) });
}

export async function refreshLibrary() {
  const list = await api.downloadHistory().catch(() => null);
  if (list) set({ library: list });
}

export function setLibrary(list: HistoryItem[]) {
  set({ library: list });
}

export function setLibraryFilter(filter: string) {
  set({ libraryFilter: filter });
}

/** Opens the Library on a category ("all" for everything). */
export function openLibrary(filter = 'all') {
  set({ libraryFilter: filter, page: 'history' });
}

export function setCaptchaPanel(open: boolean) {
  set({ captchaPanel: open });
}

/** Compares old and new download states: logs, speed samples, sounds and notices (as upstream's trackChanges). */
function track(prev: Download[], next: Download[], whole: boolean) {
  const old = new Map(prev.map((d) => [d.id, d]));
  const logs = { ...state.logs };
  const speeds: AppState['itemSpeeds'] = whole ? {} : { ...state.itemSpeeds };
  const stamp = new Date().toLocaleTimeString();
  const log = (id: string, line: string) => (logs[id] = [...(logs[id] ?? []).slice(-199), `[${stamp}] ${line}`]);
  if (whole) {
    const kept = new Set(next.map((d) => d.id));
    for (const id of Object.keys(logs)) if (!kept.has(id)) delete logs[id];
  }
  const s = state.settings;
  for (const d of next) {
    const sp = state.itemSpeeds[d.id] ?? { down: [], up: [] };
    speeds[d.id] = { down: [...sp.down.slice(-119), d.speed], up: [...sp.up.slice(-119), d.uploadSpeed ?? 0] };
    const o = old.get(d.id);
    if (!o) {
      if (state.ready) {
        if (s?.downloadNotices !== false) pushNotice('started', d);
        log(d.id, 'Added: ' + (d.url || d.name));
      }
      continue;
    }
    if (o.status !== d.status) {
      log(d.id, `Status: ${o.status} → ${d.status}`);
      if (d.status === 'completed' && s?.soundOnComplete !== false) doneSound();
      if (d.status === 'failed' && s?.soundOnFail) doneSound(true);
      if (s?.downloadNotices !== false && (d.status === 'completed' || d.status === 'failed')) pushNotice(d.status === 'completed' ? 'finished' : 'failed', d);
    }
    if (o.phase !== d.phase && d.phase) log(d.id, 'Phase: ' + d.phase);
    if (o.error !== d.error && d.error) log(d.id, 'Error: ' + d.error);
    if (o.hashState !== d.hashState) log(d.id, 'SHA-256: ' + d.hashState + (d.sha256Actual ? ` (${d.sha256Actual})` : ''));
    if (o.threads !== d.threads) log(d.id, 'Connections set to ' + d.threads);
    if (o.name !== d.name) log(d.id, 'File: ' + d.name);
    if (d.seeding && !o.seeding) log(d.id, 'Seeding started');
  }
  return { logs, itemSpeeds: speeds };
}

let captchaTimer: ReturnType<typeof setInterval> | undefined;
export async function refreshCaptchas() {
  const before = new Set(state.captchas.map((c) => c.id));
  const list = (await api.captchaList().catch(() => null)) ?? ([] as CaptchaRequest[]);
  const fresh = list.some((c) => !before.has(c.id));
  set({ captchas: list, captchaPanel: fresh ? true : list.length ? state.captchaPanel : false });
  if (fresh && state.settings?.captchaSound !== false) chime();
  if (list.length && !captchaTimer) captchaTimer = setInterval(() => void refreshCaptchas(), 10000);
  if (!list.length && captchaTimer) {
    clearInterval(captchaTimer);
    captchaTimer = undefined;
  }
}

export async function refreshDisk() {
  const disk = await api.diskSpace(state.settings?.downloadDir).catch(() => null);
  set({ disk });
}

function mergePatch(list: Download[], patch: Download[]): Download[] {
  if (!patch.length) return list;
  const byId = new Map(patch.map((d) => [d.id, d]));
  const seen = new Set<string>();
  const next = list.map((d) => {
    const p = byId.get(d.id);
    if (p) seen.add(d.id);
    return p ?? d;
  });
  for (const d of patch) if (!seen.has(d.id)) next.push(d);
  return next;
}

async function drainPending() {
  const items = await api.takePending().catch(() => [] as Pending[]);
  if (items.length) set({ pending: [...state.pending, ...items] });
}

export function resolvePending(p: Pending) {
  set({ pending: state.pending.filter((x) => x !== p) });
}

export async function saveSettings(next: Settings): Promise<Settings | undefined> {
  const prevLang = state.settings?.language;
  const saved = await run(() => api.saveSettings(next));
  if (!saved) return undefined;
  if (saved.language !== prevLang) {
    await loadLanguage(saved.language);
    set({ settings: saved, langRev: state.langRev + 1 });
  } else {
    set({ settings: saved });
  }
  return saved;
}

export async function patchSettings(patch: Partial<Settings>) {
  const s = state.settings;
  if (!s) return;
  return saveSettings({ ...s, ...patch });
}

/** Opens a top-level screen. */
export function goTo(page: Page) {
  set({ page });
}

/** Opens settings, optionally at a section id (see components/SettingsView.tsx). */
export function openSettings(section?: string) {
  set({ page: 'settings', ...(section ? { settingsSection: section } : {}) });
}

/** Opens the add-link dialog, optionally pre-filled. */
export function openAdd(request: AddRequest | null = null) {
  set({ addOpen: true, addRequest: request });
}

export function closeAdd() {
  set({ addOpen: false });
}

export function selectDownload(id: string | null) {
  set({ selectId: id });
}

export async function addChecked(request: AddRequest, confirmDuplicate: (name: string) => Promise<boolean>) {
  const existing = await api.findDuplicate(request).catch(() => null);
  if (existing && !(await confirmDuplicate(existing.name))) return null;
  try {
    return await api.add({ ...request, allowDuplicate: !!existing });
  } catch (e) {
    toast('error', errorText(e));
    return null;
  }
}

let started = false;
/** Download events seen so far; tells whether one arrived while bootstrap was on its way. */
let downloadEvents = 0;
const stops: UnlistenFn[] = [];

/** Main window boot: listeners first (buffering nothing is lost), then bootstrap. */
export async function initMain() {
  if (started) return;
  started = true;
  try {
    stops.push(
      await listen<Download[]>('downloads://changed', (e) => {
        downloadEvents++;
        set({ ...track(state.downloads, e.payload, true), downloads: e.payload });
      }),
      await listen<Download[]>('downloads://patch', (e) => {
        downloadEvents++;
        const byId = new Map(state.downloads.map((d) => [d.id, d]));
        const prev = e.payload.map((p) => byId.get(p.id)).filter((d): d is Download => !!d);
        set({ ...track(prev, e.payload, false), downloads: mergePatch(state.downloads, e.payload) });
      }),
      await listen('captcha://changed', () => void refreshCaptchas()),
      // Settings Segirt changed by itself (a timed slow mode ending, a migration ...).
      await listen<Settings>('settings://changed', (e) => set({ settings: e.payload })),
      await listen<GlobalStats>('stats://global', (e) => set({ stats: e.payload })),
      await listen('app://pending', () => void drainPending()),
      await listen<{ kind: string; message: string }>('app://toast', (e) =>
        toast((['info', 'success', 'warning', 'error'].includes(e.payload.kind) ? e.payload.kind : 'info') as Toast['kind'], t(e.payload.message))
      ),
      await listen<PowerCountdown | null>('power://countdown', (e) => set({ power: e.payload })),
      await listen<{ id: string | null }>('app://select', (e) => set({ selectId: e.payload?.id ?? null }))
    );
    const seenBefore = downloadEvents;
    const boot = await api.bootstrap();
    await loadLanguage(boot.settings.language);
    set({
      ready: true,
      settings: boot.settings,
      downloads: boot.downloads,
      version: boot.version,
      langRev: state.langRev + 1
    });
    // A change that arrived meanwhile may be newer than the snapshot just applied.
    if (downloadEvents !== seenBefore) {
      api
        .downloads()
        .then((downloads) => set({ downloads }))
        .catch(() => {});
    }
    api.bridgeStatus().then((bridge) => set({ bridge })).catch(() => {});
    api.powerStatus().then((power) => set({ power })).catch(() => {});
    api.globalStats().then((stats) => set({ stats })).catch(() => {});
    await drainPending();
    // Opened from a notice or a download window: select that download.
    api
      .takeSelection()
      .then((sel) => sel?.id && set({ selectId: sel.id }))
      .catch(() => {});
    void refreshCaptchas();
    void refreshDisk();
    setInterval(() => void refreshDisk(), 15000);
    if (!boot.settings.extensionSetupDone && boot.settings.trustedExtensions.length === 0) {
      set({ pending: [...state.pending, { type: 'setupExtensions' }] });
    }
    setInterval(() => api.bridgeStatus().then((bridge) => set({ bridge })).catch(() => {}), 15000);
  } catch (e) {
    set({ error: errorText(e), ready: true });
  }
}

/** Secondary windows only need settings and the language. */
export async function initSecondary(settings: Settings) {
  await loadLanguage(settings.language);
  set({ settings, ready: true, langRev: state.langRev + 1 });
}
