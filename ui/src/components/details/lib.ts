import { useSelector } from '../../lib/useSelector';
import { ask } from '@tauri-apps/plugin-dialog';
import type { Download, PlaybackRequest, PlaybackView, Settings, VtResult } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { CATEGORIES, statusOf } from '../../lib/model';
import { getState, openSettings, toast } from '../../lib/store';
import type { Theme } from '@mui/material/styles';
import type { StatusTone } from '../../theme';

/* ---------- small helpers ported from upstream lib/tags.ts and lib/files.ts ---------- */

const DECOY =
  'pdf|docx?|docm|xlsx?|xlsm|pptx?|odt|ods|odp|rtf|txt|csv|md|html?|xml|json|epub|jpe?g|png|gif|bmp|webp|heic|tiff?|svg|ico|mp3|wav|flac|aac|ogg|m4a|wma|mp4|mkv|avi|mov|wmv|webm|flv|m4v|zip|rar|7z|tar|gz|iso';
export const DISGUISED_NAME = new RegExp(
  `\\.(${DECOY})[\\s_]*\\.(exe|msi|bat|cmd|com|scr|pif|ps1|vbs|vbe|js|jse|wsf|hta|cpl|lnk|jar)$|[\\u202a-\\u202e\\u2066-\\u2069]`,
  'i'
);
export const PROGRAM_FILE_FULL =
  /\.(exe|msi|msix|msixbundle|appx|appxbundle|bat|cmd|com|scr|pif|ps1|vbs|vbe|js|jse|wsf|hta|cpl|lnk|reg|jar|appimage|run|sh|deb|rpm|pkg|dmg|command)$/i;
export const PLAYABLE = /\.(mp4|mkv|webm|avi|mov|m4v|wmv|flv|ts|mp3|flac|m4a|aac|ogg|opus|wav)$/i;

export function tagHue(name: string) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** Same hue rule as upstream, expressed as an sx callback so it works in light and dark. */
export function tagSx(name: string) {
  const h = tagHue(name);
  return (th: Theme) => ({
    bgcolor: `hsl(${h} 70% 50% / 0.14)`,
    color: `hsl(${h} 70% 30%)`,
    borderColor: `hsl(${h} 70% 45% / 0.35)`,
    ...th.applyStyles('dark', { color: `hsl(${h} 80% 72%)`, borderColor: `hsl(${h} 70% 55% / 0.4)` })
  });
}

export function signatureView(sig: string | undefined) {
  if (!sig) return null;
  if (sig.startsWith('valid:')) return { tone: 'ok' as const, text: sig.slice(6) || 'Signed', valid: true };
  if (sig === 'unsigned') return { tone: 'warn' as const, text: 'Not signed', valid: false };
  return { tone: 'bad' as const, text: 'Signature invalid', valid: false };
}

export function decodeBits(b64: string, count: number): boolean[] {
  const raw = atob(b64);
  const out: boolean[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const byte = raw.charCodeAt(i >> 3);
    out[i] = ((byte >> (7 - (i & 7))) & 1) === 1;
  }
  return out;
}

export function isDisguised(d: Download, s: Settings | null = getState().settings) {
  return !!d.typeMismatch || (s?.warnDisguisedNames !== false && DISGUISED_NAME.test(d.name));
}

export function limitLabel(kib: number) {
  return kib >= 1024 ? `${+(kib / 1024).toFixed(1)} MB/s` : `${kib} KB/s`;
}

export const SPEED_PRESETS = [0, 256, 512, 1024, 2048, 5120, 10240];

export function copyText(text: string, message = t('Copied')) {
  navigator.clipboard.writeText(text).then(
    () => toast('success', message),
    () => {}
  );
}

/* ---------- status text, with the phases upstream shows ---------- */

