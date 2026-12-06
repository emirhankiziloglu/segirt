import { ROW_DRAG_OVER, ROW_DROP } from './rowDrag';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import {
  Box,
  Button,
  Checkbox,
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
  Archive,
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Gauge,
  Globe,
  Hash,
  Info,
  KeyRound,
  Lock,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Tags,
  Trash2,
  Wifi,
  X,
  ListOrdered
} from 'lucide-react';
import type { Download } from '../types';
import { api, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, duration, hostOf, percent, percentText, speed } from '../lib/format';
import { categoryInfo, priorityLabel } from '../lib/model';
import { openSettings, run, toast, useApp } from '../lib/store';
import { IconBox, StatusBadge } from './common';
import { Flex } from './Flex';
import {
  SPEED_PRESETS,
  categoryChoices,
  copyText,
  dialogs,
  isDisguised,
  itemStatus,
  limitLabel,
  openDownload,
  requestRemove,
  selection,
  setCategory,
  signatureView,
  tagFilter,
  tagSx,
  virusTotal
} from './details/lib';

export interface RowActions {
  /** Opens the details drawer. */
  onDetails: (d: Download) => void;
  /** Optional: the table opens the remove dialog itself (single and bulk) when this is missing. */
  onRemove?: (d: Download) => void;
  /** Optional: defaults to the open flow with the program and disguised-name confirmation. */
  onOpen?: (d: Download) => void;
}

export function primaryAction(d: Download) {
  if (d.status === 'active' || d.status === 'queued') return { label: t('Pause'), icon: Pause, run: () => api.pause(d.id) };
  if (d.status === 'completed' && d.seeding) return { label: t('Pause'), icon: Pause, run: () => api.pause(d.id) };
  if (d.status === 'paused') return { label: t('Resume'), icon: Play, run: () => api.resume(d.id) };
  if (d.status === 'failed') return { label: t('Retry'), icon: RotateCcw, run: () => api.resume(d.id) };
  return null;
}

const ARCHIVE_EXT = /\.(zip|rar|7z|tar|gz|tgz|xz|bz2|zst|iso)$/i;

/** The rows the table currently shows; rows read it for drag-out and bulk actions. */
let visibleRows: () => Download[] = () => [];

/* ---------- inline meta chips under the file name ---------- */

function Meta({ icon, tone = 'muted', onClick, title, children }: { icon?: ReactNode; tone?: 'muted' | 'ok' | 'warn' | 'bad' | 'brand'; onClick?: (e: MouseEvent) => void; title?: string; children: ReactNode }) {
  const color = (th: { vars: { palette: Record<string, any> } }) =>
    tone === 'ok' ? th.vars.palette.success.main : tone === 'warn' ? th.vars.palette.warning.main : tone === 'bad' ? th.vars.palette.error.main : tone === 'brand' ? th.vars.palette.brand.main : th.vars.palette.text.secondary;
  const sx = (th: any) => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.5,
    flexShrink: 0,
    font: 'inherit',
    fontSize: 11.5,
    lineHeight: 1.3,
    p: 0,
    border: 0,
    bgcolor: 'transparent',
    whiteSpace: 'nowrap',
    color: color(th),
    cursor: onClick ? 'pointer' : 'default',
    '&:hover': onClick ? { textDecoration: 'underline' } : undefined
  });
  return onClick ? (
    <Box component="button" type="button" title={title} onClick={onClick} onDoubleClick={(e: MouseEvent) => e.stopPropagation()} sx={sx}>
      {icon}
      {children}
    </Box>
  ) : (
    <Box component="span" title={title} sx={sx}>
      {icon}
      {children}
    </Box>
  );
}

