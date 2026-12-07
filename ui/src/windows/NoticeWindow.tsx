import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { AlertTriangle, ArrowDownToLine, Check, FolderOpen, Gamepad2, Info, Link2Off, Lock, Play, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Notice } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { PROGRAM_FILE } from '../lib/model';
import { initSecondary, useApp } from '../lib/store';
import { shadow, type StatusTone } from '../theme';
import { useWindowSkin } from './WindowFrame';
import { Flex } from '../components/Flex';

const TONE: Record<Notice['tone'], StatusTone> = { accent: 'info', ok: 'success', warn: 'pending', bad: 'danger' };
const ICON: Record<string, LucideIcon> = {
  started: ArrowDownToLine,
  done: Check,
  failed: AlertTriangle,
  threat: AlertTriangle,
  hash_bad: AlertTriangle,
  hash_ok: ShieldCheck,
  captcha: Lock,
  link_expired: Link2Off,
  game: Gamepad2,
  continued: Play
};

const urgent = (n: Notice) => n.kind === 'threat';

function lifetime(n: Notice) {
  if (urgent(n)) return 0;
  if (n.tone === 'bad') return 20000;
  return n.kind === 'started' ? 6000 : 9000;
}

/** Three short beeps for a threat, so it is noticed even when the user looks away. */
function alarm() {
  try {
    const ctx = new AudioContext();
    [0, 0.32, 0.64].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = i % 2 ? 660 : 880;
      const at = ctx.currentTime + offset;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.09, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.28);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1400);
  } catch {
    return;
  }
}

