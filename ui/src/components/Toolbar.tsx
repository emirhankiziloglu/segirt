import { useState, type ReactNode, type Ref } from 'react';
import { Box, Button, IconButton, InputAdornment, ListItemText, Menu, MenuItem, TextField, Divider, Tooltip, Typography } from '@mui/material';
import { ArrowDown, ArrowUp, ListOrdered, Magnet, MoreHorizontal, Moon, Pause, Play, Search, Square, Sun, Trash2, Turtle, X } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { speed } from '../lib/format';
import { patchSettings, run, toast, useApp } from '../lib/store';
import type { Download } from '../types';
import { Flex } from './Flex';
import { SpeedGraph, useSpeedHistory } from './SpeedGraph';

export interface ToolbarProps {
  /** Heading of the current view, already translated. */
  title: string;
  /** Current search text and its setter (the list filter lives in App). */
  query: string;
  onQuery: (q: string) => void;
  /** Ref for the search field so Ctrl+F can focus it. */
  searchRef?: Ref<HTMLInputElement>;
  /** Opens the create-torrent dialog. The menu entry is hidden when missing. */
  onCreateTorrent?: () => void;
  /** "Clear all..." removes every download, so App shows its own confirmation. Receives all downloads. The entry is hidden when missing. */
  onClearAll?: (items: Download[]) => void;
  /** Extra buttons before "Pause all", e.g. Start queue / Stop queue on a queue view. */
  actions?: ReactNode;
}

