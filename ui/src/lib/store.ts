import { useSyncExternalStore } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { api, errorText } from './api';
import { loadLanguage, t } from './i18n';
import type { AddRequest, BridgeStatus, Download, GlobalStats, Pending, PowerCountdown, Settings } from '../types';
import type { Page } from './model';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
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
  addRequest: null
};

const listeners = new Set<() => void>();

function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getState(): AppState {
  return state;
}

export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state)
  );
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
const stops: UnlistenFn[] = [];

/** Main window boot: listeners first (buffering nothing is lost), then bootstrap. */
export async function initMain() {
  if (started) return;
  started = true;
  try {
    stops.push(
      await listen<Download[]>('downloads://changed', (e) => set({ downloads: e.payload })),
      await listen<Download[]>('downloads://patch', (e) => set({ downloads: mergePatch(state.downloads, e.payload) })),
      await listen<GlobalStats>('stats://global', (e) => set({ stats: e.payload })),
      await listen('app://pending', () => void drainPending()),
      await listen<{ kind: string; message: string }>('app://toast', (e) =>
        toast((['info', 'success', 'warning', 'error'].includes(e.payload.kind) ? e.payload.kind : 'info') as Toast['kind'], t(e.payload.message))
      ),
      await listen<PowerCountdown | null>('power://countdown', (e) => set({ power: e.payload })),
      await listen<{ id: string | null }>('app://select', (e) => set({ selectId: e.payload?.id ?? null }))
    );
    const boot = await api.bootstrap();
    await loadLanguage(boot.settings.language);
    set({
      ready: true,
      settings: boot.settings,
      downloads: boot.downloads,
      version: boot.version,
      langRev: state.langRev + 1
    });
    api.bridgeStatus().then((bridge) => set({ bridge })).catch(() => {});
    api.powerStatus().then((power) => set({ power })).catch(() => {});
    api.globalStats().then((stats) => set({ stats })).catch(() => {});
    await drainPending();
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