function MetaLine({ d }: { d: Download }) {
  const settings = useApp((s) => s.settings);
  const stop = (e: MouseEvent, fn: () => void) => {
    e.stopPropagation();
    fn();
  };
  const tool = d.status === 'active' && d.toolName ? d : null;
  const sig = signatureView(d.signature);
  const lines = (d.extractDetail ?? '').split('\n');
  const err = d.status === 'failed' ? d.error : null;
  const bits: ReactNode[] = [];

  if (err) {
    bits.push(
      <Box key="err" component="span" title={err} sx={{ color: 'error.main', fontSize: 11.5, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {err}
      </Box>
    );
    if (/\b401\b/.test(err))
      bits.push(
        <Meta key="login" tone="brand" icon={<KeyRound size={11} />} onClick={(e) => stop(e, () => dialogs.set({ loginFor: d }))}>
          {t('Log in…')}
        </Meta>
      );
    if (err.includes('CAPTCHA'))
      bits.push(
        <Meta key="cap" tone="brand" icon={<Globe size={11} />} onClick={(e) => stop(e, () => void api.openUrl(d.url).catch(() => {}))}>
          {t('Open in browser')}
        </Meta>
      );
  } else {
    bits.push(
      <Box key="host" component="span" sx={{ fontSize: 11.5, whiteSpace: 'nowrap', color: 'text.secondary' }} title={d.url}>
        {[hostOf(d.url) || (d.kind === 'torrent' ? t('Torrent') : ''), d.priority ? priorityLabel(d.priority) : null].filter(Boolean).join(' · ')}
      </Box>
    );
  }

  if (tool)
    bits.push(
      <Meta key="tool" tone="brand">
        {d.toolName}: {bytes(d.toolDownloaded)}
        {d.toolTotal ? ` / ${bytes(d.toolTotal)}` : ''}
      </Meta>
    );
  if (d.status === 'queued' && d.queuePos)
    bits.push(
      <Meta key="q" tone="brand" title={t('Place in the queue')}>
        #{d.queuePos}
      </Meta>
    );
  if (d.speedLimit > 0 && d.kind !== 'torrent')
    bits.push(
      <Meta key="lim" tone="warn" icon={<Gauge size={11} />} title={t('Speed limit for this download')}>
        ≤ {limitLabel(d.speedLimit)}
      </Meta>
    );
  if (d.itemCount && d.itemCount > 1)
    bits.push(
      <Meta key="idx">
        {d.itemIndex ?? 1}/{d.itemCount}
      </Meta>
    );
  if (d.status === 'active' && d.connections > 0)
    bits.push(
      <Meta key="conn" icon={<Wifi size={11} />} title={d.kind === 'torrent' ? t('Peers') : t('Connections')}>
        {d.kind === 'torrent' ? t('{count} peers', { count: d.connections }) : t('{active}/{total} conn.', { active: d.connections, total: d.threads })}
      </Meta>
    );
  if (d.scanState === 'threat')
    bits.push(
      <Meta key="scan" tone="bad" icon={<ShieldAlert size={11} />} title={t('Click to see why')} onClick={(e) => stop(e, () => toast('error', t('Antivirus') + ': ' + (d.scanDetail || t('No details'))))}>
        {t('Blocked by your antivirus')}
      </Meta>
    );
  else if (d.scanState === 'marked')
    bits.push(
      <Meta key="scan" tone="ok" icon={<ShieldCheck size={11} />} title={t('Marked as downloaded from the internet, so {name} checks the file when it is opened.', { name: 'SmartScreen' })}>
        SmartScreen
      </Meta>
    );
  if (d.hashState === 'ok')
    bits.push(
      <Meta key="hash" tone="ok" icon={<ShieldCheck size={11} />} title={d.sha256Actual ?? ''}>
        SHA-256
      </Meta>
    );
  else if (d.hashState === 'mismatch')
    bits.push(
      <Meta key="hash" tone="bad" icon={<ShieldAlert size={11} />}>
        SHA-256
      </Meta>
    );
  else if (d.hashState === 'pending')
    bits.push(
      <Meta key="hash" icon={<Hash size={11} />} title={d.sha256Expected ?? ''}>
        SHA-256
      </Meta>
    );
  if (settings?.showTags)
    for (const tag of d.tags ?? [])
      bits.push(
        <Box
          key={'tag-' + tag}
          component="button"
          type="button"
          onClick={(e: MouseEvent) => stop(e, () => tagFilter.set({ tag: tagFilter.get().tag === tag ? null : tag }))}
          onDoubleClick={(e: MouseEvent) => e.stopPropagation()}
          sx={(th) => ({ flexShrink: 0, height: 18, px: 1, borderRadius: 999, border: '1px solid', fontSize: 10.5, lineHeight: 1, cursor: 'pointer', font: 'inherit', ...tagSx(tag)(th) })}
        >
          {tag}
        </Box>
      );
  if (d.note)
    bits.push(
      <Meta key="note" title={d.note} icon={<FileText size={11} />}>
        {''}
      </Meta>
    );
  if (sig && !sig.valid)
    bits.push(
      <Meta key="sig" tone={sig.tone === 'bad' ? 'bad' : 'warn'} icon={<ShieldAlert size={11} />} title={t('Programs from known publishers are digitally signed. This one is not, or its signature is broken.')}>
        {t(sig.text)}
      </Meta>
    );
  else if (sig)
    bits.push(
      <Meta key="sig" tone="ok" icon={<ShieldCheck size={11} />} title={t('Signed by {name}', { name: sig.text })}>
        {sig.text}
      </Meta>
    );
  if (d.later && d.status === 'paused')
    bits.push(
      <Meta key="later" tone="brand" icon={<Clock size={11} />} title={t('Starts when the scheduler runs (Settings → Scheduler).')}>
        {t('Waiting for the scheduler')}
      </Meta>
    );
  if (d.quarantined)
    bits.push(
      <Meta key="quar" tone="warn" icon={<Lock size={11} />} onClick={(e) => stop(e, () => openSettings('security'))}>
        {t('In quarantine')}
      </Meta>
    );
  if (d.extractState === 'extracting') {
    const p = d.extractTotal ? Math.min(100, ((d.extractDone ?? 0) / d.extractTotal) * 100) : 0;
    bits.push(
      <Meta key="ex" tone="brand" icon={<Archive size={11} />}>
        {d.extractTotal ? t('Extracting {percent}%', { percent: p.toFixed(p >= 10 ? 0 : 1) }) : t('Extracting…')}
      </Meta>
    );
  } else if (d.extractState === 'waiting')
    bits.push(
      <Meta key="ex" icon={<Archive size={11} />} title={t('The archive is extracted when all of its parts have finished.')}>
        {t('Waiting for the other parts')}
      </Meta>
    );
  else if (d.extractState === 'done')
    bits.push(
      <Meta key="ex" tone="ok" icon={<Archive size={11} />} title={lines.slice(1).join('\n')} onClick={(e) => stop(e, () => lines[1] && void api.openPath(lines[1]).catch(() => {}))}>
        {t('Extracted · {count} files', { count: Number(lines[0]) || 0 })}
      </Meta>
    );
  else if (d.extractState === 'choose')
    bits.push(
      <Meta key="ex" tone="warn" icon={<Lock size={11} />} title={t('Several archive passwords are saved. Choose which one to use.')} onClick={(e) => stop(e, () => dialogs.set({ passwordFor: d }))}>
        {t('Choose a password')}
      </Meta>
    );
  else if (d.extractState === 'password' || d.extractState === 'failed') {
    bits.push(
      <Meta
        key="ex"
        tone={d.extractState === 'password' ? 'warn' : 'bad'}
        icon={d.extractState === 'password' ? <Lock size={11} /> : <ShieldAlert size={11} />}
        title={d.extractDetail ?? ''}
        onClick={(e) => stop(e, () => (d.extractState === 'password' ? openSettings('extract') : toast('error', d.extractDetail || t('No details'))))}
      >
        {d.extractState === 'password' ? t('Archive needs a password') : t('Could not extract')}
      </Meta>,
      <Meta key="exr" tone="brand" onClick={(e) => stop(e, () => void api.extractDownload(d.id).catch((err) => toast('error', errorText(err))))}>
        {t('Try again')}
      </Meta>
    );
  }

  return (
    <Flex direction="row" alignItems="center" sx={{ columnGap: 2, minWidth: 0, overflow: 'hidden', flexWrap: 'nowrap' }}>
      {bits}
    </Flex>
  );
}

/* ---------- progress ---------- */

function Progress({ d }: { d: Download }) {
  const tool = d.status === 'active' && d.toolName ? d : null;
  const done = tool ? d.toolDownloaded : d.downloaded;
  const total = tool ? d.toolTotal : d.total;
  const p = percent(done, total);
  const unknown = d.status === 'active' && !total;
  const extracting = d.extractState === 'extracting';
  if (extracting) {
    const ep = d.extractTotal ? Math.min(100, ((d.extractDone ?? 0) / d.extractTotal) * 100) : 0;
    return (
      <Flex spacing={1} sx={{ minWidth: 0 }}>
        <LinearProgress variant={d.extractTotal ? 'determinate' : 'indeterminate'} value={ep} color="brand" aria-label={t('Extracting…')} />
        <Typography variant="caption" color="text.secondary" className="tabular-nums" noWrap title={d.extractFile ?? ''}>
          {[
            d.extractTotal ? `${bytes(d.extractDone ?? 0)} / ${bytes(d.extractTotal)}` : null,
            d.extractFilesTotal ? t('{done} / {total} files', { done: d.extractFiles ?? 0, total: d.extractFilesTotal }) : d.extractFiles ? t('{count} files', { count: d.extractFiles }) : null,
            d.extractEta ? t('{time} left', { time: duration(d.extractEta) }) : null,
            (d.extractCount ?? 0) > 1 ? t('Archive {index} of {count}', { index: d.extractIndex ?? 1, count: d.extractCount ?? 1 }) : null
          ]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
      </Flex>
    );
  }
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
        {total ? `${percentText(p)} · ${bytes(done)} / ${bytes(total)}` : bytes(done)}
      </Typography>
    </Flex>
  );
}

function FileBadge({ d, checked }: { d: Download; checked: boolean }) {
  const cat = categoryInfo(d.category);
  if (checked) return <IconBox icon={Check} size={34} active />;
  if (d.media?.thumbnail)
    return (
      <Box
        aria-hidden
        sx={(th) => ({ width: 34, height: 34, flexShrink: 0, borderRadius: '10px', overflow: 'hidden', bgcolor: th.vars.palette.background.muted })}
      >
        <Box component="img" src={d.media.thumbnail} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </Box>
    );
  return <IconBox icon={cat.icon} size={34} />;
}

/* ---------- drag the finished file out of the window ---------- */

function dragGhost(label: string): HTMLDivElement {
  const el = document.createElement('div');
  el.textContent = label;
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    zIndex: '2000',
    pointerEvents: 'none',
    maxWidth: '280px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    padding: '6px 10px',
    borderRadius: '10px',
    font: '600 12.5px Inter Variable, system-ui, sans-serif',
    color: 'var(--mui-palette-primary-contrastText)',
    background: 'var(--mui-palette-primary-main)',
    boxShadow: '0 8px 24px rgb(16 24 40 / .18)'
  });
  document.body.appendChild(el);
  return el;
}

