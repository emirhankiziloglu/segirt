import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  LinearProgress,
  MenuItem,
  Select,
  Slider,
  Snackbar,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography
} from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { ExternalLink, FolderOpen, Pause, Play, RotateCcw } from 'lucide-react';
import type { AddRequest, Download } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, duration, percent, percentText, speed } from '../lib/format';
import { PROGRAM_FILE, categoryInfo } from '../lib/model';
import { dismissToast, initSecondary, patchSettings, run, toast, useApp } from '../lib/store';
import { AddForm } from '../components/AddForm';
import { IconBox, StatusBadge } from '../components/common';
import { Flex } from '../components/Flex';
import { MiniChart } from '../components/details/MiniChart';
import { isDisguised, itemStatus } from '../components/details/lib';

const win = getCurrentWindow();
const close = () => win.close().catch(() => win.destroy());

type Tab = 'details' | 'segments' | 'connections' | 'speed' | 'finish';
const LIMIT_PRESETS = [64, 128, 256, 512, 1024, 2048, 5120];
const THREAD_PRESETS = [1, 2, 4, 8, 16, 32, 64, 100];

function WindowToasts() {
  const first = useApp((s) => s.toasts[0]);
  if (!first) return null;
  return (
    <Snackbar key={first.id} open autoHideDuration={first.kind === 'error' ? 8000 : 4000} onClose={() => dismissToast(first.id)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
      <Alert severity={first.kind} variant="filled" onClose={() => dismissToast(first.id)}>
        {first.message}
      </Alert>
    </Snackbar>
  );
}

/** Browser hand-off window: confirm the download, then show its progress. */
export function AskWindow() {
  const [request, setRequest] = useState<AddRequest | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [item, setItem] = useState<Download | null>(null);
  const [gone, setGone] = useState(false);
  const [history, setHistory] = useState<number[]>([]);
  const idRef = useRef<string | null>(null);
  const ready = useApp((s) => s.ready);
  useApp((s) => s.langRev);

  const track = useCallback((d: Download | null) => {
    if (d && d.status === 'active') setHistory((h) => [...h.slice(-119), d.speed]);
  }, []);

  useEffect(() => {
    let stops: (() => void)[] = [];
    (async () => {
      const got = await api.askRequest().catch(() => null);
      const watch = got ? null : await api.askProgress().catch(() => null);
      if (!got && !watch) return close();
      await initSecondary(got ? got[1] : watch![1]);
      const pick = (list: Download[]) => {
        if (!idRef.current) return;
        const next = list.find((d) => d.id === idRef.current) ?? null;
        if (!next) {
          setItem((cur) => {
            if (cur) setGone(true);
            return cur;
          });
          return;
        }
        setItem(next);
        track(next);
      };
      stops = [
        await listen<Download[]>('downloads://changed', (e) => pick(e.payload)),
        await listen<Download[]>('downloads://patch', (e) => {
          const next = idRef.current ? e.payload.find((d) => d.id === idRef.current) : undefined;
          if (next) {
            setItem(next);
            track(next);
          }
        })
      ];
      if (got) setRequest(got[0]);
      else {
        idRef.current = watch![0];
        setId(watch![0]);
        await win.setSize(new LogicalSize(600, 560)).catch(() => {});
      }
    })();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !idRef.current && close();
    window.addEventListener('keydown', onKey);
    return () => {
      stops.forEach((s) => s());
      window.removeEventListener('keydown', onKey);
    };
  }, [track]);

  useEffect(() => {
    if (!id) return;
    api
      .downloads()
      .then((list) => {
        const d = list.find((x) => x.id === id) ?? null;
        setItem(d);
        track(d);
      })
      .catch(() => {});
  }, [id, track]);

  async function started(newId: string | null) {
    if (!newId) return close();
    await api.askStarted().catch(() => {});
    idRef.current = newId;
    setId(newId);
    await win.setSize(new LogicalSize(600, 560)).catch(() => {});
  }

  if (!ready) return null;

  return (
    <Box sx={(th) => ({ height: '100vh', bgcolor: th.vars.palette.background.paper, p: 6, overflowY: 'auto' })}>
      {!id ? (
        request && (
          <>
            <Typography variant="h5" component="h1" sx={{ mb: 5 }}>
              {t('Download file')}
            </Typography>
            <AddForm initial={request} windowed onCancel={close} onDone={(newId) => started(newId)} />
          </>
        )
      ) : (
        <Progress d={item} gone={gone} history={history} />
      )}
      <WindowToasts />
    </Box>
  );
}

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <Box sx={(th) => ({ p: 3, borderRadius: '12px', bgcolor: th.vars.palette.background.muted, minWidth: 0 })}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="subtitle1" className="tabular-nums" noWrap title={title ?? value}>
        {value}
      </Typography>
    </Box>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Flex direction="row" justifyContent="space-between" spacing={3} sx={{ minWidth: 0 }}>
      <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" className="tabular-nums" sx={{ minWidth: 0, textAlign: 'end' }} noWrap>
        {children}
      </Typography>
    </Flex>
  );
}