function isDark(theme: string | undefined): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function Toolbar({ title, query, onQuery, searchRef, onCreateTorrent, onClearAll, actions }: ToolbarProps) {
  const downloads = useApp((s) => s.downloads);
  const stats = useApp((s) => s.stats);
  const theme = useApp((s) => s.settings?.theme);
  const sequential = useApp((s) => !!s.settings?.sequential);
  const altSpeed = useApp((s) => !!s.settings?.altSpeedEnabled);
  const hist = useSpeedHistory();
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  const hasRunning = downloads.some((d) => d.status === 'active' || d.status === 'queued');
  const hasStopped = downloads.some((d) => d.status === 'paused' || d.status === 'failed');
  const hasCompleted = downloads.some((d) => d.status === 'completed');
  const failedIds = downloads.filter((d) => d.status === 'failed').map((d) => d.id);
  const dark = isDark(theme);
  const down = stats?.downloadSpeed ?? 0;
  const up = stats?.uploadSpeed ?? 0;

  const close = () => setMenu(null);
  const toggleSequential = async () => {
    const on = !sequential;
    if (await patchSettings({ sequential: on })) toast('info', on ? t('Downloading one at a time, in queue order') : t('Downloading in parallel again'));
  };

  return (
    <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 6, pt: 5, pb: 4, flexWrap: 'wrap', rowGap: 3 }}>
      <Flex direction="row" alignItems="center" spacing={4} sx={{ flex: 1, minWidth: 200 }}>
        <Typography variant="h4" component="h1" noWrap>
          {title}
        </Typography>
        <Flex direction="row" alignItems="center" spacing={3} sx={{ flexShrink: 0 }} aria-label={t('Transfer speed')}>
          <Flex direction="row" alignItems="center" spacing={1} sx={(th) => ({ color: th.vars.palette.brand.main })}>
            <ArrowDown size={14} />
            <Typography variant="subtitle2" className="tabular-nums" sx={{ color: 'inherit' }}>
              {speed(down)}
            </Typography>
          </Flex>
          {up > 0 && (
            <Flex direction="row" alignItems="center" spacing={1} sx={{ color: 'text.secondary' }}>
              <ArrowUp size={14} />
              <Typography variant="subtitle2" className="tabular-nums" sx={{ color: 'inherit' }}>
                {speed(up)}
              </Typography>
            </Flex>
          )}
          <Box sx={{ display: { xs: 'none', xl: 'block' } }}>
            <SpeedGraph values={hist.down} secondary={hist.up} width={120} height={26} />
          </Box>
        </Flex>
      </Flex>

      <TextField
        inputRef={searchRef}
        id="global-search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder={t('Search downloads…')}
        aria-label={t('Search downloads…')}
        sx={{ width: 260 }}
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Search size={16} />
              </InputAdornment>
            ),
            endAdornment: query ? (
              <InputAdornment position="end">
                <IconButton size="small" edge="end" aria-label={t('Clear')} onClick={() => onQuery('')}>
                  <X size={14} />
                </IconButton>
              </InputAdornment>
            ) : undefined
          }
        }}
        onKeyDown={(e) => e.key === 'Escape' && onQuery('')}
      />

      <Flex direction="row" alignItems="center" spacing={1}>
        <Tooltip title={dark ? t('Switch to light theme') : t('Switch to dark theme')}>
          <IconButton aria-label={dark ? t('Switch to light theme') : t('Switch to dark theme')} onClick={() => patchSettings({ theme: dark ? 'light' : 'dark' })}>
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </IconButton>
        </Tooltip>
        <Tooltip title={sequential ? t('One at a time') + ' · ' + t('Sequential download: one at a time, in queue order. Turn off to download in parallel.') : t('Parallel') + ' · ' + t('Sequential download: one at a time, in queue order. Turn off to download in parallel.')}>
          <IconButton aria-label={t('Sequential download (one at a time)')} aria-pressed={sequential} color={sequential ? 'primary' : 'default'} onClick={toggleSequential} sx={(th) => (sequential ? { bgcolor: th.vars.palette.background.muted } : {})}>
            <ListOrdered size={18} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Turn alternative speed limits on or off')}>
          <IconButton
            aria-label={t('Turn alternative speed limits on or off')}
            aria-pressed={altSpeed}
            color={altSpeed ? 'primary' : 'default'}
            onClick={() => patchSettings({ altSpeedEnabled: !altSpeed })}
            sx={(th) => (altSpeed ? { bgcolor: th.vars.palette.background.muted } : {})}
          >
            <Turtle size={18} />
          </IconButton>
        </Tooltip>
      </Flex>

      {actions}
      <Button variant="outlined" startIcon={<Pause size={16} />} disabled={!hasRunning} onClick={() => run(() => api.pauseAll())}>
        {t('Pause all')}
      </Button>
      <Button variant="outlined" startIcon={<Play size={16} />} disabled={!hasStopped} onClick={() => run(() => api.resumeAll())}>
        {t('Resume all')}
      </Button>
      <Tooltip title={t('More actions')}>
        <IconButton aria-label={t('More actions')} aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)}>
          <MoreHorizontal size={18} />
        </IconButton>
      </Tooltip>
      <Menu anchorEl={menu} open={!!menu} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem
          disabled={!hasRunning}
          onClick={() => {
            close();
            run(() => api.stopAll());
          }}
        >
          <Square size={16} />
          <ListItemText>{t('Stop all (also stops seeding torrents)')}</ListItemText>
        </MenuItem>
        <Divider />
        <MenuItem
          disabled={!hasCompleted}
          onClick={() => {
            close();
            run(() => api.clearFinished(), t('Completed downloads were cleared from the list'));
          }}
        >
          <Trash2 size={16} />
          <ListItemText>{t('Clear completed from the list')}</ListItemText>
        </MenuItem>
        <MenuItem
          disabled={!failedIds.length}
          onClick={() => {
            close();
            run(() => api.removeMany(failedIds, false));
          }}
        >
          <Trash2 size={16} />
          <ListItemText>{t('Clear failed')}</ListItemText>
        </MenuItem>
        {onClearAll && (
          <MenuItem
            disabled={!downloads.length}
            onClick={() => {
              close();
              onClearAll([...downloads]);
            }}
            sx={(th) => ({ color: th.vars.palette.error.main })}
          >
            <Trash2 size={16} />
            <ListItemText>{t('Clear all…')}</ListItemText>
          </MenuItem>
        )}
        {onCreateTorrent && <Divider />}
        {onCreateTorrent && (
          <MenuItem
            onClick={() => {
              close();
              onCreateTorrent();
            }}
          >
            <Magnet size={16} />
            <ListItemText>{t('Create torrent')}</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </Flex>
  );
}
