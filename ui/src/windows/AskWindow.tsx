import { useEffect, useState } from 'react';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { ExternalLink, FolderOpen, Pause, Play, RotateCcw } from 'lucide-react';
import type { AddRequest, Download } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, duration, percent, percentText, speed } from '../lib/format';
import { PROGRAM_FILE, categoryInfo, statusOf } from '../lib/model';
import { initSecondary, run, useApp } from '../lib/store';
import { AddForm } from '../components/AddForm';
import { IconBox, StatusBadge } from '../components/common';
import { Flex } from '../components/Flex';

const win = getCurrentWindow();
const close = () => win.close().catch(() => win.destroy());

/** Browser hand-off window: confirm the download, then show its progress. */
export function AskWindow() {
  const [request, setRequest] = useState<AddRequest | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [item, setItem] = useState<Download | null>(null);
  const ready = useApp((s) => s.ready);
  useApp((s) => s.langRev);

  useEffect(() => {
    let stops: (() => void)[] = [];
    (async () => {
      const got = await api.askRequest().catch(() => null);
      const watch = got ? null : await api.askProgress().catch(() => null);
      if (!got && !watch) return close();
      await initSecondary(got ? got[1] : watch![1]);
      const pick = (list: Download[]) => setItem((cur) => list.find((d) => d.id === (cur?.id ?? watchId)) ?? cur);
      let watchId = watch ? watch[0] : '';
      stops = [
        await listen<Download[]>('downloads://changed', (e) => pick(e.payload)),
        await listen<Download[]>('downloads://patch', (e) => pick(e.payload))
      ];
      if (got) setRequest(got[0]);
      else {
        watchId = watch![0];
        setId(watchId);
      }
    })();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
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
      .then((list) => setItem(list.find((d) => d.id === id) ?? null))
      .catch(() => {});
  }, [id]);

  async function started(newId: string | null) {
    if (!newId) return close();
    await api.askStarted().catch(() => {});
    setId(newId);
    await win.setSize(new LogicalSize(520, 300)).catch(() => {});
  }

  if (!ready) return null;

  return (
    <Box sx={(t) => ({ height: '100vh', bgcolor: t.vars.palette.background.paper, p: 6, overflowY: 'auto' })}>
      {!id ? (
        request && (
          <>
            <Typography variant="h5" component="h1" sx={{ mb: 5 }}>
              {t('Download with Segirt')}
            </Typography>
            <AddForm initial={request} onCancel={close} onDone={(newId) => started(newId)} />
          </>
        )
      ) : (
        item && <Progress d={item} />
      )}
    </Box>
  );
}

function Progress({ d }: { d: Download }) {
  const st = statusOf(d);
  const p = percent(d.downloaded, d.total);
  const done = d.status === 'completed';
  const open = () => {
    if (PROGRAM_FILE.test(d.name)) api.openConfirmWindow(d.id).catch(() => {}).finally(close);
    else run(() => api.openFile(d.id)).then(close);
  };
  return (
    <Flex spacing={5}>
      <Flex direction="row" spacing={3} alignItems="center">
        <IconBox icon={categoryInfo(d.category).icon} size={40} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="subtitle1" noWrap title={d.name}>
            {d.name}
          </Typography>
          <StatusBadge tone={st.tone} label={st.label} />
        </Box>
      </Flex>
      <Flex spacing={2}>
        <LinearProgress variant={d.total || done ? 'determinate' : 'indeterminate'} value={done ? 100 : p} color={d.status === 'failed' ? 'error' : 'brand'} aria-label={t('Progress')} />
        <Flex direction="row" justifyContent="space-between">
          <Typography variant="body2" color="text.secondary" className="tabular-nums">
            {d.total ? `${percentText(done ? 100 : p)} · ${bytes(d.downloaded)} / ${bytes(d.total)}` : bytes(d.downloaded)}
          </Typography>
          <Typography variant="body2" color="text.secondary" className="tabular-nums">
            {d.status === 'active' ? `${speed(d.speed)}${d.eta != null ? ` · ${t('{time} left', { time: duration(d.eta) })}` : ''}` : ''}
          </Typography>
        </Flex>
        {d.status === 'failed' && d.error && (
          <Typography variant="body2" color="error" sx={{ overflowWrap: 'anywhere' }}>
            {d.error}
          </Typography>
        )}
      </Flex>
      <Flex direction="row" spacing={2} justifyContent="flex-end">
        {done ? (
          <>
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => run(() => api.showInFolder(d.id)).then(close)}>
              {t('Show in folder')}
            </Button>
            <Button variant="contained" startIcon={<ExternalLink size={16} />} onClick={open}>
              {t('Open file')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="text" onClick={close}>
              {t('Hide')}
            </Button>
            {d.status === 'failed' ? (
              <Button variant="contained" startIcon={<RotateCcw size={16} />} onClick={() => run(() => api.resume(d.id))}>
                {t('Retry')}
              </Button>
            ) : d.status === 'paused' ? (
              <Button variant="contained" startIcon={<Play size={16} />} onClick={() => run(() => api.resume(d.id))}>
                {t('Resume')}
              </Button>
            ) : (
              <Button variant="outlined" startIcon={<Pause size={16} />} onClick={() => run(() => api.pause(d.id))}>
                {t('Pause')}
              </Button>
            )}
          </>
        )}
      </Flex>
    </Flex>
  );
}
