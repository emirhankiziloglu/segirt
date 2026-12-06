import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import { Copy, FolderOpen, Link2, Play, Shield } from 'lucide-react';
import { save as saveDialog } from '@tauri-apps/plugin-dialog';
import type { Download, TorrentDetails } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { bytes, dateTime, duration, percent, percentText, speed } from '../../lib/format';
import { openSettings, patchSettings, run, toast, useApp } from '../../lib/store';
import { Field } from '../common';
import { Flex } from '../Flex';
import { MiniChart } from './MiniChart';
import { NotesPanel } from './NotesPanel';
import { PLAYABLE, copyText, decodeBits, eventLog, speedHistory, watchTorrent } from './lib';

export const TORRENT_TABS: [string, string][] = [
  ['speed', 'Speed'],
  ['files', 'Files'],
  ['options', 'Options'],
  ['sources', 'Sources'],
  ['peers', 'Peers'],
  ['pieces', 'Pieces'],
  ['info', 'Info'],
  ['privacy', 'Privacy'],
  ['notes', 'Tags & notes'],
  ['log', 'Log']
];

export const recheckTorrent = (d: Download) => run(() => api.torrentRecheck(d.id), t('Checking the downloaded data…'));

export async function exportTorrent(d: Download) {
  const dest = await saveDialog({ defaultPath: `${d.name}.torrent`, filters: [{ name: 'Torrent', extensions: ['torrent'] }] }).catch(() => null);
  if (dest) await run(() => api.torrentExport(d.id, dest), t('Torrent file saved'));
}