function Progress({ d, gone, history }: { d: Download | null; gone: boolean; history: number[] }) {
  const settings = useApp((s) => s.settings);
  const [tab, setTab] = useState<Tab>('details');
  const [threads, setThreads] = useState(8);
  const [limitOn, setLimitOn] = useState(false);
  const [limitKb, setLimitKb] = useState(500);
  const [openFileWhenDone, setOpenFileWhenDone] = useState(!!settings?.askRememberFinish && !!settings.askOpenFile);
  const [openFolderWhenDone, setOpenFolderWhenDone] = useState(!!settings?.askRememberFinish && !!settings.askOpenFolder);
  const [closeWhenDone, setCloseWhenDone] = useState(!!settings?.askRememberFinish && !!settings.askCloseWindow);
  const [remember, setRemember] = useState(!!settings?.askRememberFinish);
  const applied = useRef({ threads: false, limit: false });
  const wasDone = useRef(false);

  useEffect(() => {
    if (!d) return;
    if (!applied.current.threads) {
      applied.current.threads = true;
      setThreads(d.threads || 8);
    }
    if (!applied.current.limit) {
      applied.current.limit = true;
      setLimitOn(d.speedLimit > 0);
      if (d.speedLimit > 0) setLimitKb(d.speedLimit);
    }
  }, [d]);

  const open = useCallback(() => {
    if (!d) return;
    const askInOwnWindow = () => api.openConfirmWindow(d.id).catch(() => api.noticeShowDownload(d.id, true)).catch(() => {}).finally(close);
    if (isDisguised(d, settings) || settings?.askBeforeOpeningFiles || (PROGRAM_FILE.test(d.name) && settings?.askBeforeStartingPrograms !== false)) {
      askInOwnWindow();
      return;
    }
    api.openFile(d.id).catch((e) => {
      const s = String(e);
      if (/confirm_start|blocked_threat/.test(s)) askInOwnWindow();
      else if (/rescan_needed|in_quarantine/.test(s)) api.noticeShowDownload(d.id, true).catch(() => {});
      else toast('error', s);
    });
  }, [d, settings]);

  const finished = d?.status === 'completed';
  useEffect(() => {
    if (finished && !wasDone.current && d) {
      if (openFolderWhenDone) api.showInFolder(d.id).catch(() => {});
      if (openFileWhenDone) open();
      if (closeWhenDone) setTimeout(close, 400);
    }
    wasDone.current = !!finished;
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveFinish(next: { file: boolean; folder: boolean; closeIt: boolean; remember: boolean }) {
    if (!settings) return;
    if (next.remember) await patchSettings({ askRememberFinish: true, askOpenFile: next.file, askOpenFolder: next.folder, askCloseWindow: next.closeIt });
    else if (settings.askRememberFinish) await patchSettings({ askRememberFinish: false, askOpenFile: false, askOpenFolder: false, askCloseWindow: false });
  }

  const finishState = { file: openFileWhenDone, folder: openFolderWhenDone, closeIt: closeWhenDone, remember };

  async function applyThreads(value: number) {
    if (!d) return;
    const n = Math.min(100, Math.max(1, Math.round(Number(value) || 1)));
    setThreads(n);
    await run(() => api.setThreads(d.id, n));
  }

  async function applyLimit() {
    if (!d) return;
    const kib = limitOn ? Math.max(1, Math.round(Number(limitKb) || 0)) : 0;
    const ok = await run(() => api.setSpeedLimit(d.id, kib).then(() => true));
    if (ok) toast('success', kib ? t('Speed limited to {speed}', { speed: speed(kib * 1024) }) : t('Speed limit removed'));
  }

  async function cancel() {
    if (!d) return close();
    if (!finished) await run(() => api.remove(d.id, true));
    close();
  }

  if (gone && !d) {
    return (
      <Flex spacing={4}>
        <Typography variant="body1">{t('This download was removed from the list.')}</Typography>
        <Flex direction="row" justifyContent="flex-end">
          <Button variant="outlined" onClick={close}>
            {t('Close')}
          </Button>
        </Flex>
      </Flex>
    );
  }
  if (!d) return null;

  const st = itemStatus(d);
  const tool = d.status === 'active' && d.toolName ? d.toolName : null;
  const p = tool ? percent(d.toolDownloaded, d.toolTotal) : percent(d.downloaded, d.total);
  const barTotal = tool ? d.toolTotal : d.total;
  const failed = d.status === 'failed';
  const peak = Math.max(0, ...history);
  const moving = history.filter((v) => v > 0);
  const average = moving.length > 2 ? moving.reduce((a, b) => a + b, 0) / moving.length : d.completedAt && d.createdAt && d.completedAt > d.createdAt ? d.downloaded / ((d.completedAt - d.createdAt) / 1000) : 0;
  const tabs: [Tab, string][] = [['details', 'Details']];
  if (d.kind === 'http' && d.segments.length > 1) tabs.push(['segments', 'Segments']);
  if (d.kind !== 'torrent') tabs.push(['connections', 'Connections']);
  tabs.push(['speed', 'Speed limiter'], ['finish', 'When finished']);
  const current = tabs.some(([k]) => k === tab) ? tab : 'details';
  const ep = d.extractTotal ? Math.min(100, ((d.extractDone ?? 0) / d.extractTotal) * 100) : 0;

  return (
    <Flex spacing={4} sx={{ minHeight: '100%' }}>
      <Flex direction="row" spacing={3} alignItems="center">
        <IconBox icon={categoryInfo(d.category).icon} size={42} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="subtitle1" noWrap title={d.name}>
            {d.name || t('Download file')}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="div" title={d.url}>
            {d.url}
          </Typography>
        </Box>
        <StatusBadge tone={st.tone} label={st.label} />
      </Flex>

      <Flex spacing={2}>
        <Flex direction="row" justifyContent="space-between" alignItems="baseline">
          <Typography variant="body2" color="text.secondary">
            {d.status === 'active' && d.eta != null ? t('{time} left', { time: duration(d.eta) }) : ''}
          </Typography>
          <Typography variant="h6" component="span" className="tabular-nums">
            {barTotal || finished ? `${percentText(finished ? 100 : p)}` : ''}
          </Typography>
        </Flex>
        <LinearProgress variant={barTotal || finished ? 'determinate' : d.status === 'active' ? 'indeterminate' : 'determinate'} value={finished ? 100 : p} color={failed ? 'error' : 'brand'} aria-label={t('Progress')} />
        {tool && (
          <Typography variant="caption" color="text.secondary">
            {t('{name} is downloaded once for video downloads: {size}', { name: tool, size: `${bytes(d.toolDownloaded)}${d.toolTotal ? ' / ' + bytes(d.toolTotal) : ''}` })}
          </Typography>
        )}
        {d.extractState === 'extracting' && (
          <Box sx={(th) => ({ p: 3, borderRadius: '12px', border: `1px solid ${th.vars.palette.line.main}` })}>
            <Flex direction="row" justifyContent="space-between" alignItems="baseline">
              <Typography variant="body2">{d.extractTotal ? t('Extracting {percent}%', { percent: ep.toFixed(ep >= 10 ? 0 : 1) }) : t('Extracting…')}</Typography>
              {d.extractTotal ? (
                <Typography variant="caption" color="text.secondary" className="tabular-nums">
                  {bytes(d.extractDone ?? 0)} / {bytes(d.extractTotal)}
                </Typography>
              ) : null}
            </Flex>
            <LinearProgress variant={d.extractTotal ? 'determinate' : 'indeterminate'} value={ep} color="brand" sx={{ my: 1.5 }} />
            <Flex direction="row" spacing={3} sx={{ flexWrap: 'wrap' }}>
              {d.extractFilesTotal ? (
                <Typography variant="caption" color="text.secondary">{t('{done} / {total} files', { done: d.extractFiles ?? 0, total: d.extractFilesTotal })}</Typography>
              ) : d.extractFiles ? (
                <Typography variant="caption" color="text.secondary">{t('{count} files', { count: d.extractFiles })}</Typography>
              ) : null}
              {d.extractSpeed ? <Typography variant="caption" color="text.secondary">{speed(d.extractSpeed)}</Typography> : null}
              {d.extractEta ? <Typography variant="caption" color="text.secondary">{t('{time} left', { time: duration(d.extractEta) })}</Typography> : null}
              {(d.extractCount ?? 0) > 1 ? <Typography variant="caption" color="text.secondary">{t('Archive {index} of {count}', { index: d.extractIndex ?? 1, count: d.extractCount ?? 1 })}</Typography> : null}
            </Flex>
            {d.extractFile && (
              <Typography variant="caption" color="text.secondary" noWrap component="div" title={d.extractFile}>
                {d.extractFile}
              </Typography>
            )}
          </Box>
        )}
      </Flex>

      <Tabs value={current} onChange={(_, v) => setTab(v as Tab)} variant="scrollable" scrollButtons={false} sx={{ minHeight: 36, flexShrink: 0 }}>
        {tabs.map(([k, label]) => (
          <Tab key={k} value={k} label={t(label)} sx={{ minHeight: 36 }} />
        ))}
      </Tabs>

      <Box sx={{ flex: 1, minHeight: 0 }}>
        {current === 'segments' ? (
          <Flex spacing={3}>
            <Box sx={(th) => ({ position: 'relative', width: '100%', height: 14, borderRadius: '6px', overflow: 'hidden', bgcolor: th.vars.palette.background.muted })}>
              {d.segments.map((s, i) => (
                <Box
                  key={i}
                  sx={(th) => ({ position: 'absolute', top: 0, height: '100%', bgcolor: th.vars.palette.brand.main, opacity: 0.85, insetInlineStart: `${d.total ? (s.start / d.total) * 100 : 0}%`, width: `${d.total ? ((s.pos - s.start) / d.total) * 100 : 0}%` })}
                />
              ))}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 5, rowGap: 1.5, maxHeight: 200, overflowY: 'auto' }}>
              {d.segments.map((s, i) => (
                <Flex key={i} direction="row" alignItems="center" spacing={2} sx={{ minWidth: 0 }}>
                  <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ width: 22, textAlign: 'end' }}>
                    {i + 1}
                  </Typography>
                  <LinearProgress variant="determinate" value={percent(s.pos - s.start, s.end - s.start)} color={s.pos >= s.end ? 'success' : 'brand'} sx={{ flex: 1 }} />
                  <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ width: 64, textAlign: 'end' }}>
                    {bytes(s.pos - s.start)}
                  </Typography>
                </Flex>
              ))}
            </Box>
          </Flex>
        ) : current === 'connections' ? (
          <Flex spacing={3}>
            <Flex direction="row" justifyContent="space-between">
              <Typography variant="body2">{t('Connections for this download')}</Typography>
              {d.status === 'active' && d.kind === 'http' && (
                <Typography variant="caption" color="text.secondary">
                  {t('{count} open now', { count: d.connections })}
                </Typography>
              )}
            </Flex>
            <Flex direction="row" spacing={3} alignItems="center">
              <Slider min={1} max={100} value={threads} onChange={(_, v) => setThreads(v as number)} onChangeCommitted={(_, v) => applyThreads(v as number)} aria-label={t('Connections')} sx={{ flex: 1 }} />
              <TextField
                type="number"
                value={threads}
                onChange={(e) => setThreads(Number(e.target.value))}
                onBlur={() => applyThreads(threads)}
                onKeyDown={(e) => e.key === 'Enter' && applyThreads(threads)}
                slotProps={{ htmlInput: { min: 1, max: 100 } }}
                sx={{ width: 84 }}
              />
            </Flex>
            <Flex direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 1.5 }}>
              {THREAD_PRESETS.map((n) => (
                <Chip key={n} size="small" clickable label={n} variant={threads === n ? 'filled' : 'outlined'} color={threads === n ? 'primary' : 'default'} onClick={() => applyThreads(n)} />
              ))}
            </Flex>
            {d.kind === 'http' && d.total && !d.resumable && (
              <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.status.pending.fg })}>
                {t('This server does not send the file in parts, so it downloads over one connection.')}
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary">
              {t('Changes take effect right away. The default for new downloads is in Settings → Connection.')}
            </Typography>
          </Flex>
        ) : current === 'speed' ? (
          <Flex spacing={3}>
            <FormControlLabel control={<Switch checked={limitOn} onChange={(e) => setLimitOn(e.target.checked)} />} label={t('Limit the speed of this download')} />
            <Flex direction="row" spacing={2} alignItems="center" sx={{ opacity: limitOn ? 1 : 0.5, pointerEvents: limitOn ? 'auto' : 'none' }}>
              <Typography variant="body2" color="text.secondary">
                {t('Maximum')}
              </Typography>
              <TextField type="number" value={limitKb} onChange={(e) => setLimitKb(Number(e.target.value))} slotProps={{ htmlInput: { min: 1 } }} sx={{ width: 120 }} />
              <Typography variant="body2" color="text.secondary">
                KB/s
              </Typography>
              <Typography variant="caption" color="text.secondary" className="tabular-nums">
                ≈ {speed((Number(limitKb) || 0) * 1024)}
              </Typography>
            </Flex>
            <Flex direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 1.5, opacity: limitOn ? 1 : 0.5, pointerEvents: limitOn ? 'auto' : 'none' }}>
              {LIMIT_PRESETS.map((n) => (
                <Chip key={n} size="small" clickable label={speed(n * 1024)} variant={Number(limitKb) === n ? 'filled' : 'outlined'} color={Number(limitKb) === n ? 'primary' : 'default'} onClick={() => setLimitKb(n)} />
              ))}
            </Flex>
            <Flex direction="row" justifyContent="space-between" alignItems="center" spacing={3}>
              <Typography variant="caption" color="text.secondary">
                {t('Only this download is limited. The global limit is in Settings → Transfer.')}
              </Typography>
              <Button variant="outlined" onClick={applyLimit} sx={{ flexShrink: 0 }}>
                {t('Apply')}
              </Button>
            </Flex>
          </Flex>
        ) : current === 'finish' ? (
          <Flex spacing={1}>
            <FormControlLabel
              control={<Checkbox size="small" checked={openFileWhenDone} onChange={(e) => (setOpenFileWhenDone(e.target.checked), saveFinish({ ...finishState, file: e.target.checked }))} />}
              label={t('Open the file when this download finishes')}
            />
            <FormControlLabel
              control={<Checkbox size="small" checked={openFolderWhenDone} onChange={(e) => (setOpenFolderWhenDone(e.target.checked), saveFinish({ ...finishState, folder: e.target.checked }))} />}
              label={t('Open its folder when this download finishes')}
            />
            <FormControlLabel
              control={<Checkbox size="small" checked={closeWhenDone} onChange={(e) => (setCloseWhenDone(e.target.checked), saveFinish({ ...finishState, closeIt: e.target.checked }))} />}
              label={t('Close this window when this download finishes')}
            />
            <FormControlLabel
              control={<Checkbox size="small" checked={remember} onChange={(e) => (setRemember(e.target.checked), saveFinish({ ...finishState, remember: e.target.checked }))} />}
              label={<Typography variant="body2" color="text.secondary">{t('Remember these choices for the next downloads')}</Typography>}
            />
            <Flex direction="row" alignItems="center" spacing={3} sx={(th) => ({ pt: 2, mt: 1, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
              <Typography variant="body2" color="text.secondary">
                {t('When all downloads finish')}
              </Typography>
              <Select size="small" value={settings?.whenDone ?? 'nothing'} onChange={(e) => patchSettings({ whenDone: e.target.value as NonNullable<typeof settings>['whenDone'] })}>
                <MenuItem value="nothing">{t('Do nothing')}</MenuItem>
                <MenuItem value="sleep">{t('Sleep')}</MenuItem>
                <MenuItem value="shutdown">{t('Shut down')}</MenuItem>
                <MenuItem value="quit">{t('Quit Segirt')}</MenuItem>
              </Select>
            </Flex>
            {finished && (
              <Typography variant="caption" color="text.secondary">
                {t('This download has already finished.')}
              </Typography>
            )}
          </Flex>
        ) : (
          <Flex spacing={3}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 2 }}>
              <Stat label={t('Speed')} value={d.status === 'active' ? speed(d.speed) : '—'} />
              <Stat label={t('Time left')} value={d.status === 'active' && d.eta != null ? duration(d.eta) : '—'} />
              <Stat label={t('Size')} value={`${bytes(d.downloaded)}${d.total ? ` / ${bytes(d.total)}` : ''}`} />
            </Box>
            {history.length > 1 && <MiniChart values={history} height={72} />}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 6, rowGap: 1.5 }}>
              <Row label={t('Average')}>{average ? speed(average) : '—'}</Row>
              <Row label={t('Peak')}>{peak ? speed(peak) : '—'}</Row>
              {d.kind !== 'torrent' && <Row label={t('Connections')}>{d.status === 'active' ? `${d.connections} / ${Math.max(d.threads, d.connections)}` : d.threads}</Row>}
              {d.kind === 'http' && <Row label={t('Resumable')}>{d.resumable ? t('Yes') : t('No')}</Row>}
            </Box>
            <Row label={t('Save to')}>
              <span title={d.dir}>{d.dir}</span>
            </Row>
            {failed && d.error && (
              <Typography variant="body2" color="error" sx={{ overflowWrap: 'anywhere' }}>
                {d.error}
              </Typography>
            )}
          </Flex>
        )}
      </Box>

      <Flex direction="row" spacing={2} alignItems="center">
        {finished ? (
          <>
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => run(() => api.showInFolder(d.id))}>
              {t('Show in folder')}
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button variant="text" onClick={close}>
              {t('Close')}
            </Button>
            <Button variant="contained" startIcon={<ExternalLink size={16} />} onClick={open}>
              {t('Open')}
            </Button>
          </>
        ) : (
          <>
            {d.status === 'paused' || failed ? (
              <Button variant="outlined" startIcon={failed ? <RotateCcw size={16} /> : <Play size={16} />} onClick={() => run(() => api.resume(d.id))}>
                {failed ? t('Retry') : t('Resume')}
              </Button>
            ) : (
              <Button variant="outlined" startIcon={<Pause size={16} />} onClick={() => run(() => api.pause(d.id))}>
                {t('Pause')}
              </Button>
            )}
            <Button color="error" variant="text" onClick={cancel}>
              {t('Cancel')}
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button variant="contained" onClick={close} title={t('The download goes on in the main window.')}>
              {t('Hide')}
            </Button>
          </>
        )}
      </Flex>
    </Flex>
  );
}

