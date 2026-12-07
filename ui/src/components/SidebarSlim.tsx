// The sidebar: the two places (Downloads: what is downloading; Library: what you have), the
// Library's categories in colour (each opens the Library on that category), and "Needs you" while
// something waits for the user (failed downloads, expired links, CAPTCHAs, archive passwords).
// Every row is built the same way (icon tile, label, count) so the column stays even.
import { useEffect, useMemo } from 'react';
import { Box, Divider, LinearProgress, ListItemButton, Typography } from '@mui/material';
import { AlertTriangle, ArrowDownToLine, KeyRound, Library, Link2Off, Lock, Rss, Settings as SettingsIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { t } from '../lib/i18n';
import { bytes, count } from '../lib/format';
import { goTo, openLibrary, openSettings, refreshDisk, refreshLibrary, setCaptchaPanel, useApp } from '../lib/store';
import { CATEGORIES, type Page, type View } from '../lib/model';
import { libraryCategory, matchesView } from '../lib/views';
import { IconBox, SegirtMark } from './common';
import { Flex } from './Flex';

export const SIDEBAR_WIDTH = 248;

/** Warning colours of the "Needs you" tiles. */
const RED = '#EF4444';
const AMBER = '#F59E0B';

function Row({ icon, label, n, active = false, color, onClick }: { icon: LucideIcon; label: string; n?: number; active?: boolean; color?: string; onClick: () => void }) {
  return (
    <ListItemButton
      onClick={onClick}
      selected={active}
      aria-current={active ? 'page' : undefined}
      sx={(th) => ({
        // ListItemButton grows by default; in the sidebar's column every row keeps its height.
        flexGrow: 0,
        gap: 2.5,
        py: 0.75,
        px: 1.5,
        mb: 0.25,
        minHeight: 42,
        borderRadius: '12px',
        '&.Mui-selected, &.Mui-selected:hover': {
          bgcolor: th.vars.palette.background.paper,
          boxShadow: '0 1px 2px rgb(16 24 40 / .06), 0 2px 6px rgb(16 24 40 / .06)',
          ...th.applyStyles('dark', { boxShadow: 'none', bgcolor: th.vars.palette.background.muted })
        }
      })}
    >
      <IconBox icon={icon} size={30} active={active} color={color} />
      <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0, fontWeight: active ? 650 : 500, color: active ? 'text.primary' : 'text.secondary' }}>
        {label}
      </Typography>
      {!!n && (
        <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ fontWeight: 600 }}>
          {count(n)}
        </Typography>
      )}
    </ListItemButton>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Typography variant="caption" component="h2" color="text.secondary" sx={{ display: 'block', px: 1.5, mt: 4, mb: 1, fontWeight: 600 }}>
      {children}
    </Typography>
  );
}

