import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import {
  AlertCircle,
  AppWindow,
  Archive,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CalendarClock,
  Clock,
  ListOrdered,
  Download as DownloadIcon,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  Film,
  Folder,
  FolderOpen,
  GripVertical,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  List as ListIcon,
  Magnet,
  Music,
  Pause,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  Rss,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Trash2,
  X
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ROW_DRAG_OVER, ROW_DROP } from './rowDrag';
import type { CustomCategory, Download, Kind, Settings, SidebarGroup } from '../types';
import { CATEGORIES, customCategoryColor, inView, type Page, type View } from '../lib/model';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, count } from '../lib/format';
import { getState, goTo, openSettings, patchSettings, run, toast, useApp } from '../lib/store';
import { IconBox, SegirtMark } from './common';
import { Flex } from './Flex';

export const SIDEBAR_WIDTH = 248;

/** dataTransfer type for dragging downloads onto a sidebar category: JSON array of download ids. */
export const DRAG_MIME = 'application/x-segirt-downloads';
const ITEM_MIME = 'application/x-segirt-sidebar-item';
const GROUP_MIME = 'application/x-segirt-sidebar-group';

/* ---------------------------------------------------------------------------------------------
 * Extended views. App keeps `view` as a string; the sidebar emits, besides the View values:
 *   queued | paused | failed       status filters
 *   kind:http | kind:media | kind:torrent
 *   tag:<name>
 *   custom:<category name>
 *   queue:main | queue:<id>        named queues (settings.queues)
 * Filter with matchesView() and title with viewTitle() instead of inView().
 * ------------------------------------------------------------------------------------------- */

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
  if (view === 'queued' || view === 'paused' || view === 'failed') return d.status === view;
  if (view.startsWith('kind:')) return d.kind === view.slice(5);
  if (view.startsWith('tag:')) return (d.tags ?? []).includes(view.slice(4));
  if (view.startsWith('custom:') || CATEGORIES.some((c) => c.key === view)) return categoryOf(d, settings?.customCategories ?? []) === view;
  return inView(d, view as View);
}