const PHASE_LABEL: Record<string, string> = {
  connecting: 'Connecting',
  downloading: 'Downloading',
  verifying: 'Verifying',
  unpacking: 'Unpacking…',
  merging: 'Merging',
  converting: 'Converting',
  tagging: 'Adding metadata',
  thumbnail: 'Adding the thumbnail',
  finishing: 'Finishing',
  metadata: 'Fetching metadata',
  checking: 'Checking',
  preparing: 'Preparing',
  'installing FFmpeg': 'Installing FFmpeg',
  'extracting FFmpeg': 'Extracting FFmpeg',
  'installing Deno': 'Installing Deno',
  'extracting Deno': 'Extracting Deno',
  'waiting for network': 'Waiting for the network',
  'waiting for adapter': 'Waiting for the network adapter',
  retrying: 'Reconnecting',
  'waiting for host': 'Waiting (the site asks to wait)',
  'refreshing link': 'Refreshing the link'
};

const PENDING_PHASES = new Set(['waiting for host', 'refreshing link', 'waiting for network', 'waiting for adapter', 'retrying']);

export function itemStatus(d: Download): { label: string; tone: StatusTone } {
  if (d.status === 'completed' && d.seeding) return { label: t('Seeding'), tone: 'success' };
  if (d.status === 'active' && d.phase && d.phase !== 'downloading' && PHASE_LABEL[d.phase]) {
    return { label: t(PHASE_LABEL[d.phase]), tone: PENDING_PHASES.has(d.phase) ? 'pending' : 'info' };
  }
  return statusOf(d);
}

/* ---------- categories ---------- */

export interface CategoryChoice {
  id: string;
  label: string;
}

export function categoryChoices(s: Settings | null = getState().settings): CategoryChoice[] {
  return [
    ...CATEGORIES.map((c) => ({ id: c.key as string, label: t(c.label) })),
    ...(s?.customCategories ?? []).map((c) => ({ id: `custom:${c.name}`, label: c.name }))
  ];
}

export function autoCategoryOf(d: Download, s: Settings | null = getState().settings): string {
  const dot = d.name.lastIndexOf('.');
  const ext = dot > 0 ? d.name.slice(dot + 1).toLowerCase() : '';
  if (ext) {
    for (const c of s?.customCategories ?? []) if (c.extensions.includes(ext)) return `custom:${c.name}`;
  }
  return d.category;
}

export function categoryLabel(id: string, s: Settings | null = getState().settings): string {
  return categoryChoices(s).find((c) => c.id === id)?.label ?? id;
}

export function setCategory(ids: string[], category: string | null) {
  if (!ids.length) return Promise.resolve();
  return api.setDownloadCategory(ids, category || null).catch((e) => toast('error', errorText(e)));
}

/* ---------- tiny external stores ---------- */

function makeStore<S extends object>(initial: S) {
  let state = initial;
  const listeners = new Set<() => void>();
  const get = () => state;
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  };
  return {
    get,
    set(patch: Partial<S>) {
      state = { ...state, ...patch };
      listeners.forEach((l) => l());
    },
    use<T>(select: (s: S) => T): T {
      return useSelector(subscribe, get, select);
    }
  };
}

export interface DialogState {
  removeTargets: Download[];
  confirmOpen: Download | null;
  loginFor: Download | null;
  passwordFor: Download | null;
  vtResult: VtResult | null;
  vtBusy: string | null;
  playback: PlaybackView | null;
  /** Tab the details drawer shows the next time it opens (for example "notes"). */
  drawerTab: string | null;
}

export const dialogs = makeStore<DialogState>({
  removeTargets: [],
  confirmOpen: null,
  loginFor: null,
  passwordFor: null,
  vtResult: null,
  vtBusy: null,
  playback: null,
  drawerTab: null
});

export function requestRemove(items: Download[]) {
  if (items.length) dialogs.set({ removeTargets: items });
}

/** Multi-selection (Ctrl/Shift click). The single focused row stays in App. */
export const selection = makeStore<{ checked: string[]; anchor: string | null }>({ checked: [], anchor: null });
export const clearChecks = () => selection.set({ checked: [] });

