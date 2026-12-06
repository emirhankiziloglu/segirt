import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { X } from 'lucide-react';
import type { Notice } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { PROGRAM_FILE } from '../lib/model';
import { initSecondary, useApp } from '../lib/store';
import { shadow, type StatusTone } from '../theme';
import { Flex } from '../components/Flex';

const TONE: Record<Notice['tone'], StatusTone> = { accent: 'info', ok: 'success', warn: 'pending', bad: 'danger' };

function lifetime(n: Notice) {
  if (n.kind === 'threat') return 0;
  if (n.tone === 'bad') return 20000;
  return n.kind === 'started' ? 6000 : 9000;
}

/** Corner notifications. The window is transparent; only the cards are visible. */
export function NoticeWindow() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const hovered = useRef(new Set<number>());
  useApp((s) => s.langRev);

  const dismiss = useCallback(async (id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    await api.noticeDismiss(id).catch(() => {});
    setNotices(await api.noticeList().catch(() => []));
  }, []);

  const schedule = useCallback(
    (n: Notice) => {
      if (timers.current.has(n.id) || hovered.current.has(n.id) || !lifetime(n)) return;
      timers.current.set(n.id, setTimeout(() => dismiss(n.id), lifetime(n)));
    },
    [dismiss]
  );

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    let stop: (() => void) | undefined;
    (async () => {
      const settings = await api.getSettings().catch(() => null);
      if (settings) await initSecondary(settings);
      const refresh = async () => setNotices(await api.noticeList().catch(() => []));
      stop = await listen('notice://changed', refresh);
      await refresh();
    })();
    return () => stop?.();
  }, []);

  useEffect(() => {
    notices.forEach(schedule);
    const h = notices.length && box.current ? Math.ceil(box.current.getBoundingClientRect().height) : 0;
    api.noticeLayout(h).catch(() => {});
  }, [notices, schedule]);

  const hold = (n: Notice, on: boolean) => {
    if (on) {
      hovered.current.add(n.id);
      clearTimeout(timers.current.get(n.id));
      timers.current.delete(n.id);
    } else {
      hovered.current.delete(n.id);
      schedule(n);
    }
  };

  async function open(n: Notice) {
    if (!n.download) return;
    if (PROGRAM_FILE.test(n.body)) {
      await api.openConfirmWindow(n.download).catch(() => api.noticeShowDownload(n.download, true));
      return dismiss(n.id);
    }
    const err = await api.openFile(n.download).then(
      () => '',
      (e) => String(e)
    );
    if (/confirm_start|blocked_threat/.test(err)) await api.openConfirmWindow(n.download).catch(() => {});
    else if (err) await api.noticeShowDownload(n.download, true).catch(() => {});
    dismiss(n.id);
  }

  return (
    <Flex ref={box} spacing={2} sx={{ p: 2 }}>
      {notices.map((n) => (
        <Box
          key={n.id}
          role="status"
          onMouseEnter={() => hold(n, true)}
          onMouseLeave={() => hold(n, false)}
          sx={(t) => ({
            p: 4,
            borderRadius: '14px',
            bgcolor: t.vars.palette.background.paper,
            boxShadow: shadow.menu,
            border: `1px solid ${t.vars.palette.line.main}`,
            borderLeft: `3px solid ${t.vars.palette.status[TONE[n.tone]].fg}`
          })}
        >
          <Flex direction="row" spacing={2} alignItems="flex-start">
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle2">{n.title}</Typography>
              {n.body && (
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  {n.body}
                </Typography>
              )}
            </Box>
            <IconButton size="small" aria-label={t('Close')} onClick={() => dismiss(n.id)}>
              <X size={16} />
            </IconButton>
          </Flex>
          {n.download && (
            <Flex direction="row" spacing={1} sx={{ mt: 2 }}>
              {n.kind === 'done' && (
                <Button size="small" variant="contained" onClick={() => open(n)}>
                  {t('Open file')}
                </Button>
              )}
              {n.kind === 'done' && (
                <Button size="small" variant="outlined" onClick={() => (api.showInFolder(n.download!).catch(() => {}), dismiss(n.id))}>
                  {t('Show in folder')}
                </Button>
              )}
              {n.kind !== 'done' && (
                <Button size="small" variant="outlined" onClick={() => (api.noticeShowDownload(n.download, false).catch(() => {}), dismiss(n.id))}>
                  {t('Show')}
                </Button>
              )}
            </Flex>
          )}
        </Box>
      ))}
    </Flex>
  );
}