/** Corner notifications. The window is transparent; only the cards are visible. */
export function NoticeWindow() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const hovered = useRef(new Set<number>());
  const alarmed = useRef(new Set<number>());
  const [browsers, setBrowsers] = useState<Record<string, string | null | undefined>>({});
  useApp((s) => s.langRev);
  // The cards take the look of the browser the newest download came from.
  const newest = [...notices].reverse().find((n) => n.download);
  useWindowSkin(newest?.download ? browsers[newest.download] : null);
  useEffect(() => {
    const missing = notices.some((n) => n.download && !(n.download in browsers));
    if (!missing) return;
    api
      .downloads()
      .then((list) => setBrowsers(Object.fromEntries(list.map((d) => [d.id, d.browser ?? null]))))
      .catch(() => {});
  }, [notices, browsers]);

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

  const layout = useCallback(() => {
    const el = box.current;
    const h = el ? Math.ceil(Math.max(el.scrollHeight, el.getBoundingClientRect().height)) : 0;
    api.noticeLayout(h).catch(() => {});
  }, []);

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
    for (const n of notices) {
      if (urgent(n) && !alarmed.current.has(n.id)) {
        alarmed.current.add(n.id);
        alarm();
      }
    }
    for (const id of [...timers.current.keys()]) {
      if (!notices.some((n) => n.id === id)) {
        clearTimeout(timers.current.get(id));
        timers.current.delete(id);
      }
    }
    const frame = requestAnimationFrame(layout);
    return () => cancelAnimationFrame(frame);
  }, [notices, schedule, layout]);

  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(() => layout());
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [layout]);

  const hold = (n: Notice, on: boolean) => {
    if (urgent(n)) return;
    if (on) {
      hovered.current.add(n.id);
      clearTimeout(timers.current.get(n.id));
      timers.current.delete(n.id);
    } else {
      hovered.current.delete(n.id);
      schedule(n);
    }
  };

  /** Focus the download in the main window; a threat goes straight to its report. */
  async function show(n: Notice, start = false) {
    await api.noticeShowDownload(n.download, start, urgent(n) && !!n.download).catch(() => {});
    dismiss(n.id);
  }

  async function ask(n: Notice) {
    const ok = await api.openConfirmWindow(n.download!).then(
      () => true,
      () => false
    );
    if (ok) dismiss(n.id);
    else await show(n, true);
  }

  async function open(n: Notice) {
    if (!n.download) return;
    if (PROGRAM_FILE.test(n.body)) return ask(n);
    const answer = await api.openFile(n.download).then(
      () => '',
      (e) => String(e)
    );
    if (/confirm_start|blocked_threat/.test(answer)) await ask(n);
    else dismiss(n.id);
  }

  async function page(n: Notice) {
    if (!n.download) return;
    await api.openSourcePage(n.download).catch(() => {});
    dismiss(n.id);
  }

  async function folder(n: Notice) {
    if (!n.download) return;
    await api.showInFolder(n.download).catch(() => {});
    dismiss(n.id);
  }

  return (
    <Flex ref={box} spacing={2} sx={{ p: 2 }}>
      {notices.map((n) => {
        const Icon = ICON[n.kind] ?? Info;
        if (urgent(n)) {
          return (
            <Box
              key={n.id}
              role="alert"
              onClick={() => show(n)}
              sx={(th) => ({
                borderRadius: '14px',
                overflow: 'hidden',
                cursor: 'pointer',
                bgcolor: th.vars.palette.background.paper,
                boxShadow: shadow.menu,
                border: `1px solid ${th.vars.palette.status.danger.fg}`
              })}
            >
              <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 4, py: 3, color: '#fff', background: 'linear-gradient(135deg, #b42318, #e5483d)' }}>
                <Box
                  sx={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    bgcolor: 'rgba(255,255,255,0.2)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                    '@keyframes segirt-threat': { '0%,100%': { boxShadow: '0 0 0 0 rgba(255,255,255,0.55)' }, '50%': { boxShadow: '0 0 0 7px rgba(255,255,255,0)' } },
                    animation: 'segirt-threat 1.4s ease-in-out infinite',
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
                  }}
                >
                  <ShieldAlert size={17} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="caption" sx={{ display: 'block', opacity: 0.85, fontWeight: 600 }}>
                    Segirt · {t('Security alert')}
                  </Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                    {n.title}
                  </Typography>
                </Box>
                <IconButton
                  size="small"
                  aria-label={t('Close')}
                  onClick={(e) => {
                    e.stopPropagation();
                    dismiss(n.id);
                  }}
                  sx={{ color: '#fff', flexShrink: 0 }}
                >
                  <X size={14} />
                </IconButton>
              </Flex>
              <Flex spacing={2} sx={{ px: 4, py: 3 }}>
                <Typography variant="body2" className="selectable" sx={{ overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} title={n.body}>
                  {n.body}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('Do not open this file. Look at the report to see what was found and remove it.')}
                </Typography>
                <Flex direction="row" spacing={1.5}>
                  <Button
                    size="small"
                    variant="contained"
                    color="error"
                    startIcon={<AlertTriangle size={14} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      show(n);
                    }}
                    sx={{ flex: 1 }}
                  >
                    {t('Show the threat')}
                  </Button>
                  {n.download && (
                    <IconButton
                      size="small"
                      aria-label={t('Show in folder')}
                      title={t('Show in folder')}
                      onClick={(e) => {
                        e.stopPropagation();
                        folder(n);
                      }}
                    >
                      <FolderOpen size={16} />
                    </IconButton>
                  )}
                </Flex>
              </Flex>
            </Box>
          );
        }
        const tone = toneOf(n);
        return (
          <Box
            key={n.id}
            role="status"
            onMouseEnter={() => hold(n, true)}
            onMouseLeave={() => hold(n, false)}
            onClick={() => show(n)}
            sx={(th) => ({
              px: 3,
              py: 2.5,
              borderRadius: 'var(--skin-radius)',
              cursor: 'pointer',
              bgcolor: th.vars.palette.background.paper,
              boxShadow: shadow.menu,
              border: `1px solid ${th.vars.palette.line.main}`,
              '&:hover': { bgcolor: th.vars.palette.background.muted }
            })}
          >
            <Flex direction="row" spacing={2.5} alignItems="center">
              <Box sx={(th) => ({ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', color: th.vars.palette.status[tone].fg, bgcolor: th.vars.palette.status[tone].bg })}>
                <Icon size={15} />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" noWrap>
                  {n.title}
                </Typography>
                {n.body && (
                  <Typography variant="body2" color="text.secondary" title={n.body} noWrap>
                    {n.body}
                  </Typography>
                )}
              </Box>
              {n.kind === 'game' && (
                <Flex direction="row" spacing={1} onClick={(e) => e.stopPropagation()}>
                  <Button size="small" onClick={() => void api.shareGameChoice('keep').then(() => dismiss(n.id))}>
                    {t('Carry on')}
                  </Button>
                  <Button size="small" onClick={() => void api.shareGameChoice('slow').then(() => dismiss(n.id))}>
                    {t('Slow down')}
                  </Button>
                  <Button size="small" variant="contained" onClick={() => void api.shareGameChoice('pause').then(() => dismiss(n.id))}>
                    {t('Pause')}
                  </Button>
                </Flex>
              )}
              {n.kind === 'link_expired' && n.download && (
                <Button
                  size="small"
                  variant="contained"
                  onClick={(e) => {
                    e.stopPropagation();
                    void page(n);
                  }}
                >
                  {t('Open the page')}
                </Button>
              )}
              {n.kind === 'done' && n.download && (
                <>
                  <IconButton
                    size="small"
                    aria-label={t('Show in folder')}
                    title={t('Show in folder')}
                    onClick={(e) => {
                      e.stopPropagation();
                      folder(n);
                    }}
                    sx={{ borderRadius: 'var(--skin-button)' }}
                  >
                    <FolderOpen size={16} />
                  </IconButton>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={(e) => {
                      e.stopPropagation();
                      open(n);
                    }}
                  >
                    {t('Open')}
                  </Button>
                </>
              )}
              <IconButton
                size="small"
                aria-label={t('Close')}
                onClick={(e) => {
                  e.stopPropagation();
                  dismiss(n.id);
                }}
              >
                <X size={16} />
              </IconButton>
            </Flex>
          </Box>
        );
      })}
    </Flex>
  );
}

function toneOf(n: Notice): StatusTone {
  return TONE[n.tone] ?? 'info';
}
