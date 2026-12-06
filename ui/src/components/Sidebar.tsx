import { useMemo } from 'react';
import { Box, Button, List, ListItemButton, Typography } from '@mui/material';
import { BarChart3, CheckCircle2, CircleStop, Download as DownloadIcon, History, Layers, Link2, Plus, Rss, Search, Settings as SettingsIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CATEGORIES, inView, type Page, type View } from '../lib/model';
import { t } from '../lib/i18n';
import { count } from '../lib/format';
import { goTo, openSettings, useApp } from '../lib/store';
import { IconBox, SegirtMark } from './common';
import { Flex } from './Flex';

export const SIDEBAR_WIDTH = 248;

function NavItem({
  icon,
  label,
  n,
  active,
  onClick
}: {
  icon: LucideIcon;
  label: string;
  n?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <ListItemButton
      onClick={onClick}
      selected={active}
      aria-current={active ? 'page' : undefined}
      sx={(t) => ({
        gap: 2.5,
        py: 1.25,
        px: 2,
        mb: 0.5,
        borderRadius: '12px',
        '&.Mui-selected, &.Mui-selected:hover': {
          bgcolor: t.vars.palette.background.paper,
          boxShadow: '0 1px 2px rgb(16 24 40 / .06), 0 2px 6px rgb(16 24 40 / .06)',
          ...t.applyStyles('dark', { boxShadow: 'none', bgcolor: t.vars.palette.background.muted })
        }
      })}
    >
      <IconBox icon={icon} size={30} active={active} />
      <Typography variant="body1" sx={{ flex: 1, minWidth: 0, fontWeight: active ? 650 : 500 }} noWrap>
        {label}
      </Typography>
      {n !== undefined && n > 0 && (
        <Typography variant="caption" color="text.secondary" className="tabular-nums">
          {count(n)}
        </Typography>
      )}
    </ListItemButton>
  );
}

export function Sidebar({
  view,
  page,
  onView,
  onAdd
}: {
  view: View;
  page: Page;
  onView: (v: View) => void;
  onAdd: () => void;
}) {
  const settingsOpen = page === 'settings';
  const onDownloads = page === 'downloads';
  const s = useApp((x) => x.settings);
  const tools: { p: Page; icon: LucideIcon; label: string; show: boolean }[] = [
    { p: 'grabber', icon: Link2, label: t('Link grabber'), show: true },
    { p: 'rss', icon: Rss, label: t('RSS'), show: s?.rssEnabled !== false },
    { p: 'search', icon: Search, label: t('Torrent search'), show: s?.torrentEnabled !== false },
    { p: 'stats', icon: BarChart3, label: t('Statistics'), show: s?.showStats !== false },
    { p: 'history', icon: History, label: t('History'), show: s?.showHistory !== false && s?.historyEnabled !== false }
  ];
  const downloads = useApp((s) => s.downloads);
  const version = useApp((s) => s.version);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    const views: View[] = ['all', 'running', 'completed', 'stopped', ...CATEGORIES.map((x) => x.key)];
    for (const v of views) c[v] = downloads.filter((d) => inView(d, v)).length;
    return c;
  }, [downloads]);

  const main: { v: View; icon: LucideIcon; label: string }[] = [
    { v: 'all', icon: Layers, label: t('All downloads') },
    { v: 'running', icon: DownloadIcon, label: t('In progress') },
    { v: 'completed', icon: CheckCircle2, label: t('Completed') },
    { v: 'stopped', icon: CircleStop, label: t('Paused or failed') }
  ];

  return (
    <Box
      component="nav"
      aria-label={t('Downloads')}
      sx={{ width: SIDEBAR_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column', height: '100%', px: 3, pt: 4, pb: 3 }}
    >
      <Flex direction="row" alignItems="center" spacing={2.5} sx={{ px: 1.5, mb: 5, color: 'text.primary' }}>
        <SegirtMark size={30} />
        <Typography sx={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>Segirt</Typography>
      </Flex>

      <Button
        variant="contained"
        size="large"
        startIcon={<Plus size={18} />}
        onClick={onAdd}
        sx={{ mb: 4, justifyContent: 'flex-start' }}
      >
        <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>
          {t('Add link')}
        </Box>
        <Box component="span" sx={{ opacity: 0.6, fontSize: 12, fontWeight: 500 }}>
          Ctrl+N
        </Box>
      </Button>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1, px: 1 }}>
        <List disablePadding>
          {main.map((m) => (
            <NavItem key={m.v} icon={m.icon} label={m.label} n={counts[m.v]} active={onDownloads && view === m.v} onClick={() => onView(m.v)} />
          ))}
        </List>
        <Typography variant="caption" color="text.secondary" component="h2" sx={{ display: 'block', px: 2, mt: 4, mb: 1.5 }}>
          {t('Categories')}
        </Typography>
        <List disablePadding>
          {CATEGORIES.map((c) => (
            <NavItem key={c.key} icon={c.icon} label={t(c.label)} n={counts[c.key]} active={onDownloads && view === c.key} onClick={() => onView(c.key)} />
          ))}
        </List>
        <Typography variant="caption" color="text.secondary" component="h2" sx={{ display: 'block', px: 2, mt: 4, mb: 1.5 }}>
          {t('Tools')}
        </Typography>
        <List disablePadding>
          {tools
            .filter((x) => x.show)
            .map((x) => (
              <NavItem key={x.p} icon={x.icon} label={x.label} active={page === x.p} onClick={() => goTo(x.p)} />
            ))}
        </List>
      </Box>

      <List disablePadding sx={{ pt: 2 }}>
        <NavItem icon={SettingsIcon} label={t('Settings')} active={settingsOpen} onClick={() => openSettings()} />
      </List>
      <Typography variant="caption" color="text.secondary" sx={{ px: 2, pt: 1.5 }}>
        {version ? `Segirt ${version}` : ''}
      </Typography>
    </Box>
  );
}
