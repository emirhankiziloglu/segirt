// Which downloads a list view shows, and its title. App keeps the view as a string:
//   all | running | completed | stopped            (lib/model.ts inView)
//   queued | paused | failed | expired | password  status and "needs you" filters
//   kind:http | kind:media | kind:torrent
//   tag:<name> | custom:<category> | <category>
//   queue:main | queue:<id>                        named queues (settings.queues)
import type { Category, CustomCategory, Download, HistoryItem, Settings } from '../types';
import { CATEGORIES, categoryInfo, inView, type CategoryInfo, type View } from './model';
import { extension } from './format';
import { t } from './i18n';
import { getState } from './store';

/** Effective category of a download: a chosen one that still exists, else a custom category matched by extension, else the built-in one. */
export function categoryOf(d: Download, custom: CustomCategory[]): string {
  const chosen = d.categoryOverride;
  if (chosen && (!chosen.startsWith('custom:') || custom.some((c) => `custom:${c.name}` === chosen))) return chosen;
  const dot = d.name.lastIndexOf('.');
  const ext = dot > 0 ? d.name.slice(dot + 1).toLowerCase() : '';
  if (ext) {
    const c = custom.find((x) => x.extensions.includes(ext));
    if (c) return `custom:${c.name}`;
  }
  return d.category;
}

/** The queue a download is in: its named queue while that queue exists, else "main" (as the backend). */
export function queueOf(d: Download, queues: { id: string }[] | undefined): string {
  return d.queue && (queues ?? []).some((q) => q.id === d.queue) ? d.queue : 'main';
}

export function matchesView(d: Download, view: string, settings: Pick<Settings, 'customCategories' | 'queues'> | null | undefined): boolean {
  if (view.startsWith('queue:')) return queueOf(d, settings?.queues) === view.slice(6);
  if (view === 'queued' || view === 'paused') return d.status === view;
  // "Needs you": failures a retry may fix, links that expired, archives that ask for a password.
  if (view === 'failed') return d.status === 'failed' && !d.linkExpired;
  if (view === 'expired') return d.status === 'failed' && !!d.linkExpired;
  if (view === 'password') return d.extractState === 'password' || d.extractState === 'choose';
  if (view.startsWith('kind:')) return d.kind === view.slice(5);
  if (view.startsWith('tag:')) return (d.tags ?? []).includes(view.slice(4));
  if (view.startsWith('custom:') || CATEGORIES.some((c) => c.key === view)) return categoryOf(d, settings?.customCategories ?? []) === view;
  return inView(d, view as View);
}

const VIEW_TITLES: Record<string, string> = {
  all: 'Downloads',
  expired: 'Expired links',
  password: 'Archives that need a password',
  running: 'In progress',
  completed: 'Completed',
  stopped: 'Paused or failed',
  queued: 'Queued',
  paused: 'Paused',
  failed: 'Failed',
  'kind:http': 'Direct links',
  'kind:media': 'Media',
  'kind:torrent': 'Torrents'
};

/** Translated heading for any view the sidebar can emit. */
export function viewTitle(view: string): string {
  if (view.startsWith('custom:')) return view.slice(7);
  if (view.startsWith('tag:')) return view.slice(4);
  if (view === 'queue:main') return t('Main queue');
  if (view.startsWith('queue:')) return getState().settings?.queues?.find((q) => q.id === view.slice(6))?.name ?? t('Queue');
  return t(VIEW_TITLES[view] ?? CATEGORIES.find((c) => c.key === view)?.label ?? 'All downloads');
}

/** A library entry's category: the one the user picked when it is a built-in one, else the recorded one, else by extension (older entries). */
export function libraryCategory(i: HistoryItem): CategoryInfo {
  const picked = i.custom && !i.custom.startsWith('custom:') ? i.custom : '';
  const key = (picked || i.category || '') as Category;
  if (CATEGORIES.some((c) => c.key === key)) return categoryInfo(key);
  if (i.kind === 'media') return categoryInfo('video');
  const ext = extension(i.name).toLowerCase();
  return CATEGORIES.find((c) => c.defaults.includes(ext)) ?? categoryInfo('other');
}