const outside = (e: globalThis.PointerEvent) => e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth - 1 || e.clientY >= window.innerHeight - 1;

/* ---------- one row ---------- */

type Sub = null | 'category' | 'speed' | 'queue';

const Row = memo(function Row({
  d,
  selected,
  checked,
  onSelect,
  onPick,
  actions
}: {
  d: Download;
  selected: boolean;
  checked: boolean;
  onSelect: (id: string) => void;
  onPick: (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => boolean;
  actions: RowActions;
}) {
  const settings = useApp((s) => s.settings);
  const vtBusy = dialogs.use((s) => s.vtBusy);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [sub, setSub] = useState<Sub>(null);
  const dragged = useRef(false);
  const st = itemStatus(d);
  const primary = primaryAction(d);
  const waiting = d.status === 'queued';
  const disguised = isDisguised(d, settings);
  const vtOn = d.status === 'completed' && !d.quarantined && settings?.virustotalButton !== false;
  const close = () => {
    setMenu(null);
    setSub(null);
  };
  const stop = (e: MouseEvent) => e.stopPropagation();
  const open = (x: Download) => (actions.onOpen ?? openDownload)(x);
  const remove = () => {
    const picked = selection.get().checked;
    if (picked.length > 1 && picked.includes(d.id)) return requestRemove(bulkItems());
    if (actions.onRemove) actions.onRemove(d);
    else requestRemove([d]);
  };
  const bulkItems = () => {
    const ids = new Set(selection.get().checked);
    const list = visibleRows().filter((x) => ids.has(x.id));
    return list.length ? list : [d];
  };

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
      remove();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const row = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
      (row as HTMLElement | null)?.focus();
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLTableRowElement>) => {
    dragged.current = false;
    if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
    if ((e.target as Element).closest('button, a, input, select, textarea')) return;
    const from = { x: e.clientX, y: e.clientY };
    const picked = selection.get().checked;
    const ids = picked.includes(d.id) ? picked : [d.id];
    let over: string | null = null;
    let ghost: HTMLDivElement | null = null;
    const move = (ev: globalThis.PointerEvent) => {
      if ((ev.buttons & 1) === 0) return end();
      if (!dragged.current && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 6) return;
      dragged.current = true;
      window.getSelection()?.removeAllRanges();
      if (!outside(ev)) {
        // Inside the window: a sidebar category under the pointer is a drop target (as upstream).
        ghost ??= dragGhost(ids.length > 1 ? t('{count} downloads', { count: ids.length }) : d.name);
        ghost.style.transform = `translate(${ev.clientX + 14}px, ${ev.clientY + 10}px)`;
        const key = (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-drop-key]') as HTMLElement | null)?.dataset.dropKey ?? null;
        if (key !== over) {
          over = key;
          window.dispatchEvent(new CustomEvent(ROW_DRAG_OVER, { detail: key }));
        }
        return;
      }
      end(false);
      const files = visibleRows().filter((x) => ids.includes(x.id) && x.status === 'completed').map((x) => x.id);
      if (!files.length) return;
      api
        .dragOut(files)
        .then((n) => n === 0 && toast('warning', t('This file cannot be dragged out: it is missing, in quarantine or marked as a threat.')))
        .catch((err) => toast('error', errorText(err)));
    };
    const end = (drop: boolean | Event = true) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      ghost?.remove();
      ghost = null;
      if (over) window.dispatchEvent(new CustomEvent(ROW_DRAG_OVER, { detail: null }));
      if (drop === true && over) window.dispatchEvent(new CustomEvent(ROW_DROP, { detail: { ids, key: over } }));
      over = null;
    };
    const up = () => end(true);
    const cancel = () => end(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const catChoices = sub === 'category' ? categoryChoices(settings) : [];

  return (
    <TableRow
      hover
      selected={selected || checked}
      tabIndex={0}
      onFocus={() => onSelect(d.id)}
      onClick={(e) => {
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        onPick(d.id, e);
        onSelect(d.id);
      }}
      onPointerDown={onPointerDown}
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onDoubleClick={() => (d.status === 'completed' ? open(d) : actions.onDetails(d))}
      onKeyDown={onKey}
      aria-label={`${d.name}, ${st.label}`}
      aria-selected={checked || selected}
      sx={{ cursor: 'default', '& td': { height: 60 }, '&:hover .row-check': { opacity: 1 } }}
    >
      <TableCell padding="none" sx={{ width: 40, pl: 1 }} onClick={stop}>
        <Checkbox
          size="small"
          className="row-check"
          checked={checked}
          tabIndex={-1}
          onChange={() => onPick(d.id, { shiftKey: false, ctrlKey: true, metaKey: false })}
          slotProps={{ input: { 'aria-label': d.name } }}
          sx={{ opacity: checked || selection.get().checked.length ? 1 : 0, transition: 'opacity 120ms', '&:focus-within': { opacity: 1 } }}
        />
      </TableCell>
      <TableCell sx={{ maxWidth: 0 }}>
        <Flex direction="row" spacing={3} alignItems="center" sx={{ minWidth: 0 }}>
          <FileBadge d={d} checked={checked} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Flex direction="row" alignItems="center" spacing={1.5} sx={{ minWidth: 0 }}>
              {disguised && (
                <Tooltip title={t('The name of this file hides that it is a program, for example “invoice.pdf.exe”. This is a common trick of malware.')}>
                  <Box component="span" sx={(th) => ({ flexShrink: 0, fontSize: 11, fontWeight: 600, px: 1.5, borderRadius: 999, color: th.vars.palette.status.danger.fg, bgcolor: th.vars.palette.status.danger.bg })}>
                    {t('Disguised program')}
                  </Box>
                </Tooltip>
              )}
              <Typography variant="body1" noWrap title={d.name} sx={{ fontWeight: 600, minWidth: 0 }}>
                {d.name}
              </Typography>
            </Flex>
            <MetaLine d={d} />
          </Box>
        </Flex>
      </TableCell>
      <TableCell sx={{ width: 124 }}>
        <StatusBadge tone={st.tone} label={st.label} />
      </TableCell>
      <TableCell sx={{ width: 176, maxWidth: 0 }}>
        <Progress d={d} />
      </TableCell>
      <TableCell align="right" className="tabular-nums" sx={{ width: 96, whiteSpace: 'nowrap' }}>
        {(d.status === 'active' && d.speed > 0) || d.uploadSpeed > 0 ? (
          <>
            <div>{d.status === 'active' ? speed(d.speed) : '—'}</div>
            {d.uploadSpeed > 0 && (
              <Typography variant="caption" color="text.secondary">
                ↑ {speed(d.uploadSpeed)}
              </Typography>
            )}
          </>
        ) : (
          <Typography component="span" color="text.secondary">
            —
          </Typography>
        )}
      </TableCell>
      <TableCell align="right" className="tabular-nums" sx={{ width: 84, whiteSpace: 'nowrap' }}>
        {d.status === 'active' && d.eta != null ? duration(d.eta) : <Typography component="span" color="text.secondary">—</Typography>}
      </TableCell>
      <TableCell align="right" sx={{ width: 152, whiteSpace: 'nowrap', px: 1 }} onClick={stop} onDoubleClick={stop}>
        {primary ? (
          <Tooltip title={primary.label}>
            <IconButton size="small" aria-label={primary.label} onClick={() => run(primary.run)}>
              <primary.icon size={18} />
            </IconButton>
          </Tooltip>
        ) : (
          <Tooltip title={t('Open file')}>
            <IconButton size="small" aria-label={t('Open file')} onClick={() => open(d)}>
              <ExternalLink size={18} />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t('Show in folder')}>
          <IconButton size="small" aria-label={t('Show in folder')} onClick={() => run(() => api.showInFolder(d.id))}>
            <FolderOpen size={18} />
          </IconButton>
        </Tooltip>
        {vtOn && (
          <Tooltip title={t('Check this file on VirusTotal')}>
            <span>
              <IconButton size="small" aria-label="VirusTotal" disabled={vtBusy !== null} onClick={() => virusTotal(d)}>
                {vtBusy === d.id ? (
                  <Box component="span" sx={{ display: 'inline-flex', animation: 'segirt-spin 1s linear infinite', '@keyframes segirt-spin': { to: { transform: 'rotate(360deg)' } } }}>
                    <RotateCcw size={18} />
                  </Box>
                ) : (
                  <ShieldCheck size={18} />
                )}
              </IconButton>
            </span>
          </Tooltip>
        )}
        <Tooltip title={t('More actions')}>
          <IconButton size="small" aria-label={t('More actions')} aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)}>
            <MoreHorizontal size={18} />
          </IconButton>
        </Tooltip>
        <Menu anchorEl={menu} open={!!menu} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          {sub === null && [
            <MenuItem key="details" onClick={() => (close(), actions.onDetails(d))}>
              <Info size={16} />
              <ListItemText>{t('Details')}</ListItemText>
            </MenuItem>,
            d.status === 'completed' && (
              <MenuItem key="open" onClick={() => (close(), open(d))}>
                <ExternalLink size={16} />
                <ListItemText>{t('Open file')}</ListItemText>
              </MenuItem>
            ),
            <MenuItem key="folder" onClick={() => (close(), run(() => api.showInFolder(d.id)))}>
              <FolderOpen size={16} />
              <ListItemText>{t('Show in folder')}</ListItemText>
            </MenuItem>,
            <MenuItem key="copy" onClick={() => (close(), copyText(d.url, t('Link copied')))}>
              <Copy size={16} />
              <ListItemText>{t('Copy link')}</ListItemText>
            </MenuItem>,
            d.kind === 'http' && d.status !== 'completed' && (
              <MenuItem
                key="check"
                onClick={async () => {
                  close();
                  const r = await run(() => api.checkLink(d.url, d.referrer));
                  if (!r) return;
                  if (r.error) toast('error', r.error);
                  else toast('success', t('The link works: {size}', { size: r.total ? bytes(r.total) : t('Unknown') }) + (r.resumable ? ' · ' + t('Resumable') : ''));
                }}
              >
                <Globe size={16} />
                <ListItemText>{t('Check the link')}</ListItemText>
              </MenuItem>
            ),
            d.kind === 'http' && d.status !== 'completed' && (
              <MenuItem key="login" onClick={() => (close(), dialogs.set({ loginFor: d }))}>
                <KeyRound size={16} />
                <ListItemText>{t('Log in…')}</ListItemText>
              </MenuItem>
            ),
            <MenuItem key="notes" onClick={() => (close(), dialogs.set({ drawerTab: 'notes' }), actions.onDetails(d))}>
              <Tags size={16} />
              <ListItemText>{t('Tags & notes')}</ListItemText>
            </MenuItem>,
            <MenuItem key="cat" onClick={() => setSub('category')}>
              <Box sx={{ width: 16 }} />
              <ListItemText>{t('Category…')}</ListItemText>
              <ChevronRight size={16} />
            </MenuItem>,
            (settings?.queues?.length ?? 0) > 0 && d.status !== 'completed' && (
              <MenuItem key="queue" onClick={() => setSub('queue')}>
                <ListOrdered size={16} />
                <ListItemText>{t('Move to queue…')}</ListItemText>
                <ChevronRight size={16} />
              </MenuItem>
            ),
            d.status === 'completed' && d.kind !== 'torrent' && (ARCHIVE_EXT.test(d.name) || d.extractState) && d.extractState !== 'extracting' && (
              <MenuItem key="extract" onClick={() => (close(), run(() => api.extractDownload(d.id)))}>
                <Archive size={16} />
                <ListItemText>{t('Extract')}</ListItemText>
              </MenuItem>
            ),
            d.extractState === 'choose' && (
              <MenuItem key="pw" onClick={() => (close(), dialogs.set({ passwordFor: d }))}>
                <Lock size={16} />
                <ListItemText>{t('Choose a password')}</ListItemText>
              </MenuItem>
            ),
            vtOn && (
              <MenuItem key="vt" disabled={vtBusy !== null} onClick={() => (close(), virusTotal(d))}>
                <ShieldCheck size={16} />
                <ListItemText>VirusTotal</ListItemText>
              </MenuItem>
            ),
            d.status !== 'completed' && d.kind !== 'torrent' && (
              <MenuItem key="speed" onClick={() => setSub('speed')}>
                <Gauge size={16} />
                <ListItemText>{t('Speed limit')}</ListItemText>
                <ChevronRight size={16} />
              </MenuItem>
            ),
            d.status !== 'completed' && <Divider key="d1" />,
            ...(d.status !== 'completed'
              ? [1, 0, -1].map((p) => (
                  <MenuItem key={'p' + p} selected={(d.priority ?? 0) === p} onClick={() => (close(), run(() => api.setPriority([d.id], p)))}>
                    {p > 0 ? <ChevronsUp size={16} /> : p < 0 ? <ChevronsDown size={16} /> : <Box sx={{ width: 16 }} />}
                    <ListItemText>{t('Priority: {p}', { p: priorityLabel(p) })}</ListItemText>
                  </MenuItem>
                ))
              : []),
            waiting && <Divider key="d2" />,
            ...(waiting
              ? [
                  <MenuItem key="up" onClick={() => (close(), run(() => api.moveInQueue(d.id, 'up')))}>
                    <ChevronUp size={16} />
                    <ListItemText>{t('Move up in the queue')}</ListItemText>
                  </MenuItem>,
                  <MenuItem key="down" onClick={() => (close(), run(() => api.moveInQueue(d.id, 'down')))}>
                    <ChevronDown size={16} />
                    <ListItemText>{t('Move down in the queue')}</ListItemText>
                  </MenuItem>,
                  <MenuItem key="top" onClick={() => (close(), run(() => api.moveInQueue(d.id, 'top')))}>
                    <ArrowUpToLine size={16} />
                    <ListItemText>{t('Move to the top of the queue')}</ListItemText>
                  </MenuItem>,
                  <MenuItem key="bottom" onClick={() => (close(), run(() => api.moveInQueue(d.id, 'bottom')))}>
                    <ArrowDownToLine size={16} />
                    <ListItemText>{t('Move to the end of the queue')}</ListItemText>
                  </MenuItem>
                ]
              : []),
            <Divider key="d3" />,
            <MenuItem key="rm" onClick={() => (close(), remove())} sx={{ color: 'error.main' }}>
              <Trash2 size={16} />
              <ListItemText>{t('Remove…')}</ListItemText>
            </MenuItem>
          ]}
          {sub === 'category' && [
            <MenuItem key="back" onClick={() => setSub(null)}>
              <ChevronLeft size={16} />
              <ListItemText>{t('Category…')}</ListItemText>
            </MenuItem>,
            <Divider key="bd" />,
            <MenuItem key="auto" selected={!d.categoryOverride} onClick={() => (close(), setCategory([d.id], null))}>
              <Box sx={{ width: 16 }} />
              <ListItemText>{t('Back to automatic')}</ListItemText>
            </MenuItem>,
            ...catChoices.map((c) => (
              <MenuItem key={c.id} selected={d.categoryOverride === c.id} onClick={() => (close(), setCategory([d.id], c.id))}>
                <Box sx={{ width: 16 }} />
                <ListItemText>{c.label}</ListItemText>
              </MenuItem>
            ))
          ]}
          {sub === 'queue' && [
            <MenuItem key="back" onClick={() => setSub(null)}>
              <ChevronLeft size={16} />
              <ListItemText>{t('Move to queue…')}</ListItemText>
            </MenuItem>,
            <Divider key="bd" />,
            ...[{ id: 'main', name: t('Main queue') }, ...(settings?.queues ?? [])].map((q) => (
              <MenuItem
                key={q.id}
                selected={(d.queue && settings?.queues?.some((x) => x.id === d.queue) ? d.queue : 'main') === q.id}
                onClick={() => (close(), run(() => api.setQueue(bulkItems().map((x) => x.id), q.id === 'main' ? null : q.id)))}
              >
                <Box sx={{ width: 16 }} />
                <ListItemText>{q.name}</ListItemText>
              </MenuItem>
            ))
          ]}
          {sub === 'speed' && [
            <MenuItem key="back" onClick={() => setSub(null)}>
              <ChevronLeft size={16} />
              <ListItemText>{t('Speed limit')}</ListItemText>
            </MenuItem>,
            <Divider key="bd" />,
            ...SPEED_PRESETS.map((kib) => (
              <MenuItem key={kib} selected={d.speedLimit === kib} onClick={() => (close(), run(() => api.setSpeedLimit(d.id, kib)))}>
                <Box sx={{ width: 16 }} />
                <ListItemText>{kib === 0 ? t('Unlimited') : limitLabel(kib)}</ListItemText>
              </MenuItem>
            ))
          ]}
        </Menu>
      </TableCell>
    </TableRow>
  );
});