const VIEW_TITLES: Record<string, string> = {
  all: 'All downloads',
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

/* ------------------------------------------------------------------------------------------- */

const BUILT_IN: Record<string, string> = { sources: 'Sources', queues: 'Queues', categories: 'Categories', tags: 'Tags', tools: 'Tools' };
const TOOL_IDS = ['grabber', 'rss', 'stats', 'history', 'create', 'extension'];

const STATUSES: { id: string; hid: string; label: string; icon: LucideIcon }[] = [
  { id: 'all', hid: 'status:all', label: 'All downloads', icon: Layers },
  { id: 'running', hid: 'status:active', label: 'In progress', icon: DownloadIcon },
  { id: 'queued', hid: 'status:queued', label: 'Queued', icon: Clock },
  { id: 'paused', hid: 'status:paused', label: 'Paused', icon: Pause },
  { id: 'completed', hid: 'status:completed', label: 'Completed', icon: CheckCircle2 },
  { id: 'failed', hid: 'status:failed', label: 'Failed', icon: AlertCircle }
];

const KINDS: { id: Kind; label: string; icon: LucideIcon }[] = [
  { id: 'http', label: 'Direct links', icon: Link2 },
  { id: 'media', label: 'Media', icon: Film },
  { id: 'torrent', label: 'Torrents', icon: Magnet }
];

const CUSTOM_ICONS: Record<string, LucideIcon> = {
  folder: Folder,
  film: Film,
  music: Music,
  doc: FileText,
  archive: Archive,
  app: AppWindow,
  image: ImageIcon,
  file: FileIcon,
  link: Link2,
  magnet: Magnet
};

function tagHue(name: string): number {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

interface Row {
  id: string;
  label: string;
  short: string;
  icon: LucideIcon;
  on: boolean;
  go: () => void;
  count?: number;
  dot?: 'ok' | 'warn';
  /** Index into settings.customCategories when this row is a custom category. */
  edit?: number;
  title?: string;
  tool: boolean;
  /** Category id that downloads can be dropped on (video, custom:Name ...). */
  dropKey?: string;
  /** Icon colour (categories only). */
  color?: string;
}

interface MenuState {
  x: number;
  y: number;
  id: string;
  kind: 'item' | 'group' | 'status';
  gid: string;
  edit: number | null;
}

function NavButton({
  icon,
  label,
  n,
  active,
  onClick,
  dot,
  dropOver,
  onContextMenu,
  trailing,
  color
}: {
  icon: LucideIcon;
  label: string;
  n?: number;
  active: boolean;
  onClick: () => void;
  dot?: 'ok' | 'warn';
  dropOver?: boolean;
  onContextMenu?: (e: ReactMouseEvent) => void;
  trailing?: React.ReactNode;
  color?: string;
}) {
  return (
    <ListItemButton
      onClick={onClick}
      onContextMenu={onContextMenu}
      selected={active}
      aria-current={active ? 'page' : undefined}
      sx={(th) => ({
        gap: 2.5,
        py: 0.75,
        px: 2,
        mb: 0.25,
        borderRadius: '12px',
        outline: dropOver ? `2px solid ${th.vars.palette.brand.main}` : 'none',
        outlineOffset: -2,
        '&.Mui-selected, &.Mui-selected:hover': {
          bgcolor: th.vars.palette.background.paper,
          boxShadow: '0 1px 2px rgb(16 24 40 / .06), 0 2px 6px rgb(16 24 40 / .06)',
          ...th.applyStyles('dark', { boxShadow: 'none', bgcolor: th.vars.palette.background.muted })
        }
      })}
    >
      <IconBox icon={icon} size={26} active={active} color={color} />
      <Typography variant="body1" sx={{ flex: 1, minWidth: 0, fontWeight: active ? 650 : 500 }} noWrap>
        {label}
      </Typography>
      {dot ? (
        <Box
          aria-label={dot === 'ok' ? t('Connected') : t('Not connected')}
          role="img"
          sx={(th) => ({ width: 8, height: 8, borderRadius: '50%', bgcolor: dot === 'ok' ? th.vars.palette.success.main : th.vars.palette.warning.main })}
        />
      ) : (
        n !== undefined &&
        n > 0 && (
          <Typography variant="caption" color="text.secondary" className="tabular-nums">
            {count(n)}
          </Typography>
        )
      )}
      {trailing}
    </ListItemButton>
  );
}

function TileButton({ row, over }: { row: Row; over?: boolean }) {
  const Icon = row.icon;
  return (
    <ListItemButton
      onClick={row.go}
      selected={row.on}
      aria-current={row.on ? 'page' : undefined}
      sx={(th) => ({
        position: 'relative',
        flexDirection: 'column',
        gap: 0.5,
        height: 54,
        px: 1,
        borderRadius: '12px',
        justifyContent: 'center',
        outline: over ? `2px solid ${th.vars.palette.brand.main}` : 'none',
        '&.Mui-selected, &.Mui-selected:hover': { bgcolor: th.vars.palette.background.paper, boxShadow: '0 1px 2px rgb(16 24 40 / .06)', ...th.applyStyles('dark', { boxShadow: 'none', bgcolor: th.vars.palette.background.muted }) }
      })}
    >
      <Icon size={17} />
      <Typography variant="caption" noWrap sx={{ maxWidth: '100%', fontWeight: row.on ? 650 : 500 }}>
        {row.short}
      </Typography>
      {row.dot && (
        <Box sx={(th) => ({ position: 'absolute', top: 6, right: 6, width: 6, height: 6, borderRadius: '50%', bgcolor: row.dot === 'ok' ? th.vars.palette.success.main : th.vars.palette.warning.main })} />
      )}
    </ListItemButton>
  );
}

export function Sidebar({
  view,
  page,
  onView,
  onAdd,
  onCreateTorrent,
  onEditCategory
}: {
  view: View;
  page: Page;
  onView: (v: View) => void;
  onAdd: () => void;
  /** Opens the create-torrent dialog; the "Create torrent" shortcut is hidden when missing. */
  onCreateTorrent?: () => void;
  /** Opens the category dialog for a custom category index, or null for a new one. Falls back to Settings > Files. */
  onEditCategory?: (index: number | null) => void;
}) {
  const onDownloads = page === 'downloads';
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  const version = useApp((s) => s.version);
  useApp((s) => s.langRev);

  const customCategories = settings?.customCategories ?? [];
  const queues = settings?.queues ?? [];
  const hiddenList = settings?.sidebarHidden ?? [];
  const hidden = useMemo(() => new Set(hiddenList), [hiddenList]);
  const tiles = settings?.sidebarShortcuts === 'tiles';
  const contextMenuOn = settings?.sidebarContextMenu !== false;

  const go = (v: string) => {
    onView(v as View);
  };
  const toggleGo = (v: string) => go(onDownloads && view === v ? 'all' : v);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: downloads.length };
    for (const d of downloads) {
      c[d.status] = (c[d.status] ?? 0) + 1;
      c['kind:' + d.kind] = (c['kind:' + d.kind] ?? 0) + 1;
      const cat = 'cat:' + categoryOf(d, customCategories);
      c[cat] = (c[cat] ?? 0) + 1;
      if (d.status !== 'completed') {
        const q = 'queue:' + queueOf(d, queues);
        c[q] = (c[q] ?? 0) + 1;
      }
    }
    c.running = (c.active ?? 0) + (c.queued ?? 0);
    return c;
  }, [downloads, customCategories, queues]);

  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of downloads) for (const x of d.tags ?? []) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [downloads]);

  const [editMode, setEditMode] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [newCategory, setNewCategory] = useState<Record<string, string>>({});
  const [disk, setDisk] = useState<{ free: number; total: number } | null>(null);

  // Disk space of the download folder, refreshed when the folder or the number of finished downloads changes.
  const finished = downloads.filter((d) => d.status === 'completed').length;
  useEffect(() => {
    let live = true;
    api
      .diskSpace(settings?.downloadDir)
      .then((d) => live && setDisk(d))
      .catch(() => live && setDisk(null));
    return () => {
      live = false;
    };
  }, [settings?.downloadDir, finished]);

  /* ---- rows ---- */
  const rows = useMemo(() => {
    const map: Record<string, Row> = {};
    for (const k of KINDS) {
      const v = `kind:${k.id}`;
      map[v] = { id: v, label: t(k.label), short: t(k.label), icon: k.icon, on: onDownloads && view === (v as View), go: () => toggleGo(v), count: counts[v] ?? 0, tool: false };
    }
    for (const c of CATEGORIES) {
      map[`cat:${c.key}`] = { id: `cat:${c.key}`, label: t(c.label), short: t(c.label), icon: c.icon, on: onDownloads && view === c.key, go: () => toggleGo(c.key), count: counts[`cat:${c.key}`], tool: false, dropKey: c.key, color: c.color };
    }
    customCategories.forEach((c, i) => {
      const v = `custom:${c.name}`;
      map[`cat:${v}`] = {
        id: `cat:${v}`,
        label: c.name,
        short: c.name,
        icon: CUSTOM_ICONS[c.icon ?? ''] ?? Folder,
        color: customCategoryColor(c.name, c.icon),
        on: onDownloads && view === (v as View),
        go: () => toggleGo(v),
        count: counts[`cat:${v}`],
        edit: i,
        title: c.extensions.map((e) => '.' + e).join(' '),
        tool: false,
        dropKey: v
      };
    });
    const queueRow = (id: string, label: string, icon: LucideIcon, title?: string) => {
      const v = `queue:${id}`;
      map[v] = { id: v, label, short: label, icon, on: onDownloads && view === (v as View), go: () => toggleGo(v), count: counts[v], tool: false, dropKey: v, title };
    };
    queueRow('main', t('Main queue'), ListOrdered);
    for (const q of queues) {
      queueRow(q.id, q.name, q.scheduleEnabled ? CalendarClock : ListOrdered, q.scheduleEnabled ? `${q.start}${q.stopEnabled ? ' – ' + q.stop : ''}` : undefined);
    }
    const toolRow = (id: string, label: string, short: string, icon: LucideIcon, p: Page | null, action?: () => void, extra: Partial<Row> = {}) => {
      map[id] = { id, label: t(label), short: t(short), icon, on: p ? page === p : false, go: action ?? (() => goTo(p && page === p ? 'downloads' : p!)), tool: true, ...extra };
    };
    toolRow('grabber', 'Link grabber', 'Links', Link2, 'grabber');
    toolRow('rss', 'RSS', 'RSS', Rss, 'rss');
    if (settings?.rssEnabled === false) delete map.rss;
    if (settings?.showStats !== false) toolRow('stats', 'Statistics', 'Stats', BarChart3, 'stats');
    if (settings?.showHistory !== false && settings?.historyEnabled !== false) toolRow('history', 'History', 'History', History, 'history');
    if (onCreateTorrent) toolRow('create', 'Create torrent', 'Create', Magnet, null, onCreateTorrent);
    toolRow('extension', 'Browser extension', 'Extension', Puzzle, null, () => openSettings('browser'), { dot: settings?.trustedExtensions?.length ? 'ok' : 'warn' });
    return map;
    // toggleGo/go close over onView; they are recreated each render and read only current props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counts, customCategories, queues, onDownloads, view, page, settings?.rssEnabled, settings?.showStats, settings?.showHistory, settings?.historyEnabled, settings?.trustedExtensions, onCreateTorrent, onView]);

  /* ---- layout ---- */
  const allItems = useMemo(() => {
    const cats = [...CATEGORIES.map((c) => `cat:${c.key}`), ...customCategories.map((c) => `cat:custom:${c.name}`)];
    const order = (settings?.categoryOrder ?? []).map((o) => `cat:${o}`);
    const rank = (id: string) => (order.indexOf(id) === -1 ? order.length + cats.indexOf(id) : order.indexOf(id));
    return {
      sources: KINDS.map((k) => `kind:${k.id}`),
      queues: ['queue:main', ...queues.map((q) => `queue:${q.id}`)],
      categories: [...cats].sort((a, b) => rank(a) - rank(b)),
      tools: TOOL_IDS
    } as Record<string, string[]>;
  }, [customCategories, queues, settings?.categoryOrder]);

  const layout = useMemo<SidebarGroup[]>(() => {
    const known = new Set(Object.values(allItems).flat());
    const out: SidebarGroup[] = [];
    const groups = new Set<string>();
    const seen = new Set<string>();
    for (const g of settings?.sidebarLayout ?? []) {
      if (groups.has(g.id) || !(g.id in BUILT_IN || g.id.startsWith('g-'))) continue;
      groups.add(g.id);
      const items = g.id === 'tags' ? [] : (g.items ?? []).filter((i) => known.has(i) && !seen.has(i));
      items.forEach((i) => seen.add(i));
      out.push({ id: g.id, title: g.title ?? '', items, collapsed: !!g.collapsed });
    }
    for (const id of Object.keys(BUILT_IN)) if (!groups.has(id)) out.push({ id, title: '', items: [], collapsed: false });
    for (const [home, ids] of Object.entries(allItems)) {
      const g = out.find((x) => x.id === home)!;
      for (const i of ids) if (!seen.has(i)) g.items.push(i);
    }
    return out;
  }, [settings?.sidebarLayout, allItems]);

  const acceptsItems = (g: SidebarGroup) => g.id !== 'tags';
  const titleOf = (g: SidebarGroup) => (g.id in BUILT_IN ? t(BUILT_IN[g.id]) : g.title || t('New group'));
  const visibleRows = (g: SidebarGroup) => g.items.map((i) => rows[i]).filter((r) => r && (editMode || !hidden.has(r.id)));
  const groupShown = (g: SidebarGroup) => (editMode || !hidden.has(`group:${g.id}`)) && (g.id === 'tags' ? settings?.showTags !== false && tagCounts.length > 0 : g.id === 'queues' ? queues.length > 0 : true);

  const saveLayout = (next: SidebarGroup[]) => patchSettings({ sidebarLayout: next });
  const toggleHidden = (id: string) => patchSettings({ sidebarHidden: hiddenList.includes(id) ? hiddenList.filter((h) => h !== id) : [...hiddenList, id] });

  const toggleGroup = (id: string) => saveLayout(layout.map((g) => (g.id === id ? { ...g, collapsed: !g.collapsed } : g)));

  const moveItemBy = (id: string, delta: number) => {
    const next = layout.map((g) => ({ ...g, items: [...g.items] }));
    const g = next.find((x) => x.items.includes(id));
    if (!g) return;
    const vis = g.items.filter((i) => rows[i] && !hidden.has(i));
    const other = vis[vis.indexOf(id) + delta];
    if (!other) return;
    const a = g.items.indexOf(id);
    const b = g.items.indexOf(other);
    [g.items[a], g.items[b]] = [g.items[b], g.items[a]];
    saveLayout(next);
  };

  const moveItemTo = (id: string, gid: string, beforeId: string | null = null) => {
    const next = layout.map((g) => ({ ...g, items: g.items.filter((i) => i !== id) }));
    const target = next.find((g) => g.id === gid);
    if (!target || target.id === 'tags') return;
    const at = beforeId ? target.items.indexOf(beforeId) : -1;
    if (at >= 0) target.items.splice(at, 0, id);
    else target.items.push(id);
    target.collapsed = false;
    saveLayout(next);
  };

  const moveGroupBy = (gid: string, delta: number) => {
    const i = layout.findIndex((g) => g.id === gid);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= layout.length) return;
    const next = [...layout];
    [next[i], next[j]] = [next[j], next[i]];
    saveLayout(next);
  };

  const newGroup = async () => {
    const id = 'g-' + Date.now().toString(36);
    await saveLayout([...layout, { id, title: t('New group'), items: [], collapsed: false }]);
    setEditing(id);
    setEditText(t('New group'));
  };

  const finishRename = () => {
    const id = editing;
    setEditing(null);
    if (!id) return;
    const title = editText.trim().slice(0, 40);
    if (title) saveLayout(layout.map((g) => (g.id === id ? { ...g, title } : g)));
  };

  const removeGroup = (id: string) => saveLayout(layout.filter((g) => g.id !== id));

  const removeFromSidebar = async (id: string) => {
    setMenu(null);
    if (!hidden.has(id)) await toggleHidden(id);
    toast('info', t('Removed from the sidebar. The eye button at the bottom of the sidebar shows it again.'));
  };

  const editCategory = (index: number | null) => (onEditCategory ? onEditCategory(index) : openSettings('files'));

  const createCategoryIn = async (gid: string) => {
    const name = (newCategory[gid] ?? '').trim().slice(0, 40);
    const s = settings;
    if (!name || !s) return;
    const builtIn = CATEGORIES.some((c) => t(c.label).toLowerCase() === name.toLowerCase() || c.key === name.toLowerCase());
    if (builtIn || s.customCategories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      toast('error', t('A category with this name already exists'));
      return;
    }
    const id = `cat:custom:${name}`;
    const next = layout.map((g) => ({ ...g, items: g.id === gid ? [...g.items.filter((i) => i !== id), id] : g.items.filter((i) => i !== id) }));
    await patchSettings({ customCategories: [...s.customCategories, { name, extensions: [], folder: '', icon: 'folder' }], sidebarLayout: next });
    setNewCategory({ ...newCategory, [gid]: '' });
    toast('success', t('Category {name} added. Drag downloads onto it.', { name }));
  };

  /* ---- drag and drop ---- */
  const [drag, setDrag] = useState<{ kind: 'item' | 'group'; id: string } | null>(null);
  const [itemDrop, setItemDrop] = useState<{ gid: string; beforeId: string | null } | null>(null);
  const [groupDrop, setGroupDrop] = useState<{ id: string; after: boolean } | null>(null);
  const [catDrop, setCatDrop] = useState<string | null>(null);
  const suppressClick = useRef(false);

  const endDrag = () => {
    setDrag(null);
    setItemDrop(null);
    setGroupDrop(null);
    setCatDrop(null);
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
  };

  const dropDownloads = async (ids: string[], category: string) => {
    if (category.startsWith('queue:')) {
      const q = category.slice(6);
      await run(() => api.setQueue(ids, q === 'main' ? null : q));
      toast('success', t('{count} moved to the queue {name}', { count: ids.length, name: viewTitle(category) }));
      return;
    }
    const auto = ids.filter((id) => {
      const d = downloads.find((x) => x.id === id);
      if (!d) return false;
      const dot = d.name.lastIndexOf('.');
      const ext = dot > 0 ? d.name.slice(dot + 1).toLowerCase() : '';
      const custom = ext ? customCategories.find((c) => c.extensions.includes(ext)) : undefined;
      return (custom ? `custom:${custom.name}` : d.category) === category;
    });
    const chosen = ids.filter((id) => !auto.includes(id));
    if (chosen.length) await run(() => api.setDownloadCategory(chosen, category));
    if (auto.length) await run(() => api.setDownloadCategory(auto, null));
    const name = category.startsWith('custom:') ? category.slice(7) : t(CATEGORIES.find((c) => c.key === category)?.label ?? category);
    toast('success', t('{count} moved to {name}', { count: ids.length, name }));
  };

  // Rows dragged with the pointer from the download table (see DownloadTable onPointerDown).
  const dropRef = useRef(dropDownloads);
  dropRef.current = dropDownloads;
  useEffect(() => {
    const over = (e: Event) => setCatDrop((e as CustomEvent<string | null>).detail);
    const drop = (e: Event) => {
      const { ids, key } = (e as CustomEvent<{ ids: string[]; key: string }>).detail;
      setCatDrop(null);
      if (ids.length) void dropRef.current(ids, key);
    };
    window.addEventListener(ROW_DRAG_OVER, over);
    window.addEventListener(ROW_DROP, drop);
    return () => {
      window.removeEventListener(ROW_DRAG_OVER, over);
      window.removeEventListener(ROW_DROP, drop);
    };
  }, []);

  const rowDragOver = (e: DragEvent, row: Row, gid: string, horizontal: boolean) => {
    if (e.dataTransfer.types.includes(DRAG_MIME)) {
      if (row.dropKey) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setCatDrop(row.dropKey);
      }
      return;
    }
    if (drag?.kind !== 'item' || row.id === drag.id) return;
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const before = horizontal ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
    const g = layout.find((x) => x.id === gid);
    const vis = g ? g.items.filter((i) => rows[i] && !hidden.has(i) && i !== drag.id) : [];
    const at = vis.indexOf(row.id);
    setItemDrop({ gid, beforeId: before ? row.id : (vis[at + 1] ?? null) });
  };

  const rowDrop = async (e: DragEvent, row: Row) => {
    if (e.dataTransfer.types.includes(DRAG_MIME)) {
      if (!row.dropKey) return;
      e.preventDefault();
      setCatDrop(null);
      try {
        const ids = JSON.parse(e.dataTransfer.getData(DRAG_MIME)) as string[];
        if (Array.isArray(ids) && ids.length) await dropDownloads(ids, row.dropKey);
      } catch {
        /* not our payload */
      }
      return;
    }
    if (drag?.kind === 'item' && itemDrop) {
      e.preventDefault();
      e.stopPropagation();
      moveItemTo(drag.id, itemDrop.gid, itemDrop.beforeId);
    }
    endDrag();
  };

  const sectionDragOver = (e: DragEvent, g: SidebarGroup) => {
    if (drag?.kind === 'item' && acceptsItems(g)) {
      e.preventDefault();
      setItemDrop((cur) => (cur && cur.gid === g.id ? cur : { gid: g.id, beforeId: null }));
    } else if (drag?.kind === 'group' && drag.id !== g.id) {
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      setGroupDrop({ id: g.id, after: e.clientY > r.top + r.height / 2 });
    }
  };

  const sectionDrop = (e: DragEvent, g: SidebarGroup) => {
    if (drag?.kind === 'item' && itemDrop && acceptsItems(g)) {
      e.preventDefault();
      moveItemTo(drag.id, itemDrop.gid, itemDrop.beforeId);
    } else if (drag?.kind === 'group' && groupDrop) {
      e.preventDefault();
      const from = layout.findIndex((x) => x.id === drag.id);
      const next = [...layout];
      const [moved] = next.splice(from, 1);
      const to = next.findIndex((x) => x.id === groupDrop.id);
      next.splice(groupDrop.after ? to + 1 : to, 0, moved);
      saveLayout(next);
    }
    endDrag();
  };

  /* ---- context menu ---- */
  const openMenu = (e: ReactMouseEvent, kind: MenuState['kind'], id: string, gid = '', edit: number | null = null) => {
    if (!contextMenuOn || editMode) return;
    e.preventDefault();
    e.stopPropagation();
    setMoveOpen(false);
    setMenu({ x: e.clientX, y: e.clientY, id, kind, gid, edit });
  };
  const menuRun = (fn: () => unknown) => {
    setMenu(null);
    fn();
  };

  const eye = (id: string) => {
    const off = hidden.has(id);
    const label = off ? t('Show on the main screen') : t('Hide from the main screen');
    return (
      <Tooltip title={label}>
        <IconButton
          size="small"
          aria-label={label}
          aria-pressed={!off}
          onClick={(e) => {
            e.stopPropagation();
            toggleHidden(id);
          }}
          sx={{ p: 0.5, ml: 0.5 }}
        >
          {off ? <EyeOff size={14} /> : <Eye size={14} />}
        </IconButton>
      </Tooltip>
    );
  };

  const dropLine = (key: string) => <Box key={key} sx={(th) => ({ mx: 2, my: 0.25, height: 2, borderRadius: 1, bgcolor: th.vars.palette.brand.main })} />;

  const renderRow = (row: Row, gid: string, asTile: boolean) => {
    const faded = editMode && hidden.has(row.id);
    const draggable = !editMode;
    return (
      <Box
        key={row.id}
        data-item={row.id}
        data-drop-key={row.dropKey ?? undefined}
        draggable={draggable}
        onDragStart={(e: DragEvent) => {
          e.dataTransfer.setData(ITEM_MIME, row.id);
          e.dataTransfer.effectAllowed = 'move';
          setDrag({ kind: 'item', id: row.id });
        }}
        onDragEnd={endDrag}
        onDragOver={(e: DragEvent) => rowDragOver(e, row, gid, asTile)}
        onDragLeave={() => catDrop === row.dropKey && setCatDrop(null)}
        onDrop={(e: DragEvent) => rowDrop(e, row)}
        title={row.title}
        sx={{ position: 'relative', opacity: faded || (drag?.kind === 'item' && drag.id === row.id) ? 0.45 : 1 }}
      >
        {asTile ? (
          <Box onContextMenu={(e) => openMenu(e, 'item', row.id, gid, row.edit ?? null)} sx={{ position: 'relative' }}>
            <TileButton row={{ ...row, go: () => !suppressClick.current && row.go() }} over={itemDrop?.gid === gid && itemDrop.beforeId === row.id} />
            {editMode && <Box sx={{ position: 'absolute', top: 0, right: 0 }}>{eye(row.id)}</Box>}
          </Box>
        ) : (
          <NavButton
            icon={row.icon}
            color={row.color}
            label={row.label}
            n={row.count}
            dot={row.dot}
            active={row.on}
            dropOver={catDrop === row.dropKey && !!row.dropKey}
            onClick={() => !suppressClick.current && row.go()}
            onContextMenu={(e) => openMenu(e, 'item', row.id, gid, row.edit ?? null)}
            trailing={
              editMode ? (
                eye(row.id)
              ) : row.edit !== undefined ? (
                <Tooltip title={t('Edit category')}>
                  <IconButton
                    size="small"
                    aria-label={t('Edit category')}
                    onClick={(e) => {
                      e.stopPropagation();
                      editCategory(row.edit!);
                    }}
                    sx={{ p: 0.5, display: 'none', '.MuiListItemButton-root:hover &, &:focus-visible': { display: 'inline-flex' } }}
                  >
                    <Pencil size={13} />
                  </IconButton>
                </Tooltip>
              ) : undefined
            }
          />
        )}
      </Box>
    );
  };

  const menuGroup = menu ? layout.find((g) => g.id === menu.gid) : undefined;
  const menuGroupIndex = menu ? layout.findIndex((g) => g.id === menu.gid) : -1;
  const customGroup = menu?.kind === 'group' && menu.gid.startsWith('g-') ? menuGroup : undefined;
  const pos = (() => {
    if (!menu || menu.kind !== 'item' || !menuGroup) return null;
    const vis = menuGroup.items.filter((i) => rows[i] && !hidden.has(i));
    return { index: vis.indexOf(menu.id), count: vis.length };
  })();
  const usedPct = disk && disk.total ? ((disk.total - disk.free) / disk.total) * 100 : 0;

  const groupHeading = (g: SidebarGroup, n: number) => (
    <Flex
      direction="row"
      alignItems="center"
      onContextMenu={(e) => openMenu(e, 'group', `group:${g.id}`, g.id)}
      sx={{ px: 1, mt: 3, mb: 1, minHeight: 24, '&:hover .grip, &:hover .hover-actions': { opacity: 1 } }}
    >
      <Box
        className="grip"
        draggable
        onDragStart={(e: DragEvent) => {
          e.stopPropagation();
          e.dataTransfer.setData(GROUP_MIME, g.id);
          e.dataTransfer.effectAllowed = 'move';
          setDrag({ kind: 'group', id: g.id });
        }}
        onDragEnd={endDrag}
        aria-label={t('Drag to reorder')}
        title={t('Drag to reorder')}
        sx={{ opacity: 0, cursor: 'grab', display: 'flex', color: 'text.secondary', ml: -0.5, mr: 0.5 }}
      >
        <GripVertical size={14} />
      </Box>
      {editing === g.id ? (
        <TextField
          autoFocus
          size="small"
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          onBlur={finishRename}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finishRename();
            if (e.key === 'Escape') setEditing(null);
          }}
          slotProps={{ htmlInput: { maxLength: 40, 'aria-label': t('Rename group') } }}
          sx={{ flex: 1 }}
        />
      ) : (
        <Box
          component="button"
          type="button"
          onClick={() => !suppressClick.current && toggleGroup(g.id)}
          aria-expanded={!g.collapsed}
          title={g.collapsed ? t('Show') : t('Hide')}
          sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.5, border: 0, bgcolor: 'transparent', p: 0, cursor: 'pointer', color: 'text.secondary', font: 'inherit', textAlign: 'start' }}
        >
          <Typography variant="caption" component="h2" noWrap color="text.secondary">
            {titleOf(g)}
          </Typography>
          {g.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
          {g.collapsed && (
            <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ ml: 'auto', pr: 1 }}>
              {n}
            </Typography>
          )}
        </Box>
      )}
      {editMode ? (
        eye(`group:${g.id}`)
      ) : g.id === 'categories' ? (
        <Tooltip title={t('Add category')}>
          <IconButton size="small" aria-label={t('Add category')} onClick={() => editCategory(null)} sx={{ p: 0.5 }}>
            <Plus size={14} />
          </IconButton>
        </Tooltip>
      ) : g.id.startsWith('g-') && editing !== g.id ? (
        <Flex direction="row" className="hover-actions" sx={{ opacity: 0 }}>
          <Tooltip title={t('Rename group')}>
            <IconButton
              size="small"
              aria-label={t('Rename group')}
              onClick={() => {
                setEditing(g.id);
                setEditText(g.title);
              }}
              sx={{ p: 0.5 }}
            >
              <Pencil size={13} />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('Remove group')}>
            <IconButton size="small" aria-label={t('Remove group')} onClick={() => removeGroup(g.id)} sx={{ p: 0.5 }}>
              <X size={13} />
            </IconButton>
          </Tooltip>
        </Flex>
      ) : null}
    </Flex>
  );

  return (
    <Box
      component="nav"
      aria-label={t('Downloads')}
      sx={{ width: SIDEBAR_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column', height: '100%', px: 3, pt: 4, pb: 3 }}
    >
      <Flex direction="row" alignItems="center" spacing={2.5} sx={{ px: 1.5, mb: 5, color: 'text.primary' }}>
        <SegirtMark size={30} />
        <Typography sx={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>Segirt</Typography>
      </Flex>

      <Button variant="contained" size="large" startIcon={<Plus size={18} />} onClick={onAdd} sx={{ mb: 4, justifyContent: 'flex-start' }}>
        <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>
          {t('Add link')}
        </Box>
        <Box component="span" sx={{ opacity: 0.6, fontSize: 12, fontWeight: 500 }}>
          Ctrl+N
        </Box>
      </Button>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1, px: 1 }}>
        <List disablePadding>
          {STATUSES.filter((s) => editMode || s.id === 'all' || !hidden.has(s.hid)).map((s) => (
            <Box key={s.id} sx={{ opacity: editMode && hidden.has(s.hid) ? 0.45 : 1 }}>
              <NavButton
                icon={s.icon}
                label={t(s.label)}
                n={counts[s.id]}
                active={onDownloads && view === s.id}
                onClick={() => go(s.id)}
                onContextMenu={(e) => openMenu(e, 'status', s.hid)}
                trailing={editMode && s.id !== 'all' ? eye(s.hid) : undefined}
              />
            </Box>
          ))}
        </List>

        {layout.map((g) => {
          if (!groupShown(g) && !(acceptsItems(g) && drag?.kind === 'item')) return null;
          const list = visibleRows(g);
          const asTiles = tiles && list.length > 0 && list.every((r) => r.tool);
          const dropHere = itemDrop?.gid === g.id && drag?.kind === 'item' && !asTiles;
          const dropAtEnd = dropHere && itemDrop?.beforeId === null;
          const lifted = drag?.kind === 'group' && drag.id === g.id;
          return (
            <Box
              component="section"
              key={g.id}
              data-group={g.id}
              onDragOver={(e: DragEvent) => sectionDragOver(e, g)}
              onDrop={(e: DragEvent) => sectionDrop(e, g)}
              sx={(th) => ({
                position: 'relative',
                opacity: (editMode && hidden.has(`group:${g.id}`)) || lifted ? 0.45 : 1,
                borderRadius: '12px',
                ...(itemDrop?.gid === g.id && drag?.kind === 'item' && drag.id && !layout.find((x) => x.id === g.id)?.items.includes(drag.id) ? { outline: `1px solid ${th.vars.palette.brand.main}`, outlineOffset: 2 } : {}),
                ...(groupDrop?.id === g.id ? (groupDrop.after ? { borderBottom: `2px solid ${th.vars.palette.brand.main}` } : { borderTop: `2px solid ${th.vars.palette.brand.main}` }) : {})
              })}
            >
              {groupHeading(g, g.id === 'tags' ? tagCounts.length : list.length)}
              {!g.collapsed &&
                (g.id === 'tags' ? (
                  <List disablePadding>
                    {tagCounts.map(([tag, n]) => {
                      const v = `tag:${tag}`;
                      const on = onDownloads && view === (v as View);
                      return (
                        <ListItemButton
                          key={tag}
                          selected={on}
                          onClick={() => toggleGo(v)}
                          sx={(th) => ({
                            gap: 2.5,
                            py: 0.75,
                            px: 2,
                            mb: 0.25,
                            borderRadius: '12px',
                            '&.Mui-selected, &.Mui-selected:hover': { bgcolor: th.vars.palette.background.paper, boxShadow: '0 1px 2px rgb(16 24 40 / .06)', ...th.applyStyles('dark', { boxShadow: 'none', bgcolor: th.vars.palette.background.muted }) }
                          })}
                        >
                          <Box sx={{ width: 26, display: 'grid', placeItems: 'center' }}>
                            <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: `hsl(${tagHue(tag)} 65% 50%)` }} />
                          </Box>
                          <Typography variant="body1" noWrap sx={{ flex: 1, fontWeight: on ? 650 : 500 }}>
                            {tag}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" className="tabular-nums">
                            {count(n)}
                          </Typography>
                        </ListItemButton>
                      );
                    })}
                  </List>
                ) : (
                  <Box sx={asTiles ? { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 } : undefined}>
                    {list.flatMap((row) => {
                      const els = [];
                      if (dropHere && itemDrop?.beforeId === row.id) els.push(dropLine('line-' + row.id));
                      els.push(renderRow(row, g.id, asTiles));
                      return els;
                    })}
                    {dropAtEnd && dropLine('line-end')}
                    {!list.length && acceptsItems(g) && (
                      <Box sx={(th) => ({ border: `1px dashed ${th.vars.palette.line.strong}`, borderRadius: '10px', px: 2, py: 1.5 })}>
                        <TextField
                          size="small"
                          fullWidth
                          value={newCategory[g.id] ?? ''}
                          onChange={(e) => setNewCategory({ ...newCategory, [g.id]: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') createCategoryIn(g.id);
                            else if (e.key === 'Escape') setNewCategory({ ...newCategory, [g.id]: '' });
                          }}
                          placeholder={t('New category name…')}
                          slotProps={{ htmlInput: { maxLength: 40, 'aria-label': t('New category name…') } }}
                        />
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                          {t('Press Enter to add it here, or drag items into this group')}
                        </Typography>
                      </Box>
                    )}
                  </Box>
                ))}
            </Box>
          );
        })}

        {/* Customising lives behind one small button; new groups and reset only show while editing. */}
        <Flex direction="row" alignItems="center" spacing={0.5} sx={{ mt: 3, mb: 1 }}>
          {editMode && (
            <Button size="small" startIcon={<Plus size={14} />} onClick={newGroup} sx={{ flex: 1, justifyContent: 'flex-start', color: 'text.secondary' }}>
              {t('New group')}
            </Button>
          )}
          {editMode && !!settings?.sidebarLayout?.length && (
            <Tooltip title={t('Reset the sidebar layout')}>
              <IconButton size="small" aria-label={t('Reset the sidebar layout')} onClick={() => setConfirmReset(true)}>
                <RefreshCw size={15} />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={editMode ? t('Done') : hidden.size ? t('Show hidden items ({count})', { count: hidden.size }) : t('Show or hide items')}>
            <IconButton
              size="small"
              aria-label={editMode ? t('Done') : t('Show or hide items')}
              aria-pressed={editMode}
              onClick={() => setEditMode(!editMode)}
              color={editMode ? 'primary' : 'default'}
              sx={{ ml: editMode ? 0 : 'auto', color: editMode ? undefined : 'text.secondary' }}
            >
              {editMode ? <Check size={16} /> : <SlidersHorizontal size={15} />}
            </IconButton>
          </Tooltip>
        </Flex>
        {editMode && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2, pb: 2 }}>
            {t('Use the eye buttons to hide groups and items you do not need. Hidden ones stay here, faded, so you can show them again.')}
          </Typography>
        )}
      </Box>

      <Divider sx={{ mt: 2 }} />
      <List disablePadding sx={{ pt: 2 }}>
        <NavButton icon={SettingsIcon} label={t('Settings')} active={page === 'settings'} onClick={() => openSettings()} />
      </List>
      {disk && disk.total > 0 && (
        <Box sx={{ px: 2, pt: 1.5 }}>
          <Flex direction="row" justifyContent="space-between" sx={{ mb: 0.75 }}>
            <Typography variant="caption" color="text.secondary">
              {t('Downloads')}
            </Typography>
            <Typography variant="caption" color="text.secondary" className="tabular-nums">
              {bytes(disk.free)} {t('free')}
            </Typography>
          </Flex>
          <LinearProgress variant="determinate" color={usedPct > 90 ? 'error' : 'brand'} value={usedPct} aria-label={t('Disk space used')} />
        </Box>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ px: 2, pt: 1.5 }}>
        {version ? `Segirt ${version}` : ''}
      </Typography>

      {/* Context menu */}
      <Menu open={!!menu} onClose={() => setMenu(null)} anchorReference="anchorPosition" anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined} slotProps={{ paper: { sx: { width: 244, maxHeight: '80vh' } } }}>
        {menu && (menu.kind === 'item' || menu.kind === 'status') && (
          <MenuItem
            onClick={() =>
              menuRun(() => {
                if (menu.kind === 'status') go(STATUSES.find((s) => s.hid === menu.id)?.id ?? 'all');
                else rows[menu.id]?.go();
              })
            }
          >
            <ListItemIcon>
              <ChevronRight size={16} />
            </ListItemIcon>
            <ListItemText>{t('Open')}</ListItemText>
          </MenuItem>
        )}
        {menu && menu.kind === 'item' && menuGroup && pos && [
          <Divider key="d1" />,
          <MenuItem key="up" disabled={pos.index === 0} onClick={() => menuRun(() => moveItemBy(menu.id, -1))}>
            <ListItemIcon>
              <ChevronUp size={16} />
            </ListItemIcon>
            <ListItemText>{t('Move up')}</ListItemText>
          </MenuItem>,
          <MenuItem key="down" disabled={pos.index === pos.count - 1} onClick={() => menuRun(() => moveItemBy(menu.id, 1))}>
            <ListItemIcon>
              <ChevronDown size={16} />
            </ListItemIcon>
            <ListItemText>{t('Move down')}</ListItemText>
          </MenuItem>,
          <MenuItem key="move" onClick={() => setMoveOpen(!moveOpen)}>
            <ListItemIcon>
              <FolderOpen size={16} />
            </ListItemIcon>
            <ListItemText>{t('Move to group')}</ListItemText>
          </MenuItem>,
          ...(moveOpen
            ? layout
                .filter((g) => acceptsItems(g) && g.id !== menu.gid)
                .map((g) => (
                  <MenuItem key={'to-' + g.id} sx={{ pl: 9 }} onClick={() => menuRun(() => moveItemTo(menu.id, g.id))}>
                    <ListItemIcon>
                      <ListIcon size={15} />
                    </ListItemIcon>
                    <ListItemText>{titleOf(g)}</ListItemText>
                  </MenuItem>
                ))
            : []),
          ...(menu.edit !== null
            ? [
                <MenuItem key="edit" onClick={() => menuRun(() => editCategory(menu.edit))}>
                  <ListItemIcon>
                    <Pencil size={16} />
                  </ListItemIcon>
                  <ListItemText>{t('Edit category')}</ListItemText>
                </MenuItem>
              ]
            : [])
        ]}
        {menu && menu.kind === 'group' && menuGroup && [
          <MenuItem key="collapse" onClick={() => menuRun(() => toggleGroup(menuGroup.id))}>
            <ListItemIcon>{menuGroup.collapsed ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</ListItemIcon>
            <ListItemText>{menuGroup.collapsed ? t('Expand group') : t('Collapse group')}</ListItemText>
          </MenuItem>,
          <MenuItem key="gup" disabled={menuGroupIndex === 0} onClick={() => menuRun(() => moveGroupBy(menuGroup.id, -1))}>
            <ListItemIcon>
              <ChevronUp size={16} />
            </ListItemIcon>
            <ListItemText>{t('Move group up')}</ListItemText>
          </MenuItem>,
          <MenuItem key="gdown" disabled={menuGroupIndex === layout.length - 1} onClick={() => menuRun(() => moveGroupBy(menuGroup.id, 1))}>
            <ListItemIcon>
              <ChevronDown size={16} />
            </ListItemIcon>
            <ListItemText>{t('Move group down')}</ListItemText>
          </MenuItem>,
          ...(menuGroup.id === 'categories'
            ? [
                <MenuItem key="addcat" onClick={() => menuRun(() => editCategory(null))}>
                  <ListItemIcon>
                    <Plus size={16} />
                  </ListItemIcon>
                  <ListItemText>{t('Add category')}</ListItemText>
                </MenuItem>
              ]
            : []),
          ...(customGroup
            ? [
                <MenuItem
                  key="rename"
                  onClick={() =>
                    menuRun(() => {
                      setEditing(customGroup.id);
                      setEditText(customGroup.title);
                    })
                  }
                >
                  <ListItemIcon>
                    <Pencil size={16} />
                  </ListItemIcon>
                  <ListItemText>{t('Rename group')}</ListItemText>
                </MenuItem>,
                <MenuItem key="delgroup" onClick={() => menuRun(() => removeGroup(customGroup.id))} sx={(th) => ({ color: th.vars.palette.error.main })}>
                  <ListItemIcon sx={{ color: 'inherit' }}>
                    <Trash2 size={16} />
                  </ListItemIcon>
                  <ListItemText>{t('Delete group')}</ListItemText>
                </MenuItem>
              ]
            : []),
          <MenuItem key="newgroup" onClick={() => menuRun(newGroup)}>
            <ListItemIcon>
              <Plus size={16} />
            </ListItemIcon>
            <ListItemText>{t('New group')}</ListItemText>
          </MenuItem>
        ]}
        {menu && <Divider />}
        {menu && menu.id !== 'status:all' && (
          <MenuItem onClick={() => removeFromSidebar(menu.id)}>
            <ListItemIcon>
              <EyeOff size={16} />
            </ListItemIcon>
            <ListItemText>{menu.kind === 'group' ? t('Remove group from the sidebar') : t('Remove from the sidebar')}</ListItemText>
          </MenuItem>
        )}
        {menu && (
          <MenuItem onClick={() => menuRun(() => setEditMode(true))}>
            <ListItemIcon>
              <Eye size={16} />
            </ListItemIcon>
            <ListItemText>{hidden.size ? t('Show hidden items ({count})', { count: hidden.size }) : t('Show or hide items')}</ListItemText>
          </MenuItem>
        )}
        {menu && menu.kind === 'group' && !!settings?.sidebarLayout?.length && (
          <MenuItem onClick={() => menuRun(() => setConfirmReset(true))}>
            <ListItemIcon>
              <RefreshCw size={16} />
            </ListItemIcon>
            <ListItemText>{t('Reset the sidebar layout')}</ListItemText>
          </MenuItem>
        )}
      </Menu>

      <Dialog open={confirmReset} onClose={() => setConfirmReset(false)} maxWidth="xs" fullWidth aria-labelledby="reset-sidebar-title">
        <DialogTitle id="reset-sidebar-title">{t('Reset the sidebar layout')}</DialogTitle>
        <DialogContent>
          <Typography variant="body1">{t('Reset the sidebar layout? Your own groups are removed and every item goes back to its original group and order. Downloads and categories are not changed.')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => setConfirmReset(false)}>
            {t('Cancel')}
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirmReset(false);
              saveLayout([]);
            }}
          >
            {t('Reset')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