function KV({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Flex direction="row" spacing={3} sx={{ py: 1.25 }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 150, flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" className="selectable tabular-nums" sx={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Flex>
  );
}

const mono = { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 } as const;

function Bar({ value }: { value: number }) {
  return <LinearProgress variant="determinate" value={value} color="brand" aria-label={t('Progress')} sx={{ height: 4, minWidth: 80 }} />;
}

function Pieces({ details }: { details: TorrentDetails }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pieces = useMemo(() => (details.pieces ? decodeBits(details.pieces.have, details.pieces.count) : []), [details.pieces]);
  const have = useMemo(() => pieces.filter(Boolean).length, [pieces]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const w = canvas.clientWidth || 400;
    const cell = pieces.length > 4000 ? 4 : pieces.length > 1500 ? 6 : 9;
    const cols = Math.max(1, Math.floor(w / cell));
    const rows = Math.ceil(pieces.length / cols);
    canvas.width = w;
    canvas.height = Math.max(cell, rows * cell);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const css = getComputedStyle(document.documentElement);
    const on = css.getPropertyValue('--mui-palette-brand-main').trim() || '#0F766E';
    const off = css.getPropertyValue('--mui-palette-line-strong').trim() || '#D4D4D8';
    pieces.forEach((h, i) => {
      ctx.fillStyle = h ? on : off;
      ctx.fillRect((i % cols) * cell, Math.floor(i / cols) * cell, cell - 1, cell - 1);
    });
  }, [pieces]);
  return (
    <Box>
      <Flex direction="row" spacing={3} alignItems="center" sx={{ mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="body2" className="tabular-nums">
          {t('{have} / {total} pieces', { have, total: pieces.length })}
        </Typography>
        {details.info.pieceLength ? (
          <Typography variant="body2" color="text.secondary">
            {t('Piece size')}: {bytes(details.info.pieceLength)}
          </Typography>
        ) : null}
        <Flex direction="row" spacing={1} alignItems="center">
          <Box sx={(th) => ({ width: 9, height: 9, bgcolor: th.vars.palette.brand.main })} />
          <Typography variant="caption">{t('have')}</Typography>
          <Box sx={(th) => ({ width: 9, height: 9, bgcolor: th.vars.palette.line.strong, ml: 1 })} />
          <Typography variant="caption">{t('missing')}</Typography>
        </Flex>
      </Flex>
      <canvas ref={ref} style={{ width: '100%', display: 'block' }} />
    </Box>
  );
}

const KIND_LABEL: Record<string, string> = { tracker: 'Tracker', dht: 'DHT', lsd: 'LSD', incoming: 'Incoming' };

export function TorrentTabContent({ d, tab }: { d: Download; tab: string }) {
  const settings = useApp((s) => s.settings);
  const version = useApp((s) => s.version);
  const [details, setDetails] = useState<TorrentDetails | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Set<number> | null>(null);
  const hash = d.torrent?.infoHash;

  useEffect(() => {
    setDetails(null);
    setSelection(null);
  }, [d.id]);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      if (!hash) {
        setLoadError(t('Waiting for torrent metadata…'));
        return;
      }
      try {
        const r = await api.torrentDetails(d.id);
        if (!stop) {
          setDetails(r);
          setLoadError(null);
        }
      } catch (e) {
        if (!stop) setLoadError(errorText(e));
      }
    };
    load();
    const id = setInterval(load, 1500);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [d.id, hash]);

  const files = details?.files ?? [];
  const selected = selection ?? new Set(files.filter((f) => f.included).map((f) => f.index));
  const toggle = (i: number) => {
    const s = new Set(selected);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    setSelection(s);
  };
  const applyFiles = async () => {
    const ok = await run(() => api.torrentSetFiles(d.id, [...selected]).then(() => true), t('File selection updated'));
    if (ok) setSelection(null);
  };

  const [opt, setOpt] = useState({ down: 0, up: 0, seed: true, ratio: 2 });
  useEffect(() => {
    if (settings) setOpt({ down: settings.torrentDownloadLimit, up: settings.torrentUploadLimit, seed: settings.seedAfterComplete, ratio: settings.seedRatio });
  }, [settings?.torrentDownloadLimit, settings?.torrentUploadLimit, settings?.seedAfterComplete, settings?.seedRatio]); // eslint-disable-line react-hooks/exhaustive-deps

  const history = speedHistory(d.id);
  const ratio = details && details.progress > 0 ? (details.uploaded / details.progress).toFixed(3) : '0.000';

  const streamLink = async (index: number) => {
    const url = await run(() => api.torrentStreamUrl(d.id, index));
    if (url) copyText(url, t('Stream link copied'));
  };

  if (loadError && !details && tab !== 'log' && tab !== 'options' && tab !== 'privacy' && tab !== 'notes') {
    return (
      <Typography variant="body2" color="text.secondary">
        {loadError}
      </Typography>
    );
  }

  switch (tab) {
    case 'speed':
      return (
        <Flex spacing={3}>
          <MiniChart values={history.down} secondary={history.up} />
          <Flex direction="row" spacing={4}>
            <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.brand.main })}>
              ● {t('Download')}
            </Typography>
            <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.info.main })}>
              ● {t('Upload')}
            </Typography>
          </Flex>
          <Box>
            <KV label={t('Download')}>{speed(d.speed)}</KV>
            <KV label={t('Upload')}>{speed(d.uploadSpeed)}</KV>
            <KV label={t('Downloaded')}>
              {bytes(d.downloaded)} / {bytes(d.total)}
            </KV>
            <KV label={t('Uploaded')}>{bytes(d.torrent?.uploaded ?? 0)}</KV>
            <KV label={t('Ratio')}>{ratio}</KV>
            <KV label={t('Peers')}>{d.peers}</KV>
            <KV label={t('Time left')}>{duration(d.eta)}</KV>
            <KV label={t('State')}>
              {details?.state ?? '—'}
              {d.seeding ? ` · ${t('Seeding')}` : ''}
            </KV>
          </Box>
        </Flex>
      );

    case 'files':
      return (
        <Box>
          <Flex direction="row" spacing={2} alignItems="center" sx={{ mb: 2, flexWrap: 'wrap', rowGap: 1 }}>
            <Button size="small" variant="outlined" onClick={() => setSelection(new Set(files.map((f) => f.index)))}>
              {t('Select all')}
            </Button>
            <Button size="small" variant="outlined" onClick={() => setSelection(new Set())}>
              {t('Select none')}
            </Button>
            <Button size="small" variant="contained" disabled={!selection || selected.size === 0} onClick={applyFiles}>
              {t('Apply')}
            </Button>
            <Typography variant="caption" color="text.secondary" className="tabular-nums">
              {selected.size}/{files.length} · {bytes(files.filter((f) => selected.has(f.index)).reduce((a, f) => a + f.length, 0))}
            </Typography>
          </Flex>
          <Table size="small" sx={{ tableLayout: 'fixed' }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 40, px: 1 }} />
                <TableCell>{t('Name')}</TableCell>
                <TableCell sx={{ width: 84 }}>{t('Size')}</TableCell>
                <TableCell sx={{ width: 130 }}>{t('Progress')}</TableCell>
                <TableCell sx={{ width: 84 }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {files.map((f) => (
                <TableRow key={f.index}>
                  <TableCell sx={{ px: 1 }}>
                    <Checkbox size="small" checked={selected.has(f.index)} onChange={() => toggle(f.index)} slotProps={{ input: { 'aria-label': f.name } }} />
                  </TableCell>
                  <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.name}>
                    {f.name}
                  </TableCell>
                  <TableCell className="tabular-nums">{bytes(f.length)}</TableCell>
                  <TableCell>
                    <Bar value={percent(f.progress, f.length)} />
                    <Typography variant="caption" color="text.secondary" className="tabular-nums">
                      {percentText(percent(f.progress, f.length))}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap', px: 1 }}>
                    {PLAYABLE.test(f.name) && selected.has(f.index) && (
                      <>
                        <Tooltip title={t('Play while downloading (streams the file in order)')}>
                          <IconButton size="small" aria-label={t('Play')} onClick={() => watchTorrent({ downloadId: d.id, file: f.index, mode: 'system', title: d.name })}>
                            <Play size={15} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={t('Copy stream link')}>
                          <IconButton size="small" aria-label={t('Copy stream link')} onClick={() => streamLink(f.index)}>
                            <Link2 size={15} />
                          </IconButton>
                        </Tooltip>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      );

    case 'options':
      return (
        <Flex spacing={4}>
          <Flex direction="row" spacing={3}>
            <Field label={t('Global download limit (KB/s)')}>
              <TextField type="number" value={opt.down} onChange={(e) => setOpt({ ...opt, down: Number(e.target.value) })} slotProps={{ htmlInput: { min: 0 } }} />
            </Field>
            <Field label={t('Global upload limit (KB/s)')}>
              <TextField type="number" value={opt.up} onChange={(e) => setOpt({ ...opt, up: Number(e.target.value) })} slotProps={{ htmlInput: { min: 0 } }} />
            </Field>
          </Flex>
          <FormControlLabel control={<Switch checked={opt.seed} onChange={(e) => setOpt({ ...opt, seed: e.target.checked })} />} label={t('Keep seeding after completion')} />
          <Field label={t('Stop seeding at ratio (0 = never)')}>
            <TextField type="number" value={opt.ratio} onChange={(e) => setOpt({ ...opt, ratio: Number(e.target.value) })} slotProps={{ htmlInput: { min: 0, step: 0.1 } }} sx={{ maxWidth: 160 }} />
          </Field>
          <Flex direction="row" spacing={2}>
            <Button
              variant="contained"
              onClick={async () => {
                const ok = await patchSettings({
                  torrentDownloadLimit: Math.max(0, opt.down || 0),
                  torrentUploadLimit: Math.max(0, opt.up || 0),
                  seedAfterComplete: opt.seed,
                  seedRatio: Math.max(0, opt.ratio || 0)
                });
                if (ok) toast('success', t('Saved'));
              }}
            >
              {t('Apply')}
            </Button>
            <Button variant="outlined" onClick={() => openSettings('torrent')}>
              {t('More torrent settings')}
            </Button>
          </Flex>
        </Flex>
      );

    case 'sources':
      return (
        <Table size="small">
          <TableHead>
            <TableRow>
              {[t('Type'), t('Details'), t('Status'), t('Peers'), t('Seeds'), t('Leechers'), t('Completed'), t('Next'), t('Interval')].map((h) => (
                <TableCell key={h} sx={{ whiteSpace: 'nowrap' }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {(details?.sources ?? []).map((row, i) => (
              <TableRow key={i}>
                <TableCell>{KIND_LABEL[row.kind] ?? row.kind}</TableCell>
                <TableCell sx={{ ...mono, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.details}>
                  {row.details}
                </TableCell>
                <TableCell
                  title={row.error ?? row.status}
                  sx={{ color: row.status.startsWith('Error') ? 'error.main' : row.status === 'OK' || row.status.startsWith('Online') || row.status === 'Enabled' ? 'success.main' : 'text.secondary' }}
                >
                  {row.status}
                </TableCell>
                <TableCell>{row.peers ?? ''}</TableCell>
                <TableCell>{row.seeds ?? ''}</TableCell>
                <TableCell>{row.leechers ?? ''}</TableCell>
                <TableCell>{row.completed ?? ''}</TableCell>
                <TableCell>{row.next != null ? duration(row.next) : ''}</TableCell>
                <TableCell>{row.interval != null ? duration(row.interval) : ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      );

    case 'peers':
      return (
        <Table size="small">
          <TableHead>
            <TableRow>
              {[t('Address'), t('Client'), t('State'), t('Connection'), t('Downloaded'), t('Uploaded'), t('Errors')].map((h) => (
                <TableCell key={h} sx={{ whiteSpace: 'nowrap' }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {(details?.peers ?? []).map((p) => (
              <TableRow key={p.addr}>
                <TableCell sx={mono}>{p.addr}</TableCell>
                <TableCell>{p.client ?? '—'}</TableCell>
                <TableCell>{p.state}</TableCell>
                <TableCell>{p.connection ?? '—'}</TableCell>
                <TableCell className="tabular-nums">{bytes(p.downloaded)}</TableCell>
                <TableCell className="tabular-nums">{bytes(p.uploaded)}</TableCell>
                <TableCell>{p.errors}</TableCell>
              </TableRow>
            ))}
            {!details?.peers.length && (
              <TableRow>
                <TableCell colSpan={7} sx={{ color: 'text.secondary' }}>
                  {t('No connected peers.')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      );

    case 'pieces':
      return details ? <Pieces details={details} /> : null;

    case 'info':
      return details ? (
        <Box>
          <KV label={t('Name')}>{details.info.name}</KV>
          <KV label={t('Info hash')}>
            <Box component="span" sx={mono}>
              {details.info.infoHash}
            </Box>
          </KV>
          <KV label={t('Size')}>{bytes(details.info.total)}</KV>
          <KV label={t('Pieces')}>
            {details.info.pieces}
            {details.info.pieceLength ? ` × ${bytes(details.info.pieceLength)}` : ''}
          </KV>
          <KV label={t('Private')}>{details.info.private ? t('Yes') : t('No')}</KV>
          <KV label={t('Save path')}>
            <Flex direction="row" spacing={1} alignItems="center">
              <Box component="span" sx={{ minWidth: 0, flex: 1 }}>
                {details.info.savePath}
              </Box>
              <IconButton size="small" aria-label={t('Show in folder')} onClick={() => run(() => api.showInFolder(d.id))}>
                <FolderOpen size={15} />
              </IconButton>
            </Flex>
          </KV>
          {details.info.comment && <KV label={t('Comment')}>{details.info.comment}</KV>}
          {details.info.createdBy && <KV label={t('Created by')}>{details.info.createdBy}</KV>}
          {details.info.creationDate && <KV label={t('Created on')}>{dateTime(details.info.creationDate * 1000)}</KV>}
          <KV label={t('Magnet')}>
            <Flex spacing={1} alignItems="flex-start">
              <Box component="span" sx={{ ...mono, fontSize: 11.5 }}>
                {details.info.magnet}
              </Box>
              <Button size="small" variant="outlined" startIcon={<Copy size={14} />} onClick={() => copyText(details.info.magnet)}>
                {t('Copy magnet link')}
              </Button>
            </Flex>
          </KV>
          <KV label={t('Trackers')}>
            <Box component="span" sx={{ ...mono, fontSize: 11.5, whiteSpace: 'pre-wrap' }}>
              {details.info.trackers.join('\n') || '—'}
            </Box>
          </KV>
        </Box>
      ) : null;

    case 'privacy': {
      const priv = details?.info.private ?? false;
      const s = settings;
      return (
        <Box>
          <KV label={t('Private torrent')}>{priv ? t('Yes — peers only from trackers') : t('No')}</KV>
          <KV label="DHT">{!s?.torrentDht ? t('Disabled') : priv ? t('Not used (private)') : t('Enabled')}</KV>
          <KV label={t('Local Service Discovery')}>{!s?.torrentLsd ? t('Disabled') : priv ? t('Not used (private)') : t('Enabled')}</KV>
          <KV label={t('Trackers')}>{s?.torrentDisableTrackers ? t('Disabled') : t('Enabled')}</KV>
          <KV label={t('UPnP port mapping')}>{s?.torrentUpnp ? t('Enabled') : t('Disabled')}</KV>
          <KV label={t('SOCKS5 proxy')}>{s?.torrentProxy ? s.torrentProxy.replace(/\/\/.*@/, '//***@') : t('Not used')}</KV>
          <KV label={t('Bound network interface')}>{s?.torrentBindInterface || t('Any')}</KV>
          <KV label={t('IPv4 only')}>{s?.torrentIpv4Only ? t('Yes') : t('No')}</KV>
          <KV label={t('IP filter')}>{s?.ipFilterEnabled ? (s.ipFilterAllowMode ? t('Allow-list active') : t('Block-list active')) : t('Off')}</KV>
          <KV label={t('Client identity')}>{s?.torrentHideClient ? t('Hidden (generic name)') : `Segirt ${version}`}</KV>
          <Box sx={{ mt: 2 }}>
            <Button variant="outlined" startIcon={<Shield size={16} />} onClick={() => openSettings('torrentprivacy')}>
              {t('Privacy settings')}
            </Button>
          </Box>
        </Box>
      );
    }

    case 'notes':
      return <NotesPanel d={d} />;

    case 'log':
      return (
        <Typography component="pre" variant="caption" color="text.secondary" className="selectable" sx={{ ...mono, m: 0, whiteSpace: 'pre-wrap' }}>
          {eventLog(d.id).join('\n') || t('No events yet.')}
          {details?.error ? '\n' + t('Engine error: {error}', { error: details.error }) : ''}
        </Typography>
      );
  }
  return null;
}