/* ---------- bulk bar ---------- */

function BulkBar({ items }: { items: Download[] }) {
  const checked = selection.use((s) => s.checked);
  const settings = useApp((s) => s.settings);
  const [catMenu, setCatMenu] = useState<HTMLElement | null>(null);
  const [queueMenu, setQueueMenu] = useState<HTMLElement | null>(null);
  const [prioMenu, setPrioMenu] = useState<HTMLElement | null>(null);
  const picked = items.filter((d) => checked.includes(d.id));
  const ids = picked.map((d) => d.id);
  const each = (fn: (id: string) => Promise<void>) =>
    run(async () => {
      for (const id of ids) await fn(id).catch(() => {});
    });
  if (!picked.length) return null;
  return (
    <Flex
      direction="row"
      alignItems="center"
      spacing={2}
      sx={(th) => ({ position: 'sticky', top: 0, zIndex: 4, height: 48, px: 4, bgcolor: th.vars.palette.background.paper, borderBottom: `1px solid ${th.vars.palette.line.main}`, boxShadow: '0 2px 6px rgb(16 24 40 / .05)' })}
    >
      <Typography variant="subtitle2" noWrap>
        {t('{count} selected', { count: picked.length })}
      </Typography>
      <Button size="small" onClick={() => selection.set({ checked: items.map((d) => d.id) })}>
        {t('Select all')}
      </Button>
      <Box sx={{ flex: 1 }} />
      <Button size="small" variant="outlined" title={t('Show the selected downloads in another category, regardless of their file type')} onClick={(e) => setCatMenu(e.currentTarget)}>
        {t('Category…')}
      </Button>
      <Menu anchorEl={catMenu} open={!!catMenu} onClose={() => setCatMenu(null)}>
        {categoryChoices(settings).map((c) => (
          <MenuItem key={c.id} onClick={() => (setCatMenu(null), setCategory(ids, c.id))}>
            {c.label}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => (setCatMenu(null), setCategory(ids, null))}>{t('Back to automatic')}</MenuItem>
      </Menu>
      {(settings?.queues?.length ?? 0) > 0 && (
        <>
          <Button size="small" variant="outlined" onClick={(e) => setQueueMenu(e.currentTarget)}>
            {t('Queue…')}
          </Button>
          <Menu anchorEl={queueMenu} open={!!queueMenu} onClose={() => setQueueMenu(null)}>
            {[{ id: 'main', name: t('Main queue') }, ...(settings?.queues ?? [])].map((q) => (
              <MenuItem key={q.id} onClick={() => (setQueueMenu(null), run(() => api.setQueue(ids, q.id === 'main' ? null : q.id)))}>
                {q.name}
              </MenuItem>
            ))}
          </Menu>
        </>
      )}
      <Button size="small" variant="outlined" onClick={(e) => setPrioMenu(e.currentTarget)}>
        {t('Priority')}
      </Button>
      <Menu anchorEl={prioMenu} open={!!prioMenu} onClose={() => setPrioMenu(null)}>
        {[1, 0, -1].map((p) => (
          <MenuItem key={p} onClick={() => (setPrioMenu(null), run(() => api.setPriority(ids, p)))}>
            {priorityLabel(p)}
          </MenuItem>
        ))}
      </Menu>
      <Button size="small" variant="outlined" startIcon={<Pause size={14} />} onClick={() => each((id) => api.pause(id))}>
        {t('Pause')}
      </Button>
      <Button size="small" variant="outlined" startIcon={<Play size={14} />} onClick={() => each((id) => api.resume(id))}>
        {t('Resume')}
      </Button>
      <Button size="small" color="error" variant="outlined" startIcon={<Trash2 size={14} />} onClick={() => requestRemove(picked)}>
        {t('Remove')}
      </Button>
      <Tooltip title={t('Clear selection')}>
        <IconButton size="small" aria-label={t('Clear selection')} onClick={() => selection.set({ checked: [] })}>
          <X size={16} />
        </IconButton>
      </Tooltip>
    </Flex>
  );
}

/* ---------- table ---------- */

function typing(e: globalThis.KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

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
  const checked = selection.use((s) => s.checked);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const checkedSet = useMemo(() => new Set(checked), [checked]);

  useEffect(() => {
    visibleRows = () => itemsRef.current;
    return () => {
      visibleRows = () => [];
    };
  }, []);

  // Drop selections of rows that disappeared or are filtered out.
  useEffect(() => {
    const visible = new Set(items.map((d) => d.id));
    const cur = selection.get().checked;
    if (cur.some((id) => !visible.has(id))) selection.set({ checked: cur.filter((id) => visible.has(id)) });
  }, [items]);

  const onPick = useCallback((id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    const ids = itemsRef.current.map((d) => d.id);
    const { checked: cur, anchor } = selection.get();
    if (e.shiftKey && anchor) {
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      if (a >= 0 && b >= 0) {
        const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
        selection.set({ checked: [...new Set([...cur, ...range])] });
        return true;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      let base = cur;
      const sel = selectedRef.current;
      if (base.length === 0 && sel && sel !== id) base = [sel];
      selection.set({ checked: base.includes(id) ? base.filter((x) => x !== id) : [...base, id], anchor: id });
      return true;
    }
    selection.set({ checked: [], anchor: id });
    return false;
  }, []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (typing(e) || document.querySelector('.MuiDialog-root, .MuiMenu-root')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selection.set({ checked: itemsRef.current.map((d) => d.id) });
      } else if (e.key === 'Escape' && selection.get().checked.length) {
        selection.set({ checked: [] });
      } else if (e.key === 'Delete' && e.target === document.body) {
        const ids = new Set(selection.get().checked);
        const list = ids.size ? itemsRef.current.filter((d) => ids.has(d.id)) : itemsRef.current.filter((d) => d.id === selectedRef.current);
        if (list.length) {
          e.preventDefault();
          requestRemove(list);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const all = items.length > 0 && checked.length >= items.length;
  return (
    <>
      <BulkBar items={items} />
      <Table
        stickyHeader
        size="small"
        aria-label={t('Downloads')}
        aria-multiselectable
        sx={{ tableLayout: 'fixed', minWidth: 880, '& .MuiTableCell-stickyHeader': { top: checked.length ? 48 : 0 } }}
      >
        <TableHead>
          <TableRow>
            <TableCell padding="none" sx={{ width: 40, pl: 1 }}>
              <Checkbox
                size="small"
                checked={all}
                indeterminate={checked.length > 0 && !all}
                onChange={() => selection.set({ checked: all ? [] : items.map((d) => d.id) })}
                slotProps={{ input: { 'aria-label': t('Select all') } }}
              />
            </TableCell>
            <TableCell>{t('File')}</TableCell>
            <TableCell sx={{ width: 124 }}>{t('Status')}</TableCell>
            <TableCell sx={{ width: 176 }}>{t('Progress')}</TableCell>
            <TableCell align="right" sx={{ width: 96 }}>
              {t('Speed')}
            </TableCell>
            <TableCell align="right" sx={{ width: 84 }}>
              {t('Time left')}
            </TableCell>
            <TableCell align="right" sx={{ width: 152 }}>
              <Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                {t('Actions')}
              </Box>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((d) => (
            <Row key={d.id} d={d} selected={d.id === selectedId} checked={checkedSet.has(d.id)} onSelect={onSelect} onPick={onPick} actions={actions} />
          ))}
        </TableBody>
      </Table>
    </>
  );
}
