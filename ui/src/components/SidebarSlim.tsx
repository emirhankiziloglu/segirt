// The sidebar holds places: Downloads (what is downloading) and the Library (what you have) with
// its categories in colour (each opens the Library on that category), plus a "Needs you" list that only appears while something waits for the user: failed
// downloads, expired links, CAPTCHAs, archives that ask for a password. Status, queue, tag and
// category filters live in the download list itself (ViewFilter.tsx).
import { useEffect, useMemo } from 'react';
import { Box, ButtonBase, LinearProgress, Typography } from '@mui/material';
import { AlertTriangle, ArrowDownToLine, KeyRound, Library, Link2Off, Lock, Rss, Settings as SettingsIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { t } from '../lib/i18n';
import { bytes, count } from '../lib/format';
import { goTo, openLibrary, openSettings, refreshDisk, refreshLibrary, setCaptchaPanel, useApp } from '../lib/store';
import { CATEGORIES, type Page, type View } from '../lib/model';
import { libraryCategory, matchesView } from '../lib/views';
import { IconBox, SegirtMark } from './common';
import { Flex } from './Flex';

export const SIDEBAR_WIDTH = 232;

function NavItem({
  icon: Icon,
  label,
  n,
  active = false,
  tone,
  color,
  onClick
}: {
  icon: LucideIcon;
  label: string;
  n?: number;
  active?: boolean;
  /** "Needs you" rows take the warning colour. */
  tone?: 'warn';
  /** A category row: its icon in a tile of the category's colour. */
  color?: string;
  onClick: () => void;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      sx={(th) => ({
        width: '100%',
        justifyContent: 'flex-start',
        gap: 2.5,
        px: 2,
        py: 1.25,
        mb: 0.5,
        borderRadius: '10px',
        fontSize: 14,
        fontWeight: active ? 700 : 500,
        color: active ? th.vars.palette.text.primary : tone === 'warn' ? th.vars.palette.status.pending.fg : th.vars.palette.text.secondary,
        bgcolor: active ? th.vars.palette.background.paper : 'transparent',
        boxShadow: active ? '0 1px 2px rgb(0 0 0 / .06)' : 'none',
        transition: 'background-color 120ms, color 120ms',
        '&:hover': { bgcolor: active ? th.vars.palette.background.paper : th.vars.palette.background.muted, color: th.vars.palette.text.primary },
        '&:focus-visible': { outline: `2px solid ${th.vars.palette.brand.main}`, outlineOffset: -2 }
      })}
    >
      {color ? <IconBox icon={Icon} size={26} color={color} active={active} /> : <Icon size={18} strokeWidth={active ? 2.2 : 1.9} style={{ flexShrink: 0 }} />}
      <Box component="span" sx={{ flex: 1, textAlign: 'left', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {label}
      </Box>
      {!!n && (
        <Box component="span" className="tabular-nums" sx={{ fontSize: 12, fontWeight: 600, opacity: 0.8 }}>
          {count(n)}
        </Box>
      )}
    </ButtonBase>
  );
}

export function Sidebar({ view, page, onView }: { view: View; page: Page; onView: (v: View) => void }) {
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  const captchas = useApp((s) => s.captchas.length);
  const library = useApp((s) => s.library);
  const libraryFilter = useApp((s) => s.libraryFilter);
  // A finished download joins the Library: count it again when one finishes.
  const finished = useMemo(() => downloads.filter((d) => d.status === 'completed').length, [downloads]);
  useEffect(() => {
    void refreshLibrary();
  }, [finished]);
  const libCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of library ?? []) {
      const k = libraryCategory(i).key;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [library]);
  const disk = useApp((s) => s.disk);
  const version = useApp((s) => s.version);
  useApp((s) => s.langRev);
  useEffect(() => {
    void refreshDisk();
  }, [settings?.downloadDir]);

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

  const needs: { id: string; icon: LucideIcon; label: string; n: number; go: () => void }[] = [
    { id: 'failed', icon: AlertTriangle, label: t('Failed'), n: n.failed, go: () => onView('failed' as View) },
    { id: 'expired', icon: Link2Off, label: t('Expired links'), n: n.expired, go: () => onView('expired' as View) },
    { id: 'captcha', icon: Lock, label: t('CAPTCHA to solve'), n: captchas, go: () => setCaptchaPanel(true) },
    { id: 'password', icon: KeyRound, label: t('Archives that need a password'), n: n.password, go: () => onView('password' as View) }
  ].filter((x) => x.n > 0);

  const onDownloads = page === 'downloads';
  const needsView = ['failed', 'expired', 'password'].includes(view);
  const rss = settings?.rssEnabled !== false && (settings?.rssFeeds?.length ?? 0) > 0;
  const usedPct = disk && disk.total > 0 ? Math.round(((disk.total - disk.free) / disk.total) * 100) : 0;

  return (
    <Box
      component="nav"
      aria-label={t('Segirt')}
      sx={{ width: SIDEBAR_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column', height: '100%', px: 3, pt: 4, pb: 3 }}
    >
      <Flex direction="row" alignItems="center" spacing={2.5} sx={{ px: 1.5, mb: 5, color: 'text.primary' }} data-tauri-drag-region>
        <SegirtMark size={30} />
        <Typography sx={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>Segirt</Typography>
      </Flex>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1, px: 1 }}>
        <NavItem icon={ArrowDownToLine} label={t('Downloads')} n={n.running} active={onDownloads && !needsView} onClick={() => onView('all')} />
        <NavItem icon={Library} label={t('Library')} n={library?.length} active={page === 'history' && libraryFilter === 'all'} onClick={() => openLibrary('all')} />
        {CATEGORIES.filter((c) => libCounts[c.key]).map((c) => (
          <Box key={c.key} sx={{ pl: 2 }}>
            <NavItem
              icon={c.icon}
              label={t(c.label)}
              n={libCounts[c.key]}
              color={c.color}
              active={page === 'history' && libraryFilter === c.key}
              onClick={() => openLibrary(page === 'history' && libraryFilter === c.key ? 'all' : c.key)}
            />
          </Box>
        ))}
        {rss && <NavItem icon={Rss} label={t('RSS')} active={page === 'rss'} onClick={() => goTo('rss')} />}

        {needs.length > 0 && (
          <Box component="section" aria-label={t('Needs you')} sx={{ mt: 5 }}>
            <Typography variant="overline" color="text.secondary" sx={{ display: 'block', px: 2, mb: 1, fontWeight: 700, letterSpacing: '.06em', lineHeight: 1.6 }}>
              {t('Needs you')}
            </Typography>
            {needs.map((x) => (
              <NavItem key={x.id} icon={x.icon} label={x.label} n={x.n} tone="warn" active={onDownloads && view === x.id} onClick={x.go} />
            ))}
          </Box>
        )}
      </Box>

      {disk && disk.total > 0 && (
        <Box sx={{ px: 2, pb: 2 }} title={settings?.downloadDir}>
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
      <NavItem icon={SettingsIcon} label={t('Settings')} active={page === 'settings'} onClick={() => openSettings()} />
      <Typography variant="caption" color="text.secondary" sx={{ px: 2, pt: 1 }}>
        {version ? `Segirt ${version}` : ''}
      </Typography>
    </Box>
  );
}
