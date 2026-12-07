import { useEffect, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Drawer,
  IconButton,
  LinearProgress,
  MenuItem,
  Select,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import { Copy, ExternalLink, File, FolderOpen, Globe, KeyRound, RefreshCw, ShieldCheck, Smartphone, Trash2, X } from 'lucide-react';
import { sendToPhone } from './details/PhoneShareDialog';
import type { Download } from '../types';
import { api } from '../lib/api';
import { t, tc } from '../lib/i18n';
import { bytes, dateTime, duration, percent, percentText, speed } from '../lib/format';
import { categoryInfo, priorityLabel } from '../lib/model';
import { run, useApp } from '../lib/store';
import { TITLE_BAR_HEIGHT } from './TitleBar';
import { Field, IconBox, StatusBadge } from './common';
import { primaryAction } from './DownloadTable';
import { Flex } from './Flex';
import { MiniChart } from './details/MiniChart';
import { NotesPanel } from './details/NotesPanel';
import { TorrentTabContent, exportTorrent, recheckTorrent } from './details/TorrentTabs';
import { copyText, dialogs, eventLog, isDisguised, itemStatus, openDownload, signatureView, speedHistory, virusTotal } from './details/lib';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Flex direction="row" spacing={4} sx={{ py: 1.75 }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 132, flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" className="selectable tabular-nums" sx={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Flex>
  );
}

const mono = { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } as const;

/** Each segment of the preallocated file, so the user sees parallel ranges fill in. */
function Segments({ d, height = 10 }: { d: Download; height?: number }) {
  if (!d.total || d.segments.length < 2) return null;
  return (
    <Box
      role="img"
      aria-label={t('{n} parts', { n: d.segments.length })}
      sx={(th) => ({ position: 'relative', height, borderRadius: 999, overflow: 'hidden', bgcolor: th.vars.palette.background.muted })}
    >
      {d.segments.map((s, i) => (
        <Box
          key={i}
          sx={(th) => ({
            position: 'absolute',
            top: 0,
            bottom: 0,
            insetInlineStart: `${(s.start / d.total!) * 100}%`,
            width: `${(Math.max(0, s.pos - s.start) / d.total!) * 100}%`,
            bgcolor: th.vars.palette.brand.main,
            borderRight: `1px solid ${th.vars.palette.background.paper}`
          })}
        />
      ))}
    </Box>
  );
}

/** Everyday tabs. Everything specialist lives under "Advanced" (see advancedFor). */
function tabsFor(d: Download): [string, string][] {
  return d.kind === 'torrent'
    ? [
        ['general', 'Overview'],
        ['files', 'Files'],
        ['advanced', 'Advanced']
      ]
    : [
        ['general', 'Overview'],
        ['advanced', 'Advanced']
      ];
}

const LABELS: Record<string, string> = {
  speed: 'Speed',
  limits: 'This download',
  segments: 'Segments',
  integrity: 'Integrity',
  notes: 'Tags & notes',
  log: 'Log',
  options: 'Options',
  sources: 'Sources',
  peers: 'Peers',
  pieces: 'Pieces',
  info: 'Info',
  privacy: 'Privacy'
};

/** The specialist views behind the "Advanced" tab. */
function advancedFor(d: Download): string[] {
  if (d.kind === 'torrent') return ['speed', 'options', 'sources', 'peers', 'pieces', 'info', 'privacy', 'notes', 'log'];
  const limits = d.status !== 'completed';
  return d.kind === 'media' ? ['speed', ...(limits ? ['limits'] : []), 'notes', 'log'] : ['speed', ...(limits ? ['limits'] : []), 'segments', 'integrity', 'notes', 'log'];
}

