import { memo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import {
  Box,
  Divider,
  IconButton,
  LinearProgress,
  ListItemText,
  Menu,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography
} from '@mui/material';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronsDown,
  ChevronsUp,
  Copy,
  ExternalLink,
  FolderOpen,
  Info,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Trash2
} from 'lucide-react';
import type { Download } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, duration, hostOf, percent, percentText, speed } from '../lib/format';
import { categoryInfo, priorityLabel, statusOf } from '../lib/model';
import { run, toast } from '../lib/store';
import { IconBox, StatusBadge } from './common';
import { Flex } from './Flex';

export interface RowActions {
  onDetails: (d: Download) => void;
  onRemove: (d: Download) => void;
  onOpen: (d: Download) => void;
}

export function primaryAction(d: Download) {
  if (d.status === 'active' || d.status === 'queued') return { label: t('Pause'), icon: Pause, run: () => api.pause(d.id) };
  if (d.status === 'paused') return { label: t('Resume'), icon: Play, run: () => api.resume(d.id) };
  if (d.status === 'failed') return { label: t('Retry'), icon: RotateCcw, run: () => api.resume(d.id) };
  return null;
}

function Progress({ d }: { d: Download }) {
  const p = percent(d.downloaded, d.total);
  const unknown = d.status === 'active' && !d.total;
  if (d.status === 'completed' || (d.downloaded === 0 && d.status !== 'active')) {
    return (
      <Typography variant="body2" color="text.secondary" className="tabular-nums">
        {d.total || d.downloaded ? bytes(d.total ?? d.downloaded) : '—'}
      </Typography>
    );
  }
  return (
    <Flex spacing={1} sx={{ minWidth: 0 }}>
      <LinearProgress
        variant={unknown ? 'indeterminate' : 'determinate'}
        value={p}
        color={d.status === 'failed' ? 'error' : d.status === 'paused' ? 'inherit' : 'brand'}
        aria-label={t('Progress')}
        sx={d.status === 'paused' ? { '& .MuiLinearProgress-bar': { bgcolor: 'text.secondary' } } : undefined}
      />
      <Typography variant="caption" color="text.secondary" className="tabular-nums" noWrap>
        {d.total ? `${percentText(p)} · ${bytes(d.downloaded)} / ${bytes(d.total)}` : bytes(d.downloaded)}
      </Typography>
    </Flex>
  );
}

