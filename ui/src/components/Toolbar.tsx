import { useState, type ReactNode, type Ref } from 'react';
import { Button, IconButton, InputAdornment, ListItemText, Menu, MenuItem, TextField, Divider, Tooltip, Typography } from '@mui/material';
import { Check, Link2, ListOrdered, Magnet, MoreHorizontal, Pause, Play, Plus, Search, Square, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { goTo, openAdd, patchSettings, run, toast, useApp } from '../lib/store';
import type { Download } from '../types';
import { Flex } from './Flex';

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

export function Toolbar({ title, query, onQuery, searchRef, onCreateTorrent, onClearAll, actions }: ToolbarProps) {
  const downloads = useApp((s) => s.downloads);
  const sequential = useApp((s) => !!s.settings?.sequential);
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  const hasRunning = downloads.some((d) => d.status === 'active' || d.status === 'queued');
  const hasStopped = downloads.some((d) => d.status === 'paused' || d.status === 'failed');
  const hasCompleted = downloads.some((d) => d.status === 'completed');
  const failedIds = downloads.filter((d) => d.status === 'failed').map((d) => d.id);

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

      {actions}
      {/* Most downloads come from the browser; adding links by hand (lists, split archives) is the second way in. */}
      <Tooltip title={t('Add links (Ctrl+N or paste with Ctrl+V)')}>
        <IconButton aria-label={t('Add links')} onClick={() => openAdd(null)} sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}` })}>
          <Plus size={18} />
        </IconButton>
      </Tooltip>
      {hasRunning ? (
        <Button variant="outlined" startIcon={<Pause size={16} />} onClick={() => run(() => api.pauseAll())}>
          {t('Pause all')}
        </Button>
      ) : (
        <Button variant="outlined" startIcon={<Play size={16} />} disabled={!hasStopped} onClick={() => run(() => api.resumeAll())}>
          {t('Resume all')}
        </Button>
      )}
      <Tooltip title={t('More actions')}>
        <IconButton aria-label={t('More actions')} aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)}>
          <MoreHorizontal size={18} />
        </IconButton>
      </Tooltip>
      <Menu anchorEl={menu} open={!!menu} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem
          onClick={() => {
            close();
            void toggleSequential();
          }}
        >
          <ListOrdered size={16} />
          <ListItemText>{t('Sequential download (one at a time)')}</ListItemText>
          {sequential && <Check size={16} />}
        </MenuItem>
        {hasRunning && hasStopped && (
          <MenuItem
            onClick={() => {
              close();
              run(() => api.resumeAll());
            }}
          >
            <Play size={16} />
            <ListItemText>{t('Resume all')}</ListItemText>
          </MenuItem>
        )}
        <Divider />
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
        <Divider />
        <MenuItem
          onClick={() => {
            close();
            goTo('grabber');
          }}
        >
          <Link2 size={16} />
          <ListItemText>{t('Link grabber')}</ListItemText>
        </MenuItem>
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