function General({ d }: { d: Download }) {
  const settings = useApp((s) => s.settings);
  const sig = signatureView(d.signature);
  const disguised = isDisguised(d, settings);

  return (
    <>
      {d.status === 'failed' && d.error && (
        <Alert
          severity={d.linkExpired ? 'warning' : 'error'}
          icon={false}
          sx={{ mb: 4 }}
          action={
            <Flex direction="row" spacing={1}>
              {/\b401\b/.test(d.error) && (
                <Button size="small" color="inherit" startIcon={<KeyRound size={14} />} onClick={() => dialogs.set({ loginFor: d })}>
                  {t('Log in…')}
                </Button>
              )}
              {d.linkExpired && d.referrer && (
                <Button size="small" color="inherit" startIcon={<Globe size={14} />} onClick={() => void api.openSourcePage(d.id).catch(() => {})}>
                  {t('Open the page')}
                </Button>
              )}
              {d.error.includes('CAPTCHA') && (
                <Button size="small" color="inherit" startIcon={<Globe size={14} />} onClick={() => void api.openUrl(d.url).catch(() => {})}>
                  {t('Open in browser')}
                </Button>
              )}
            </Flex>
          }
        >
          <Typography variant="body2" className="selectable" sx={{ overflowWrap: 'anywhere' }}>
            {d.linkExpired ? t('The link expired. Start the download again on its page: Segirt continues it from where it stopped.') : d.error}
          </Typography>
        </Alert>
      )}
      {disguised && (
        <Alert severity="error" icon={false} sx={{ mb: 4 }}>
          {t('The name of this file hides that it is a program, for example “invoice.pdf.exe”. This is a common trick of malware.')}
        </Alert>
      )}

      <Info label={t('Source')}>
        <Flex direction="row" spacing={1} alignItems="flex-start">
          <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
            {d.url}
          </Box>
          <Tooltip title={t('Copy link')}>
            <IconButton size="small" aria-label={t('Copy link')} onClick={() => copyText(d.url, t('Link copied'))}>
              <Copy size={14} />
            </IconButton>
          </Tooltip>
        </Flex>
      </Info>
      <Info label={t('Folder')}>
        <Flex direction="row" spacing={1} alignItems="flex-start">
          <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
            {d.dir}
          </Box>
          <Tooltip title={t('Show in folder')}>
            <IconButton size="small" aria-label={t('Show in folder')} onClick={() => run(() => api.showInFolder(d.id))}>
              <FolderOpen size={14} />
            </IconButton>
          </Tooltip>
        </Flex>
      </Info>
      <Info label={t('Size')}>{d.total ? bytes(d.total) : t('Unknown')}</Info>
      {d.status !== 'completed' && <Info label={t('Downloaded')}>{bytes(d.downloaded)}</Info>}
      {d.kind === 'torrent' && <Info label={t('Uploaded')}>{bytes(d.torrent?.uploaded ?? 0)}</Info>}
      {d.kind === 'torrent' && d.status === 'active' && <Info label={t('Peers')}>{d.peers}</Info>}
      {d.media && (
        <Info label={t('Quality')}>
          {d.media.quality}
          {d.media.playlist ? ` · ${t('playlist')}` : ''}
        </Info>
      )}
      <Info label={t('Added')}>{dateTime(d.createdAt)}</Info>
      {d.completedAt && <Info label={t('Completed')}>{dateTime(d.completedAt)}</Info>}
      {d.hashState === 'mismatch' && (
        <Info label={t('Check')}>
          <Typography color="error" variant="body2">
            {t('SHA-256 does not match the expected value')}
          </Typography>
        </Info>
      )}
      {d.scanState === 'threat' && (
        <Info label={t('Antivirus')}>
          <Typography color="error" variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {d.scanDetail || t('No details')}
          </Typography>
        </Info>
      )}
      {d.scanState === 'marked' && (
        <Info label="SmartScreen">
          <Typography color="success.main" variant="body2">
            {t('Marked as downloaded from the internet, so {name} checks the file when it is opened.', { name: 'SmartScreen' })}
          </Typography>
        </Info>
      )}
      {sig && (
        <Info label={t('Digital signature')}>
          <Typography variant="body2" color={sig.tone === 'ok' ? 'success.main' : sig.tone === 'warn' ? 'warning.main' : 'error.main'}>
            {sig.valid ? t('Signed by {name}', { name: sig.text }) : t(sig.text)}
          </Typography>
        </Info>
      )}
      {d.later && d.status === 'paused' && <Info label={t('Status')}>{t('Waiting for the scheduler')}</Info>}

      {d.kind === 'media' && !!d.media?.files.length && (
        <Box sx={{ mt: 4 }}>
          <FilesTab d={d} />
        </Box>
      )}
    </>
  );
}