const Row = memo(function Row({
  d,
  selected,
  onSelect,
  actions
}: {
  d: Download;
  selected: boolean;
  onSelect: (id: string) => void;
  actions: RowActions;
}) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const st = statusOf(d);
  const cat = categoryInfo(d.category);
  const primary = primaryAction(d);
  const waiting = d.status === 'queued';
  const close = () => setMenu(null);
  const stop = (e: MouseEvent) => e.stopPropagation();

  const onKey = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      actions.onDetails(d);
    } else if (e.key === ' ' && primary) {
      e.preventDefault();
      run(primary.run);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      actions.onRemove(d);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const row = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
      (row as HTMLElement | null)?.focus();
    }
  };

  return (
    <TableRow
      hover
      selected={selected}
      tabIndex={0}
      onFocus={() => onSelect(d.id)}
      onClick={() => onSelect(d.id)}
      onDoubleClick={() => (d.status === 'completed' ? actions.onOpen(d) : actions.onDetails(d))}
      onKeyDown={onKey}
      aria-label={`${d.name}, ${st.label}`}
      sx={{ cursor: 'default', '& td': { height: 60 } }}
    >
      <TableCell sx={{ maxWidth: 0 }}>
        <Flex direction="row" spacing={3} alignItems="center" sx={{ minWidth: 0 }}>
          <IconBox icon={cat.icon} size={34} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body1" noWrap title={d.name} sx={{ fontWeight: 600 }}>
              {d.name}
            </Typography>
            <Typography variant="caption" color={d.status === 'failed' ? 'error' : 'text.secondary'} noWrap component="div" title={d.error ?? d.url}>
              {d.status === 'failed' && d.error ? d.error : [hostOf(d.url), d.priority ? priorityLabel(d.priority) : null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </Flex>
      </TableCell>
      <TableCell sx={{ width: 140 }}>
        <StatusBadge tone={st.tone} label={st.label} />
      </TableCell>
      <TableCell sx={{ width: 210, maxWidth: 0 }}>
        <Progress d={d} />
      </TableCell>
      <TableCell align="right" className="tabular-nums" sx={{ width: 104, whiteSpace: 'nowrap' }}>
        {d.status === 'active' ? speed(d.speed) : <Typography component="span" color="text.secondary">—</Typography>}
      </TableCell>
      <TableCell align="right" className="tabular-nums" sx={{ width: 96, whiteSpace: 'nowrap' }}>
        {d.status === 'active' && d.eta != null ? duration(d.eta) : <Typography component="span" color="text.secondary">—</Typography>}
      </TableCell>
      <TableCell align="right" sx={{ width: 120, whiteSpace: 'nowrap', px: 2 }} onClick={stop}>
        {primary ? (
          <Tooltip title={primary.label}>
            <IconButton size="small" aria-label={primary.label} onClick={() => run(primary.run)}>
              <primary.icon size={18} />
            </IconButton>
          </Tooltip>
        ) : (
          <Tooltip title={t('Open file')}>
            <IconButton size="small" aria-label={t('Open file')} onClick={() => actions.onOpen(d)}>
              <ExternalLink size={18} />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t('Show in folder')}>
          <IconButton size="small" aria-label={t('Show in folder')} onClick={() => run(() => api.showInFolder(d.id))}>
            <FolderOpen size={18} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('More actions')}>
          <IconButton size="small" aria-label={t('More actions')} aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)}>
            <MoreHorizontal size={18} />
          </IconButton>
        </Tooltip>
        <Menu anchorEl={menu} open={!!menu} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem onClick={() => (close(), actions.onDetails(d))}>
            <Info size={16} />
            <ListItemText>{t('Details')}</ListItemText>
          </MenuItem>
          {d.status === 'completed' && (
            <MenuItem onClick={() => (close(), actions.onOpen(d))}>
              <ExternalLink size={16} />
              <ListItemText>{t('Open file')}</ListItemText>
            </MenuItem>
          )}
          <MenuItem
            onClick={() => {
              close();
              navigator.clipboard.writeText(d.url).then(() => toast('success', t('Link copied')), () => {});
            }}
          >
            <Copy size={16} />
            <ListItemText>{t('Copy link')}</ListItemText>
          </MenuItem>
          {d.status !== 'completed' && <Divider />}
          {d.status !== 'completed' &&
            [1, 0, -1].map((p) => (
              <MenuItem key={p} selected={(d.priority ?? 0) === p} onClick={() => (close(), run(() => api.setPriority([d.id], p)))}>
                {p > 0 ? <ChevronsUp size={16} /> : p < 0 ? <ChevronsDown size={16} /> : <Box sx={{ width: 16 }} />}
                <ListItemText>{t('Priority: {p}', { p: priorityLabel(p) })}</ListItemText>
              </MenuItem>
            ))}
          {waiting && <Divider />}
          {waiting && (
            <MenuItem onClick={() => (close(), run(() => api.moveInQueue(d.id, 'top')))}>
              <ArrowUpToLine size={16} />
              <ListItemText>{t('Move to the top of the queue')}</ListItemText>
            </MenuItem>
          )}
          {waiting && (
            <MenuItem onClick={() => (close(), run(() => api.moveInQueue(d.id, 'bottom')))}>
              <ArrowDownToLine size={16} />
              <ListItemText>{t('Move to the end of the queue')}</ListItemText>
            </MenuItem>
          )}
          <Divider />
          <MenuItem onClick={() => (close(), actions.onRemove(d))} sx={{ color: 'error.main' }}>
            <Trash2 size={16} />
            <ListItemText>{t('Remove…')}</ListItemText>
          </MenuItem>
        </Menu>
      </TableCell>
    </TableRow>
  );
});

export function DownloadTable({
  items,
  selectedId,
  onSelect,
  actions
}: {
  items: Download[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  actions: RowActions;
}) {
  return (
    <Table stickyHeader size="small" aria-label={t('Downloads')} sx={{ tableLayout: 'fixed', minWidth: 820 }}>
      <TableHead>
        <TableRow>
          <TableCell>{t('File')}</TableCell>
          <TableCell sx={{ width: 140 }}>{t('Status')}</TableCell>
          <TableCell sx={{ width: 210 }}>{t('Progress')}</TableCell>
          <TableCell align="right" sx={{ width: 104 }}>
            {t('Speed')}
          </TableCell>
          <TableCell align="right" sx={{ width: 96 }}>
            {t('Time left')}
          </TableCell>
          <TableCell align="right" sx={{ width: 120 }}>
            <Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
              {t('Actions')}
            </Box>
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {items.map((d) => (
          <Row key={d.id} d={d} selected={d.id === selectedId} onSelect={onSelect} actions={actions} />
        ))}
      </TableBody>
    </Table>
  );
}
