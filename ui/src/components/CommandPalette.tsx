import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Dialog, InputBase, Typography } from '@mui/material';
import {
  Archive,
  BarChart3,
  Code,
  Info,
  EyeOff,
  File as FileIcon,
  FolderTree,
  Film,
  Gauge,
  Globe,
  History,
  KeyRound,
  Layers,
  Link2,
  ListOrdered,
  Lock,
  Magnet,
  Moon,
  Palette,
  Pause,
  PencilRuler,
  Play,
  Plus,
  Power,
  Rss,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Square,
  Turtle,
  ArrowDownUp,
  Bell,
  FileCheck2,
  Bot,
  Hash,
  Network,
  PackageOpen,
  Puzzle,
  Smartphone,
  FolderPlus
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { getState, goTo, openAdd, openSettings, patchSettings, run, selectDownload, useApp } from '../lib/store';
import { shadow } from '../theme';
import { Flex } from './Flex';
import { Kbd } from './common';

interface Item {
  id: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  keys?: string;
  run: () => void;
}

const OPEN_EVENT = 'segirt:palette';

/** Opens (or toggles) the palette from anywhere, e.g. a toolbar button. */
export function openPalette() {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

export interface CommandPaletteProps {
  /** Called by "All downloads" so the app can reset its view filter and search. */
  onResetView?: () => void;
  /** Opens the app's create-torrent dialog. The action is hidden when missing. */
  onCreateTorrent?: () => void;
  /** Opens the new-category dialog. Falls back to the Files settings when missing. */
  onNewCategory?: () => void;
  /**
   * Also bind the global shortcuts the app does not bind itself: Ctrl+Shift+P pause all,
   * Ctrl+Shift+R resume all, Ctrl+L link grabber, Ctrl+H history. Default true.
   * Ctrl+N, Ctrl+F and Ctrl+, stay with App.tsx.
   */
  shortcuts?: boolean;
}

// Section ids and English labels mirror SettingsView.tsx.
const SETTINGS_SECTIONS: [string, string, LucideIcon][] = [
  ['appearance', 'Appearance', Palette],
  ['general', 'Startup & Shutdown', Power],
  ['notices', 'Notifications', Bell],
  ['privacy', 'Privacy', EyeOff],
  ['backup', 'Backup & restore', Archive],
  ['files', 'Files', FolderTree],
  ['rules', 'Rename & move rules', PencilRuler],
  ['extract', 'Archives', PackageOpen],
  ['integrity', 'Integrity (SHA-256)', Hash],
  ['security', 'Security', ShieldCheck],
  ['virustotal', 'VirusTotal', FileCheck2],
  ['automation', 'When Downloads Finish', Bot],
  ['connection', 'Connection', Link2],
  ['network', 'Proxy & DNS', Network],
  ['transfer', 'Transfer', ArrowDownUp],
  ['scheduler', 'Queue and schedule', ListOrdered],
  ['sitelimits', 'Per-site limits', Gauge],
  ['siterules', 'Site rules', Code],
  ['logins', 'Site logins', KeyRound],
  ['captcha', 'CAPTCHAs', Lock],
  ['browser', 'Browser Integration', Globe],
  ['media', 'Media (yt-dlp)', Film],
  ['torrent', 'Torrent', Magnet],
  ['rss', 'RSS Feeds', Rss],
  ['remote', 'Remote control', Smartphone],
  ['components', 'Components', Puzzle],
  ['about', 'About', Info]
];

function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

export function CommandPalette({ onResetView, onCreateTorrent, onNewCategory, shortcuts = true }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const downloads = useApp((s) => s.downloads);
  useApp((s) => s.langRev);
  const listRef = useRef<HTMLDivElement>(null);

  // Open: Ctrl+K or Ctrl+P (as upstream), plus the optional extra global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (getState().settings?.shortcutsEnabled === false) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && (k === 'k' || (k === 'p' && !e.shiftKey))) {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (!shortcuts || !ctrl || e.altKey || typing(e)) return;
      if (e.shiftKey && k === 'p') {
        e.preventDefault();
        run(() => api.pauseAll());
      } else if (e.shiftKey && k === 'r') {
        e.preventDefault();
        run(() => api.resumeAll());
      } else if (!e.shiftKey && k === 'l') {
        e.preventDefault();
        goTo('grabber');
      } else if (!e.shiftKey && k === 'h') {
        e.preventDefault();
        goTo('history');
      }
    };
    const onOpen = () => setOpen((o) => !o);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [shortcuts]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
    }
  }, [open]);

  const actions: Item[] = useMemo(() => {
    const list: (Item | null)[] = [
      { id: 'new', label: t('New download'), icon: Plus, keys: 'Ctrl+N', run: () => openAdd(null) },
      { id: 'pause', label: t('Pause all'), icon: Pause, keys: 'Ctrl+Shift+P', run: () => void run(() => api.pauseAll()) },
      { id: 'resume', label: t('Resume all'), icon: Play, keys: 'Ctrl+Shift+R', run: () => void run(() => api.resumeAll()) },
      { id: 'stop', label: t('Stop all (also stops seeding torrents)'), icon: Square, run: () => void run(() => api.stopAll()) },
      {
        id: 'downloads',
        label: t('All downloads'),
        icon: Layers,
        run: () => {
          goTo('downloads');
          onResetView?.();
        }
      },
      { id: 'grabber', label: t('Link grabber'), icon: Link2, keys: 'Ctrl+L', run: () => goTo('grabber') },
      { id: 'search', label: t('Torrent search'), icon: Search, run: () => goTo('search') },
      { id: 'rss', label: t('RSS Feeds'), icon: Rss, run: () => goTo('rss') },
      { id: 'stats', label: t('Statistics'), icon: BarChart3, run: () => goTo('stats') },
      { id: 'history', label: t('Download history'), icon: History, keys: 'Ctrl+H', run: () => goTo('history') },
      onCreateTorrent ? { id: 'create', label: t('Create torrent'), icon: Magnet, run: onCreateTorrent } : null,
      { id: 'category', label: t('New category'), icon: FolderPlus, run: () => (onNewCategory ? onNewCategory() : openSettings('files')) },
      {
        id: 'theme',
        label: t('Switch between light and dark theme'),
        icon: Moon,
        run: () => {
          const cur = getState().settings?.theme ?? 'system';
          const dark = cur === 'dark' || (cur === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
          void patchSettings({ theme: dark ? 'light' : 'dark' });
        }
      },
      {
        id: 'turtle',
        label: t('Turn alternative speed limits on or off'),
        icon: Turtle,
        run: () => void patchSettings({ altSpeedEnabled: !getState().settings?.altSpeedEnabled })
      },
      { id: 's-settings', label: t('Settings'), icon: SettingsIcon, keys: 'Ctrl+,', run: () => openSettings() },
      ...SETTINGS_SECTIONS.map(([id, label, icon]) => ({ id: 's-' + id, label: t(label), hint: t('Settings'), icon, run: () => openSettings(id) }))
    ];
    return list.filter((x): x is Item => !!x);
    // langRev re-renders on language change; handlers read fresh state at call time.
  }, [onResetView, onCreateTorrent, onNewCategory]);

  const results = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const acts = q ? actions.filter((a) => a.label.toLocaleLowerCase().includes(q) || (a.hint ?? '').toLocaleLowerCase().includes(q)) : actions;
    const dls: Item[] = q
      ? downloads
          .filter((d) => d.name.toLocaleLowerCase().includes(q) || (d.tags ?? []).some((x) => x.toLocaleLowerCase().includes(q)))
          .slice(0, 8)
          .map((d) => ({
            id: 'd-' + d.id,
            label: d.name,
            hint: t('Download'),
            icon: d.kind === 'torrent' ? Magnet : d.kind === 'media' ? Film : FileIcon,
            run: () => selectDownload(d.id)
          }))
      : [];
    return [...acts, ...dls].slice(0, 40);
  }, [query, actions, downloads]);

  const active = Math.min(index, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    setOpen(false);
    item.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex(Math.min(results.length - 1, active + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex(Math.max(0, active - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[active]);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      fullWidth
      maxWidth="sm"
      aria-label={t('Command palette')}
      slotProps={{ paper: { sx: { alignSelf: 'flex-start', mt: '12vh', boxShadow: shadow.dialog, overflow: 'hidden' } } }}
    >
      <Flex direction="row" alignItems="center" spacing={2.5} sx={(th) => ({ px: 4, height: 52, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
        <Search size={16} />
        <InputBase
          autoFocus
          fullWidth
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={t('Type a command, a setting or a download…')}
          inputProps={{ 'aria-label': t('Type a command, a setting or a download…'), role: 'combobox', 'aria-expanded': true, 'aria-controls': 'palette-list', 'aria-activedescendant': results[active] ? `palette-${results[active].id}` : undefined }}
          sx={{ flex: 1, fontSize: 15 }}
        />
        <Kbd>Esc</Kbd>
      </Flex>
      <Box ref={listRef} id="palette-list" role="listbox" sx={{ maxHeight: '52vh', overflowY: 'auto', py: 1.5 }}>
        {results.length ? (
          results.map((r, i) => {
            const Icon = r.icon;
            const on = i === active;
            return (
              <Flex
                key={r.id}
                id={`palette-${r.id}`}
                role="option"
                aria-selected={on}
                direction="row"
                alignItems="center"
                spacing={3}
                onMouseEnter={() => setIndex(i)}
                onClick={() => choose(r)}
                sx={(th) => ({ px: 4, height: 40, mx: 1.5, borderRadius: '10px', cursor: 'pointer', bgcolor: on ? th.vars.palette.background.muted : 'transparent', color: on ? th.vars.palette.text.primary : th.vars.palette.text.secondary })}
              >
                <Icon size={16} />
                <Typography variant="body2" noWrap sx={{ flex: 1, color: 'inherit' }}>
                  {r.label}
                </Typography>
                {r.hint && (
                  <Typography variant="caption" color="text.secondary">
                    {r.hint}
                  </Typography>
                )}
                {r.keys && <Kbd>{r.keys}</Kbd>}
              </Flex>
            );
          })
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ px: 4, py: 6, textAlign: 'center' }}>
            {t('Nothing found.')}
          </Typography>
        )}
      </Box>
      <Flex direction="row" spacing={4} sx={(th) => ({ px: 4, py: 2, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
        <Typography variant="caption" color="text.secondary">
          ↑ ↓ {t('to move')}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Enter {t('to open')}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Ctrl+K {t('opens this anywhere')}
        </Typography>
      </Flex>
    </Dialog>
  );
}