/** Filter by tag. The list owner applies it with `matchesTag`. */
export const tagFilter = makeStore<{ tag: string | null }>({ tag: null });
export const matchesTag = (d: Download, tag: string | null) => !tag || (d.tags ?? []).includes(tag);

/* ---------- opening a finished file ---------- */

export function openDownload(d: Download) {
  const s = getState().settings;
  if (isDisguised(d, s) || s?.askBeforeOpeningFiles || (PROGRAM_FILE_FULL.test(d.name) && s?.askBeforeStartingPrograms !== false)) {
    dialogs.set({ confirmOpen: d });
    return;
  }
  api.openFile(d.id).catch((e) => handleOpenError(d, String(e)));
}

export function handleOpenError(d: Download, e: string) {
  if (e.includes('confirm_start') || e.includes('blocked_threat')) dialogs.set({ confirmOpen: d });
  else if (e.includes('in_quarantine')) {
    toast('warning', t('This file is in quarantine.'));
    openSettings('security');
  } else toast('error', errorText(e));
}

/* ---------- VirusTotal ---------- */

export async function virusTotal(d: Download) {
  if (dialogs.get().vtBusy) return;
  dialogs.set({ vtBusy: d.id });
  try {
    if (!getState().settings?.virustotalKey) {
      await api.virustotalOpen(d.id);
      toast('info', t('Opened the file’s page on VirusTotal in your browser. Only its fingerprint was sent.'));
      return;
    }
    let r = await api.virustotalCheck(d.id, false);
    if (r.state === 'not_found') {
      const yes = await ask(
        t('VirusTotal does not know this file yet. Upload it for a scan? Files uploaded to VirusTotal are shared with security companies and can be downloaded by its partners, so do not upload private or personal files.'),
        { title: 'VirusTotal', kind: 'warning', okLabel: t('Upload'), cancelLabel: t('Cancel') }
      ).catch(() => false);
      if (!yes) return;
      toast('info', t('Uploading to VirusTotal…'));
      r = await api.virustotalCheck(d.id, true);
    }
    dialogs.set({ vtResult: r });
  } catch (e) {
    toast('error', errorText(e));
  } finally {
    dialogs.set({ vtBusy: null });
  }
}

/* ---------- playback (torrent or media while it downloads) ---------- */

let playbackRequest: PlaybackRequest | null = null;
let playbackTimer: ReturnType<typeof setTimeout> | undefined;

function pollPlayback() {
  clearTimeout(playbackTimer);
  const current = dialogs.get().playback;
  if (!current || ['choose', 'ready', 'failed', 'cancelled'].includes(current.state)) return;
  playbackTimer = setTimeout(async () => {
    const next = await api.playbackStatus(current.id).catch(() => null);
    if (!next || dialogs.get().playback?.id !== current.id) return;
    dialogs.set({ playback: next });
    pollPlayback();
  }, 700);
}

export async function watchTorrent(request: PlaybackRequest) {
  stopWatching(false);
  playbackRequest = request;
  try {
    dialogs.set({ playback: await api.playbackStart(request) });
    pollPlayback();
  } catch (e) {
    toast('error', errorText(e));
  }
}

export async function choosePlaybackFile(file: number) {
  if (!playbackRequest) return;
  const old = dialogs.get().playback?.id;
  if (old) api.playbackCancel(old).catch(() => {});
  await watchTorrent({ ...playbackRequest, file });
}

export function stopWatching(cancel = true) {
  clearTimeout(playbackTimer);
  const current = dialogs.get().playback;
  if (cancel && current && !['ready', 'failed', 'cancelled'].includes(current.state)) api.playbackCancel(current.id).catch(() => {});
  if (cancel) dialogs.set({ playback: null });
}

/* ---------- per-download speed history and event log (kept by lib/store.ts) ---------- */

export const speedHistory = (id: string) => getState().itemSpeeds[id] ?? { down: [] as number[], up: [] as number[] };
export const eventLog = (id: string) => getState().logs[id] ?? [];
