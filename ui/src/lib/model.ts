import type { LucideIcon } from 'lucide-react';
import { Archive, AppWindow, FileText, Film, Image, Music, File } from 'lucide-react';
import type { StatusTone } from '../theme';
import type { Category, Download } from '../types';
import { t } from './i18n';

export interface CategoryInfo {
  key: Category;
  /** English key; Turkish comes from lang/tr.ini (Belgeler, Arşivler ...). */
  label: string;
  icon: LucideIcon;
  /** Colour of the category's icon, so file types can be told apart at a glance (orange stays the brand's). */
  color: string;
  /** Default extensions, mirrored from src-tauri/src/util.rs default_category. */
  defaults: string[];
}

export const CATEGORIES: CategoryInfo[] = [
  { key: 'documents', label: 'Documents', icon: FileText, color: '#3B82F6', defaults: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'epub', 'odt', 'ods', 'rtf', 'csv', 'md'] },
  { key: 'archives', label: 'Archives', icon: Archive, color: '#EAB308', defaults: ['zip', 'rar', '7z', 'tar', 'gz', 'xz', 'bz2', 'zst', 'iso', 'dmg', 'img', 'tgz'] },
  { key: 'programs', label: 'Programs', icon: AppWindow, color: '#8B5CF6', defaults: ['exe', 'msi', 'apk', 'deb', 'rpm', 'appimage', 'pkg', 'msix', 'flatpak'] },
  { key: 'video', label: 'Videos', icon: Film, color: '#EF4444', defaults: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv', 'm4v', 'ts', '3gp', 'mpg', 'mpeg'] },
  { key: 'music', label: 'Audio', icon: Music, color: '#EC4899', defaults: ['mp3', 'flac', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'wma', 'alac'] },
  { key: 'images', label: 'Images', icon: Image, color: '#14B8A6', defaults: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'avif'] },
  { key: 'other', label: 'Other', icon: File, color: '#71717A', defaults: [] }
];

/** Icon colour for a custom category: the built-in colour its icon stands for, else a stable hue from its name. */
export function customCategoryColor(name: string, icon?: string): string {
  const byIcon: Record<string, string> = { doc: '#3B82F6', archive: '#EAB308', app: '#8B5CF6', film: '#EF4444', music: '#EC4899', image: '#14B8A6' };
  if (icon && byIcon[icon]) return byIcon[icon];
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 65% 55%)`;
}

export function categoryInfo(c: Category): CategoryInfo {
  return CATEGORIES.find((x) => x.key === c) ?? CATEGORIES[CATEGORIES.length - 1];
}

export type View = 'all' | 'running' | 'completed' | 'stopped' | Category;

export function inView(d: Download, view: View): boolean {
  switch (view) {
    case 'all':
      return true;
    case 'running':
      return d.status === 'active' || d.status === 'queued';
    case 'completed':
      return d.status === 'completed';
    case 'stopped':
      return d.status === 'paused' || d.status === 'failed';
    default:
      return d.category === view;
  }
}

const PHASES: Record<string, string> = {
  connecting: 'Connecting',
  preparing: 'Preparing',
  metadata: 'Fetching metadata',
  merging: 'Merging',
  converting: 'Converting',
  finishing: 'Finishing',
  verifying: 'Verifying',
  'waiting for network': 'Waiting for the network',
  'waiting for host': 'Waiting (the site asks to wait)',
  'refreshing link': 'Refreshing the link',
  retrying: 'Reconnecting'
};

export function statusOf(d: Download): { label: string; tone: StatusTone } {
  switch (d.status) {
    case 'active': {
      const phase = d.phase && d.phase !== 'downloading' ? PHASES[d.phase] : null;
      if (d.seeding) return { label: t('Seeding'), tone: 'success' };
      return { label: t(phase ?? 'Downloading'), tone: d.phase === 'waiting for host' ? 'pending' : 'info' };
    }
    case 'queued':
      return { label: d.queuePos ? t('Queued #{n}', { n: d.queuePos }) : t('Queued'), tone: 'neutral' };
    case 'paused':
      return { label: d.later ? t('Scheduled') : t('Paused'), tone: 'pending' };
    case 'completed':
      return { label: t('Finished'), tone: 'success' };
    case 'failed':
      return d.linkExpired ? { label: t('Link expired'), tone: 'pending' } : { label: t('Failed'), tone: 'danger' };
  }
}

export function priorityLabel(p: number): string {
  return p > 0 ? t('High') : p < 0 ? t('Low') : t('Normal');
}

export const PROGRAM_FILE = /\.(exe|msi|msix|bat|cmd|ps1|vbs|scr|com|jar|appx|appimage|apk)$/i;

/** Top-level screens of the main window. */
export type Page = 'downloads' | 'grabber' | 'rss' | 'stats' | 'history' | 'settings';
