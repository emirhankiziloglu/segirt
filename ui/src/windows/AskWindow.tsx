// The window a browser download opens: first a short "save this file?" step, then the download's
// progress, then Open / Show in folder when it is done. Everything else lives behind "More options"
// (the full add form) or in Segirt's main window. The look follows the user's browser (WindowFrame).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Box, Button, LinearProgress, Snackbar, TextField, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { FolderOpen } from 'lucide-react';
import type { AddRequest, Download, Duplicate, ProbeInfo } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, duration, hostOf, percent, speed } from '../lib/format';
import { CATEGORIES, PROGRAM_FILE, categoryInfo } from '../lib/model';
import { dismissToast, initSecondary, run, toast, useApp } from '../lib/store';
import { AddForm, guessCategory } from '../components/AddForm';
import { Flex } from '../components/Flex';
import { pickFolder } from '../components/settings/kit';
import { addCheckedFull } from '../components/add/addChecked';
import { isDisguised, itemStatus } from '../components/details/lib';
import { WindowFrame, closeWindow, useWindowSkin } from './WindowFrame';
import type { Category } from '../types';

const win = getCurrentWindow();
const WIDTH = 440;
const PROGRESS_WIDTH = 420;
const FULL = { w: 560, h: 640 };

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

/** Sizes the window to its content (the frameless windows have no resize border). */
function useFitHeight(width: number, active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!active || !ref.current) return;
    const el = ref.current;
    const fit = () => win.setSize(new LogicalSize(width, Math.ceil(el.scrollHeight) + 41)).catch(() => {});
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width, active]);
  return ref;
}

/** Browser hand-off window: confirm the download, then show its progress. */
export function AskWindow() {
  const [request, setRequest] = useState<AddRequest | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [item, setItem] = useState<Download | null>(null);
  const [gone, setGone] = useState(false);
  const [full, setFull] = useState(false);
  const idRef = useRef<string | null>(null);
  const ready = useApp((s) => s.ready);
  useApp((s) => s.langRev);
  const skin = useWindowSkin(request?.browser ?? item?.browser);

  useEffect(() => {
    let stops: (() => void)[] = [];
    (async () => {
      const got = await api.askRequest().catch(() => null);
      const watch = got ? null : await api.askProgress().catch(() => null);
      if (!got && !watch) return closeWindow();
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
      };
      stops = [
        await listen<Download[]>('downloads://changed', (e) => pick(e.payload)),
        await listen<Download[]>('downloads://patch', (e) => {
          const next = idRef.current ? e.payload.find((d) => d.id === idRef.current) : undefined;
          if (next) setItem(next);
        })
      ];
      if (got) setRequest(got[0]);
      else {
        idRef.current = watch![0];
        setId(watch![0]);
      }
    })();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !idRef.current && closeWindow();
    window.addEventListener('keydown', onKey);
    return () => {
      stops.forEach((s) => s());
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (!id) return;
    api
      .downloads()
      .then((list) => setItem(list.find((x) => x.id === id) ?? null))
      .catch(() => {});
  }, [id]);

  useEffect(() => {
    if (full) win.setSize(new LogicalSize(FULL.w, FULL.h)).catch(() => {});
  }, [full]);

  async function started(newId: string | null) {
    if (!newId) return closeWindow();
    await api.askStarted().catch(() => {});
    idRef.current = newId;
    setFull(false);
    setId(newId);
  }

  if (!ready) return null;

  return (
    <WindowFrame skin={skin} title={!id ? t('Save file') : item?.status === 'completed' ? t('Download complete') : item?.status === 'failed' ? t('Download failed') : t('Downloading')} onClose={closeWindow}>
      {!id ? (
        request &&
        (full ? (
          <Box sx={{ p: 5 }}>
            <AddForm initial={request} windowed onCancel={closeWindow} onDone={(newId) => started(newId)} />
          </Box>
        ) : (
          <QuickStart request={request} onStarted={started} onMore={() => setFull(true)} />
        ))
      ) : (
        <Progress d={item} gone={gone} />
      )}
      <WindowToasts />
    </WindowFrame>
  );
}

/* ---------------------------------------------------------------- start */