export function Sidebar({ view, page, onView }: { view: View; page: Page; onView: (v: View) => void }) {
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  const captchas = useApp((s) => s.captchas.length);
  const library = useApp((s) => s.library);
  const libraryFilter = useApp((s) => s.libraryFilter);
  const disk = useApp((s) => s.disk);
  const version = useApp((s) => s.version);
  useApp((s) => s.langRev);

  useEffect(() => {
    void refreshDisk();
  }, [settings?.downloadDir]);
  // A finished download joins the Library: count again when one finishes.
  const finished = useMemo(() => downloads.filter((d) => d.status === 'completed').length, [downloads]);
  useEffect(() => {
    void refreshLibrary();
  }, [finished]);

  const n = useMemo(() => {
    const c = { running: 0, failed: 0, expired: 0, password: 0 };
    for (const d of downloads) {
      if (d.status === 'active' || d.status === 'queued') c.running++;
      if (matchesView(d, 'failed', settings)) c.failed++;
      if (matchesView(d, 'expired', settings)) c.expired++;
      if (matchesView(d, 'password', settings)) c.password++;
    }
    return c;
  }, [downloads, settings]);
  const libCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of library ?? []) {
      const k = libraryCategory(i).key;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [library]);

  const needs = [
    { id: 'failed', icon: AlertTriangle, label: t('Failed'), n: n.failed, color: RED, go: () => onView('failed' as View) },
    { id: 'expired', icon: Link2Off, label: t('Expired links'), n: n.expired, color: AMBER, go: () => onView('expired' as View) },
    { id: 'captcha', icon: Lock, label: t('CAPTCHA to solve'), n: captchas, color: AMBER, go: () => setCaptchaPanel(true) },
    { id: 'password', icon: KeyRound, label: t('Archives that need a password'), n: n.password, color: AMBER, go: () => onView('password' as View) }
  ].filter((x) => x.n > 0);

  const onDownloads = page === 'downloads';
  const needsView = ['failed', 'expired', 'password'].includes(view);
  const onLibrary = page === 'history';
  const rss = settings?.rssEnabled !== false && (settings?.rssFeeds?.length ?? 0) > 0;
  const usedPct = disk && disk.total > 0 ? Math.round(((disk.total - disk.free) / disk.total) * 100) : 0;

  return (
    <Box component="nav" aria-label="Segirt" sx={{ width: SIDEBAR_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column', height: '100%', px: 3, pt: 4, pb: 3 }}>
      <Flex direction="row" alignItems="center" spacing={2.5} sx={{ px: 1.5, mb: 4, color: 'text.primary' }}>
        <SegirtMark size={30} />
        <Typography sx={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>Segirt</Typography>
      </Flex>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1, px: 1 }}>
        <Row icon={ArrowDownToLine} label={t('Downloads')} n={n.running} active={onDownloads && !needsView} onClick={() => onView('all')} />
        <Row icon={Library} label={t('Library')} n={library?.length} active={onLibrary && libraryFilter === 'all'} onClick={() => openLibrary('all')} />
        {rss && <Row icon={Rss} label={t('RSS')} active={page === 'rss'} onClick={() => goTo('rss')} />}

        {needs.length > 0 && (
          <Box component="section" aria-label={t('Needs you')}>
            <Heading>{t('Needs you')}</Heading>
            {needs.map((x) => (
              <Row key={x.id} icon={x.icon} label={x.label} n={x.n} color={x.color} active={onDownloads && view === x.id} onClick={x.go} />
            ))}
          </Box>
        )}

        <Box component="section" aria-label={t('Categories')}>
          <Heading>{t('Categories')}</Heading>
          {CATEGORIES.map((c) => (
            <Row
              key={c.key}
              icon={c.icon}
              label={t(c.label)}
              n={libCounts[c.key]}
              color={c.color}
              active={onLibrary && libraryFilter === c.key}
              onClick={() => openLibrary(onLibrary && libraryFilter === c.key ? 'all' : c.key)}
            />
          ))}
        </Box>
      </Box>

      <Divider sx={{ my: 2 }} />
      {disk && disk.total > 0 && (
        <Box sx={{ px: 1.5, pb: 2 }} title={settings?.downloadDir}>
          <Flex direction="row" justifyContent="space-between" sx={{ mb: 0.75 }}>
            <Typography variant="caption" color="text.secondary">
              {t('Downloads')}
            </Typography>
            <Typography variant="caption" color="text.secondary" className="tabular-nums">
              {bytes(disk.free)} {t('free')}
            </Typography>
          </Flex>
          <LinearProgress variant="determinate" color={usedPct > 90 ? 'error' : 'brand'} value={usedPct} aria-label={t('Disk space used')} />
        </Box>
      )}
      <Row icon={SettingsIcon} label={t('Settings')} active={page === 'settings'} onClick={() => openSettings()} />
      <Typography variant="caption" color="text.secondary" sx={{ px: 1.5, pt: 1 }}>
        {version ? `Segirt ${version}` : ''}
      </Typography>
    </Box>
  );
}