function LimitsTab({ d }: { d: Download }) {
  const [limit, setLimit] = useState('');
  useEffect(() => {
    setLimit(d.speedLimit > 0 ? String(d.speedLimit) : '');
  }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const threadChoices = [...new Set([1, 2, 4, 8, 16, 32, d.threads])].sort((a, b) => a - b);
  return (
    <Flex spacing={4}>
      <Flex direction="row" spacing={3}>
        <Field label={t('Connection cap')}>
          <Select value={d.threads} onChange={(e) => run(() => api.setThreads(d.id, Number(e.target.value)))}>
            {threadChoices.map((n) => (
              <MenuItem key={n} value={n}>
                {n}
              </MenuItem>
            ))}
          </Select>
        </Field>
        <Field label={t('Priority')}>
          <Select value={d.priority ?? 0} onChange={(e) => run(() => api.setPriority([d.id], Number(e.target.value)))}>
            {[1, 0, -1].map((n) => (
              <MenuItem key={n} value={n}>
                {priorityLabel(n)}
              </MenuItem>
            ))}
          </Select>
        </Field>
      </Flex>
      <Field label={t('Speed limit (KB/s)')} help={t('Empty means no limit for this download.')}>
        <TextField
          value={limit}
          inputMode="numeric"
          onChange={(e) => setLimit(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={() => run(() => api.setSpeedLimit(d.id, Number(limit) || 0))}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </Field>
    </Flex>
  );
}

function SpeedTab({ d }: { d: Download }) {
  const h = speedHistory(d.id);
  const peak = Math.max(0, ...h.down);
  const avg = h.down.length ? h.down.reduce((a, b) => a + b, 0) / h.down.length : 0;
  return (
    <Flex spacing={3}>
      <MiniChart values={h.down} />
      <Box>
        <Info label={t('Current')}>{speed(d.speed)}</Info>
        <Info label={t('Average')}>{speed(avg)}</Info>
        <Info label={t('Peak')}>{speed(peak)}</Info>
        <Info label={t('Connections')}>{d.connections}</Info>
        <Info label={t('Time left')}>{duration(d.eta)}</Info>
      </Box>
    </Flex>
  );
}

function SegmentsTab({ d }: { d: Download }) {
  if (!d.total || !d.segments.length)
    return (
      <Typography variant="body2" color="text.secondary">
        {t('This download uses a single connection (the server does not support byte ranges or has not been probed yet).')}
      </Typography>
    );
  return (
    <Flex spacing={3}>
      <Segments d={d} height={16} />
      {d.kind === 'http' && <Info label={t('Resumable')}>{d.resumable ? t('Yes') : t('No (single stream)')}</Info>}
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>#</TableCell>
            <TableCell>{tc('segment', 'Start')}</TableCell>
            <TableCell>{t('End')}</TableCell>
            <TableCell>{t('Downloaded')}</TableCell>
            <TableCell sx={{ width: 90 }}>{t('Progress')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {d.segments.map((s, i) => (
            <TableRow key={i}>
              <TableCell>{i + 1}</TableCell>
              <TableCell sx={mono}>{s.start}</TableCell>
              <TableCell sx={mono}>{s.end}</TableCell>
              <TableCell className="tabular-nums">
                {bytes(s.pos - s.start)} / {bytes(s.end - s.start)}
              </TableCell>
              <TableCell>
                <LinearProgress variant="determinate" value={percent(s.pos - s.start, s.end - s.start)} color="brand" aria-label={t('Progress')} sx={{ height: 4 }} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Flex>
  );
}

function IntegrityTab({ d }: { d: Download }) {
  const [hash, setHash] = useState('');
  useEffect(() => setHash(d.sha256Expected ?? ''), [d.id, d.sha256Expected]);
  const states: Record<string, string> = {
    none: 'Not checked',
    pending: 'Will be verified when the download finishes',
    verifying: 'Verifying…',
    ok: 'Verified ✓',
    mismatch: 'Mismatch ✗',
    computed: 'Computed'
  };
  return (
    <Flex spacing={4}>
      <Field label={t('Expected SHA-256')} help={t('Segirt checks the file when it finishes.')}>
        <Flex direction="row" spacing={2}>
          <TextField
            fullWidth
            value={hash}
            placeholder="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
            onChange={(e) => setHash(e.target.value.trim())}
            slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
          />
          <Button variant="contained" disabled={hash === (d.sha256Expected ?? '')} onClick={() => run(() => api.setExpectedHash(d.id, hash || null))}>
            {d.status === 'completed' || d.status === 'failed' ? t('Verify') : t('Save')}
          </Button>
        </Flex>
      </Field>
      <Box>
        <Info label={t('State')}>
          <Typography variant="body2" color={d.hashState === 'ok' ? 'success.main' : d.hashState === 'mismatch' ? 'error' : 'text.primary'}>
            {t(states[d.hashState] ?? states.none)}
          </Typography>
        </Info>
        <Info label={t('Actual SHA-256')}>
          <Box component="span" sx={mono}>
            {d.sha256Actual ?? '—'}
          </Box>
        </Info>
      </Box>
    </Flex>
  );
}

function FilesTab({ d }: { d: Download }) {
  if (!d.media?.files.length)
    return (
      <Typography variant="body2" color="text.secondary">
        {t('Files appear here once yt-dlp has written them.')}
      </Typography>
    );
  return (
    <Table size="small" sx={{ tableLayout: 'fixed' }}>
      <TableHead>
        <TableRow>
          <TableCell>{t('Files')}</TableCell>
          <TableCell sx={{ width: 48 }} />
        </TableRow>
      </TableHead>
      <TableBody>
        {d.media.files.map((f) => (
          <TableRow key={f}>
            <TableCell sx={{ ...mono, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f}>
              {f}
            </TableCell>
            <TableCell>
              <IconButton size="small" aria-label={t('Open file')} onClick={() => run(() => api.openPath(f))}>
                <File size={15} />
              </IconButton>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function DetailsDrawer({
  d,
  onClose,
  onRemove,
  onOpen
}: {
  d: Download | null;
  onClose: () => void;
  /** Optional: when missing the drawer opens the shared remove dialog itself. */
  onRemove?: (d: Download) => void;
  /** Optional: when missing the drawer uses the shared open flow (program and disguised-name confirmation). */
  onOpen?: (d: Download) => void;
}) {
  const settings = useApp((s) => s.settings);
  const requestedTab = dialogs.use((s) => s.drawerTab);
  const vtBusy = dialogs.use((s) => s.vtBusy);
  const [tab, setTab] = useState('general');
  const [sub, setSub] = useState('speed');

  useApp((s) => s.itemSpeeds);
  useApp((s) => s.logs);

  useEffect(() => {
    if (d) {
      setTab('general');
      setSub('speed');
    }
  }, [d?.id, d?.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (requestedTab && d) {
      if (advancedFor(d).includes(requestedTab)) {
        setTab('advanced');
        setSub(requestedTab);
      } else setTab(requestedTab);
      dialogs.set({ drawerTab: null });
    }
  }, [requestedTab, d?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = !!d;
  const st = d ? itemStatus(d) : null;
  const primary = d ? primaryAction(d) : null;
  const p = d ? percent(d.downloaded, d.total) : 0;
  const tabs = d ? tabsFor(d) : [];
  const vtOn = !!d && d.status === 'completed' && settings?.virustotalButton !== false;
  const doOpen = (x: Download) => (onOpen ?? openDownload)(x);
  const doRemove = (x: Download) => (onRemove ? onRemove(x) : dialogs.set({ removeTargets: [x] }));
  const wide = d?.kind === 'torrent';

  const subs = d ? advancedFor(d) : [];
  const subNow = subs.includes(sub) ? sub : subs[0];

  let body: ReactNode = null;
  if (d) {
    if (tab === 'general') body = <General d={d} />;
    else if (tab === 'files') body = <TorrentTabContent d={d} tab="files" />;
    else if (tab === 'advanced') {
      let inner: ReactNode = null;
      if (d.kind === 'torrent' && subNow !== 'notes' && subNow !== 'log') inner = <TorrentTabContent d={d} tab={subNow} />;
      else if (subNow === 'speed') inner = <SpeedTab d={d} />;
      else if (subNow === 'limits') inner = <LimitsTab d={d} />;
      else if (subNow === 'segments') inner = <SegmentsTab d={d} />;
      else if (subNow === 'integrity') inner = <IntegrityTab d={d} />;
      else if (subNow === 'notes') inner = <NotesPanel d={d} />;
      else if (subNow === 'log')
        inner = (
          <Typography component="pre" variant="caption" color="text.secondary" className="selectable" sx={{ ...mono, fontSize: 11.5, m: 0, whiteSpace: 'pre-wrap' }}>
            {eventLog(d.id).join('\n') || t('No events yet.')}
          </Typography>
        );
      body = (
        <Flex spacing={4}>
          <Flex direction="row" role="tablist" aria-label={t('Advanced')} sx={{ flexWrap: 'wrap', gap: 1.5 }}>
            {subs.map((id) => (
              <Chip
                key={id}
                role="tab"
                aria-selected={id === subNow}
                size="small"
                label={t(LABELS[id])}
                variant={id === subNow ? 'filled' : 'outlined'}
                color={id === subNow ? 'primary' : 'default'}
                onClick={() => setSub(id)}
              />
            ))}
          </Flex>
          <Box>{inner}</Box>
        </Flex>
      );
    }
  }

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          // starts below the window's title bar so its caption buttons stay reachable
          sx: { width: wide ? 680 : 480, maxWidth: '100vw', top: TITLE_BAR_HEIGHT, height: `calc(100% - ${TITLE_BAR_HEIGHT}px)`, borderTopLeftRadius: 16, borderBottomLeftRadius: 16 },
          'aria-label': t('Download details')
        } as object
      }}
    >
      {d && st && (
        <Flex sx={{ height: '100%' }}>
          <Flex direction="row" spacing={3} alignItems="flex-start" sx={{ p: 6, pb: 3 }}>
            {d.media?.thumbnail ? (
              <Box component="img" src={d.media.thumbnail} alt="" sx={{ width: 40, height: 40, borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }} />
            ) : (
              <IconBox icon={categoryInfo(d.category).icon} size={40} color={categoryInfo(d.category).color} />
            )}
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }} className="selectable">
                {d.name}
              </Typography>
              <Box sx={{ mt: 1.5 }}>
                <StatusBadge tone={st.tone} label={st.label} />
              </Box>
            </Box>
            <IconButton aria-label={t('Close')} onClick={onClose} size="small">
              <X size={18} />
            </IconButton>
          </Flex>

          {d.status !== 'completed' && (
            <Flex spacing={2} sx={{ px: 6, pb: 3 }}>
              <Flex direction="row" justifyContent="space-between">
                <Flex>
                  <Typography variant="h5" className="tabular-nums">
                    {d.total ? percentText(p) : bytes(d.downloaded)}
                  </Typography>
                  {d.total ? (
                    <Typography variant="caption" color="text.secondary" className="tabular-nums">
                      {bytes(d.downloaded)} / {bytes(d.total)}
                    </Typography>
                  ) : null}
                </Flex>
                <Flex alignItems="flex-end">
                  <Typography variant="subtitle2" className="tabular-nums">
                    {d.status === 'active' ? speed(d.speed) : '—'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" className="tabular-nums">
                    {d.status === 'active' && d.eta != null ? t('{time} left', { time: duration(d.eta) }) : ' '}
                  </Typography>
                </Flex>
              </Flex>
              <LinearProgress variant={d.total ? 'determinate' : 'indeterminate'} value={p} color={d.status === 'failed' ? 'error' : 'brand'} aria-label={t('Progress')} />
            </Flex>
          )}

          <Tabs
            value={tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0]}
            onChange={(_, v) => setTab(v)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label={t('Download details')}
            sx={(th) => ({ px: 4, minHeight: 40, borderBottom: `1px solid ${th.vars.palette.line.main}`, flexShrink: 0 })}
          >
            {tabs.map(([id, label]) => (
              <Tab key={id} value={id} label={t(label)} />
            ))}
          </Tabs>

          <Box sx={{ flex: 1, overflowY: 'auto', px: 6, py: 4 }}>{body}</Box>

          <Flex direction="row" spacing={2} alignItems="center" sx={(th) => ({ p: 4, px: 6, borderTop: `1px solid ${th.vars.palette.line.main}`, flexWrap: 'wrap', rowGap: 2 })}>
            {primary ? (
              <Button variant="contained" startIcon={<primary.icon size={16} />} onClick={() => run(primary.run)}>
                {primary.label}
              </Button>
            ) : (
              <Button variant="contained" startIcon={<ExternalLink size={16} />} onClick={() => doOpen(d)}>
                {t('Open file')}
              </Button>
            )}
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => run(() => api.showInFolder(d.id))}>
              {t('Show in folder')}
            </Button>
            {d.status === 'completed' && d.kind !== 'torrent' && (
              <Tooltip title={t('Send to phone')}>
                <IconButton aria-label={t('Send to phone')} onClick={() => sendToPhone(d.id)}>
                  <Smartphone size={18} />
                </IconButton>
              </Tooltip>
            )}
            {vtOn && (
              <Button variant="outlined" startIcon={<ShieldCheck size={16} />} disabled={vtBusy !== null} onClick={() => virusTotal(d)}>
                VirusTotal
              </Button>
            )}
            {d.kind === 'torrent' && (
              <>
                <Tooltip title={t('Force recheck')}>
                  <IconButton aria-label={t('Force recheck')} onClick={() => recheckTorrent(d)}>
                    <RefreshCw size={18} />
                  </IconButton>
                </Tooltip>
                <Tooltip title={t('Export .torrent file')}>
                  <IconButton aria-label={t('Export .torrent file')} onClick={() => exportTorrent(d)}>
                    <File size={18} />
                  </IconButton>
                </Tooltip>
              </>
            )}
            <Box sx={{ flex: 1 }} />
            <Tooltip title={t('Remove…')}>
              <IconButton aria-label={t('Remove…')} onClick={() => doRemove(d)} sx={{ color: 'error.main' }}>
                <Trash2 size={18} />
              </IconButton>
            </Tooltip>
          </Flex>
        </Flex>
      )}
    </Drawer>
  );
}