function QuickStart({ request, onStarted, onMore }: { request: AddRequest; onStarted: (id: string | null) => void; onMore: () => void }) {
  const settings = useApp((s) => s.settings);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [name, setName] = useState(request.filename ?? '');
  const [dir, setDir] = useState<string | null>(request.dir ?? null);
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<{ existing: Duplicate; answer: (yes: boolean) => void } | null>(null);
  const ref = useFitHeight(WIDTH, true);
  const media = request.kind === 'media';

  useEffect(() => {
    if (media || (request.filename && request.total)) return;
    let live = true;
    api
      .probeUrl(request.url, request.referrer ?? null, request.cookies ?? [])
      .then((p) => {
        if (!live) return;
        setProbe(p);
        setName((cur) => cur || p.filename || '');
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [request, media]);

  const shown = name || request.pageTitle || request.url.split(/[?#]/)[0].split('/').pop() || request.url;
  const total = request.total ?? probe?.total ?? null;
  const category = (guessCategory(shown, settings?.categoryExtensions ?? {}) as Category) ?? 'other';
  const Icon = categoryInfo(category).icon;
  const folderLabel = dir || (settings?.organizeByCategory ? t(CATEGORIES.find((c) => c.key === category)?.label ?? 'Other') : t('Downloads'));

  async function start(later: boolean) {
    setBusy(true);
    const req: AddRequest = { ...request, filename: name.trim() || request.filename || null, dir, later, startPaused: later || request.startPaused };
    const newId = await addCheckedFull(req, (existing) => new Promise<boolean>((answer) => setDup({ existing, answer })));
    setDup(null);
    setBusy(false);
    if (newId) onStarted(newId);
  }

  return (
    <Box
      ref={ref}
      sx={{ p: 5 }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !busy && !dup) {
          e.preventDefault();
          void start(false);
        }
      }}
    >
      <Flex direction="row" spacing={3} alignItems="center">
        <Box sx={{ width: 40, height: 40, borderRadius: 'var(--skin-field)', bgcolor: 'background.muted', display: 'grid', placeItems: 'center', color: 'primary.main', flexShrink: 0 }}>
          <Icon size={20} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {media ? (
            <Typography variant="subtitle1" noWrap title={shown}>
              {shown}
            </Typography>
          ) : (
            <TextField
              value={name}
              placeholder={shown}
              onChange={(e) => setName(e.target.value)}
              variant="standard"
              fullWidth
              autoFocus
              slotProps={{ htmlInput: { 'aria-label': t('File name'), spellCheck: false, style: { fontWeight: 600, fontSize: 15 } } }}
            />
          )}
          <Typography variant="body2" color="text.secondary" noWrap sx={{ mt: 0.5 }}>
            {[total ? bytes(total) : probe ? t('Size unknown') : media ? t('Video or audio') : null, hostOf(request.url)].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      </Flex>

      <Flex direction="row" alignItems="center" spacing={2} sx={{ mt: 4, py: 2, px: 3, borderRadius: 'var(--skin-field)', bgcolor: 'background.muted' }}>
        <FolderOpen size={16} />
        <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap title={dir ?? undefined}>
          {folderLabel}
        </Typography>
        <Button
          size="small"
          onClick={async () => {
            const picked = await pickFolder(dir ?? settings?.downloadDir);
            if (picked) setDir(picked);
          }}
        >
          {t('Change')}
        </Button>
      </Flex>

      {probe?.error && (
        <Typography variant="body2" color="error" sx={{ mt: 2 }}>
          {probe.error}
        </Typography>
      )}

      {dup && (
        <Alert
          severity="warning"
          sx={{ mt: 3 }}
          action={
            <Flex direction="row" spacing={1}>
              <Button size="small" color="inherit" onClick={() => dup.answer(false)}>
                {t('Cancel')}
              </Button>
              <Button size="small" color="inherit" onClick={() => dup.answer(true)}>
                {t('Download again')}
              </Button>
            </Flex>
          }
        >
          {dup.existing.status === 'completed' || dup.existing.previous ? t('You downloaded this file before.') : t('This file is already in the list.')}
        </Alert>
      )}

      <Flex direction="row" alignItems="center" spacing={2} sx={{ mt: 4 }}>
        <Button size="small" onClick={onMore} sx={{ mr: 'auto', px: 1, color: 'text.secondary' }}>
          {t('More options')}
        </Button>
        <Button onClick={closeWindow}>{t('Cancel')}</Button>
        <Button variant="outlined" disabled={busy} onClick={() => start(true)} title={t('Adds it to the queue without starting')}>
          {t('Later')}
        </Button>
        <Button variant="contained" disabled={busy} onClick={() => start(false)}>
          {t('Download')}
        </Button>
      </Flex>
    </Box>
  );
}

/* ------------------------------------------------------------- progress */

function Progress({ d, gone }: { d: Download | null; gone: boolean }) {
  const settings = useApp((s) => s.settings);
  const wasDone = useRef(false);
  const ref = useFitHeight(PROGRESS_WIDTH, true);

  const open = useCallback(() => {
    if (!d) return;
    const askInOwnWindow = () => api.openConfirmWindow(d.id).catch(() => api.noticeShowDownload(d.id, true)).catch(() => {}).finally(closeWindow);
    if (isDisguised(d, settings) || settings?.askBeforeOpeningFiles || (PROGRAM_FILE.test(d.name) && settings?.askBeforeStartingPrograms !== false)) {
      askInOwnWindow();
      return;
    }
    api.openFile(d.id).then(closeWindow, (e) => {
      const s = String(e);
      if (/confirm_start|blocked_threat/.test(s)) askInOwnWindow();
      else toast('error', s);
    });
  }, [d, settings]);

  // What the user chose earlier for finished downloads (Settings → Browser → Download window).
  const finished = d?.status === 'completed';
  useEffect(() => {
    if (finished && !wasDone.current && d && settings?.askRememberFinish) {
      if (settings.askOpenFolder) api.showInFolder(d.id).catch(() => {});
      if (settings.askOpenFile) open();
      if (settings.askCloseWindow) setTimeout(closeWindow, 400);
    }
    wasDone.current = !!finished;
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  if (gone && !d) {
    return (
      <Box ref={ref} sx={{ p: 5 }}>
        <Typography variant="body1">{t('This download was removed from the list.')}</Typography>
        <Flex direction="row" justifyContent="flex-end" sx={{ mt: 4 }}>
          <Button variant="contained" onClick={closeWindow}>
            {t('Close')}
          </Button>
        </Flex>
      </Box>
    );
  }
  if (!d) return <Box ref={ref} sx={{ height: 120 }} />;

  const Icon = categoryInfo(d.category).icon;
  const failed = d.status === 'failed';
  const paused = d.status === 'paused';
  const tool = d.status === 'active' && d.toolName ? d.toolName : null;
  const p = tool ? percent(d.toolDownloaded, d.toolTotal) : percent(d.downloaded, d.total);
  const left = d.total && d.speed > 0 ? (d.total - d.downloaded) / d.speed : null;
  const meta = finished
    ? [bytes(d.total ?? d.downloaded), t('Finished')]
    : failed
      ? [d.error || t('Failed')]
      : [
          d.total ? `${bytes(d.downloaded)} / ${bytes(d.total)}` : bytes(d.downloaded),
          d.status === 'active' && d.speed > 0 ? speed(d.speed) : itemStatus(d).label,
          d.status === 'active' && left !== null ? t('{time} left', { time: duration(left) }) : null
        ];

  return (
    <Box ref={ref} sx={{ p: 5 }}>
      <Flex direction="row" spacing={3} alignItems="center">
        <Box sx={{ width: 36, height: 36, borderRadius: 'var(--skin-field)', bgcolor: 'background.muted', display: 'grid', placeItems: 'center', color: finished ? 'success.main' : failed ? 'error.main' : 'primary.main', flexShrink: 0 }}>
          <Icon size={18} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap title={d.name}>
            {d.name || t('Download file')}
          </Typography>
          <Typography variant="body2" color={failed ? 'error' : 'text.secondary'} noWrap className="tabular-nums" title={failed ? d.error ?? undefined : undefined}>
            {meta.filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      </Flex>

      {!finished && (
        <LinearProgress
          variant={d.total || tool ? 'determinate' : 'indeterminate'}
          value={p}
          color="brand"
          aria-label={t('Progress')}
          sx={{ mt: 3, height: 4, opacity: paused || failed ? 0.5 : 1 }}
        />
      )}

      <Flex direction="row" alignItems="center" spacing={2} sx={{ mt: 4 }}>
        <Button
          size="small"
          onClick={() => {
            api.noticeShowDownload(d.id, false).catch(() => {});
            closeWindow();
          }}
          sx={{ mr: 'auto', px: 1, color: 'text.secondary' }}
        >
          {t('Details')}
        </Button>
        {finished ? (
          <>
            <Button onClick={() => api.showInFolder(d.id).then(closeWindow).catch(() => {})}>{t('Show in folder')}</Button>
            <Button variant="contained" onClick={open} autoFocus>
              {t('Open')}
            </Button>
          </>
        ) : failed ? (
          <>
            <Button onClick={closeWindow}>{t('Close')}</Button>
            <Button variant="contained" onClick={() => run(() => api.resume(d.id))}>
              {t('Try again')}
            </Button>
          </>
        ) : (
          <>
            <Button
              onClick={async () => {
                await run(() => api.remove(d.id, true));
                closeWindow();
              }}
            >
              {t('Cancel')}
            </Button>
            <Button variant="outlined" onClick={() => run(() => (paused ? api.resume(d.id) : api.pause(d.id)))}>
              {paused ? t('Resume') : t('Pause')}
            </Button>
            <Button variant="contained" onClick={closeWindow} title={t('The download continues in Segirt')}>
              {t('Hide')}
            </Button>
          </>
        )}
      </Flex>
    </Box>
  );
}

