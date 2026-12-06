import { useEffect, useState } from 'react';
import { Box, Button, IconButton, Paper, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { AlertTriangle, ArrowDownToLine, Check, FolderOpen, Link2, Lock, X } from 'lucide-react';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { dismissNotice, goTo, refreshCaptchas, run, selectDownload, setCaptchaPanel, toast, useApp } from '../../lib/store';
import { shadow } from '../../theme';
import { openDownload } from '../details/lib';
import { Flex } from '../Flex';

const cardSx = (th: { vars: { palette: { line: { main: string } } } }) => ({
  position: 'fixed' as const,
  right: 16,
  bottom: 48,
  zIndex: 1300,
  width: 'min(380px, calc(100vw - 32px))',
  borderRadius: '16px',
  overflow: 'hidden',
  boxShadow: shadow.menu,
  border: `1px solid ${th.vars.palette.line.main}`
});

/** Sites waiting for the user to solve a CAPTCHA in their browser. State and chime live in the store. */
export function CaptchaPanel() {
  const settings = useApp((s) => s.settings);
  const list = useApp((s) => s.captchas);
  const shown = useApp((s) => s.captchaPanel);
  const [, tick] = useState(0);

  useEffect(() => {
    if (!shown || !list.length) return;
    const clock = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(clock);
  }, [shown, list.length]);

  if (!shown || !list.length) return null;
  const timeout = (settings?.captchaTimeoutSecs ?? 300) * 1000;
  return (
    <Paper sx={cardSx} role="region" aria-label={t('Sites that wait for you to solve a CAPTCHA')}>
      <Flex direction="row" alignItems="center" spacing={2} sx={(th) => ({ px: 4, py: 2.5, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
        <Box sx={(th) => ({ color: th.vars.palette.status.pending.fg, display: 'flex' })}>
          <Lock size={15} />
        </Box>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          {t('Sites that wait for you to solve a CAPTCHA')}
        </Typography>
        <IconButton size="small" aria-label={t('Close')} onClick={() => setCaptchaPanel(false)}>
          <X size={14} />
        </IconButton>
      </Flex>
      <Box sx={{ maxHeight: 260, overflowY: 'auto' }}>
        {list.map((c) => {
          const left = Math.max(0, Math.round((timeout - (Date.now() - c.createdAt)) / 1000));
          return (
            <Flex key={c.id} direction="row" alignItems="center" spacing={3} sx={(th) => ({ px: 4, py: 2.5, borderBottom: `1px solid ${th.vars.palette.line.main}`, '&:last-child': { borderBottom: 0 } })}>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="subtitle2" noWrap title={c.url}>
                  {c.site}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {c.kind} · {t('{seconds} s left', { seconds: left })}
                  {settings?.captchaAutoRetry && c.download ? ` · ${t('retrying by itself')}` : ''}
                </Typography>
              </Box>
              <Button size="small" variant="outlined" onClick={() => api.captchaOpen(c.id).catch((e) => toast('error', String(e)))}>
                {t('Solve')}
              </Button>
              <IconButton size="small" aria-label={t('Dismiss')} title={t('Dismiss')} onClick={() => api.captchaDismiss(c.id).then(() => refreshCaptchas()).catch(() => {})}>
                <X size={14} />
              </IconButton>
            </Flex>
          );
        })}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={(th) => ({ display: 'block', px: 4, py: 2, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
        {t('You solve the CAPTCHA in your browser. Segirt never solves it by itself.')}
      </Typography>
    </Paper>
  );
}

const TONE = { started: 'info', finished: 'success', failed: 'danger' } as const;
const ICON = { started: ArrowDownToLine, finished: Check, failed: AlertTriangle };

/** In-window download notices (settings.inAppNotices): started, finished, failed. The store creates and expires them. */
export function NoticeStack() {
  const notices = useApp((s) => s.notices);
  const downloads = useApp((s) => s.downloads);
  if (!notices.length) return null;
  return (
    <Flex spacing={2} sx={{ position: 'fixed', right: 16, bottom: 48, zIndex: 1300, width: 340 }}>
      {notices.map((n) => {
        const d = downloads.find((x) => x.id === n.downloadId);
        const tone = TONE[n.kind];
        const Icon = ICON[n.kind];
        return (
          <Paper
            key={n.id}
            role="status"
            sx={(th) => ({ p: 3, borderRadius: '14px', boxShadow: shadow.menu, border: `1px solid ${th.vars.palette.line.main}`, borderLeft: `3px solid ${th.vars.palette.status[tone].fg}` })}
          >
            <Flex direction="row" spacing={3} alignItems="flex-start">
              <Box sx={(th) => ({ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', color: th.vars.palette.status[tone].fg, bgcolor: th.vars.palette.status[tone].bg })}>
                <Icon size={17} />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="subtitle2">{n.kind === 'started' ? t('Download started') : n.kind === 'finished' ? t('Download finished') : t('Download failed')}</Typography>
                <Typography variant="body2" color="text.secondary" noWrap title={n.name}>
                  {n.name}
                </Typography>
                {d && (
                  <Flex direction="row" spacing={1} sx={{ mt: 2 }}>
                    {n.kind === 'finished' ? (
                      <>
                        <Button size="small" variant="outlined" onClick={() => (dismissNotice(n.id), openDownload(d))}>
                          {t('Open')}
                        </Button>
                        <Button size="small" variant="outlined" startIcon={<FolderOpen size={14} />} onClick={() => (dismissNotice(n.id), run(() => api.showInFolder(n.downloadId)))}>
                          {t('Show in folder')}
                        </Button>
                      </>
                    ) : (
                      <Button size="small" variant="outlined" onClick={() => (dismissNotice(n.id), selectDownload(n.downloadId))}>
                        {t('Show')}
                      </Button>
                    )}
                  </Flex>
                )}
              </Box>
              <IconButton size="small" aria-label={t('Close')} onClick={() => dismissNotice(n.id)}>
                <X size={14} />
              </IconButton>
            </Flex>
          </Paper>
        );
      })}
    </Flex>
  );
}

/** "N links copied": the clipboard watcher found links; Show opens the Link grabber page. */
export function GrabbedCard() {
  const [links, setLinks] = useState<string[]>([]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    listen<string[]>('app://clipboard-links', (e) =>
      setLinks((cur) => {
        const next = [...cur];
        for (const l of e.payload) if (!next.includes(l)) next.push(l);
        return next.slice(-500);
      })
    ).then((u) => (live ? (stop = u) : u()));
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  if (!links.length) return null;
  const last = links[links.length - 1];
  return (
    <Paper role="status" sx={(th) => ({ ...cardSx(th), left: '50%', right: 'auto', transform: 'translateX(-50%)', width: 'min(520px, calc(100vw - 32px))', zIndex: 1400, px: 4, py: 2.5 })}>
      <Flex direction="row" alignItems="center" spacing={3}>
        <Box sx={{ display: 'flex' }}>
          <Link2 size={16} />
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="subtitle2">
            {t('Link grabber')} · {links.length === 1 ? t('1 link copied') : t('{count} links copied', { count: links.length })}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="div" title={last}>
            {last}
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          onClick={() => {
            goTo('grabber');
            setLinks([]);
          }}
        >
          {t('Show')}
        </Button>
        <IconButton size="small" aria-label={t('Clear')} title={t('Clear')} onClick={() => setLinks([])}>
          <X size={14} />
        </IconButton>
      </Flex>
    </Paper>
  );
}
