// Filters of the download list, above it: status chips that only appear when they have something
// to separate, and a Filter menu for categories, queues, tags and sources (they used to fill the
// sidebar; most people never touch them).
import { useMemo, useState } from 'react';
import { Box, Chip, Divider, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem } from '@mui/material';
import { Check, File as FileIcon, Film, Folder, Link2, ListFilter, ListOrdered, Magnet, Tag, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { t } from '../lib/i18n';
import { count } from '../lib/format';
import { CATEGORIES, customCategoryColor, type View } from '../lib/model';
import { matchesView, viewTitle } from '../lib/views';
import { useApp } from '../lib/store';
import { Flex } from './Flex';

const STATUS_CHIPS: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'In progress' },
  { id: 'queued', label: 'Queued' },
  { id: 'paused', label: 'Paused' },
  { id: 'completed', label: 'Finished' }
];

const KINDS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'kind:http', label: 'Direct links', icon: Link2 },
  { id: 'kind:media', label: 'Media', icon: Film },
  { id: 'kind:torrent', label: 'Torrents', icon: Magnet }
];

/** Views the Filter menu sets (the chip shows them so they can be cleared). */
const isMenuView = (v: string) => v.startsWith('queue:') || v.startsWith('tag:') || v.startsWith('kind:') || v.startsWith('custom:') || CATEGORIES.some((c) => c.key === v);

export function ViewFilter({ view, onView }: { view: string; onView: (v: View) => void }) {
  const downloads = useApp((s) => s.downloads);
  const settings = useApp((s) => s.settings);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    const views = [
      ...STATUS_CHIPS.map((s) => s.id),
      ...KINDS.map((k) => k.id),
      ...CATEGORIES.map((x) => x.key as string),
      ...(settings?.customCategories ?? []).map((x) => `custom:${x.name}`),
      'queue:main',
      ...(settings?.queues ?? []).map((q) => `queue:${q.id}`)
    ];
    for (const v of views) c[v] = downloads.filter((d) => matchesView(d, v, settings)).length;
    for (const d of downloads) for (const tag of d.tags ?? []) c[`tag:${tag}`] = (c[`tag:${tag}`] ?? 0) + 1;
    return c;
  }, [downloads, settings]);

  const chips = STATUS_CHIPS.filter((s) => s.id === 'all' || counts[s.id] > 0 || view === s.id);
  const tags = Object.keys(counts).filter((k) => k.startsWith('tag:'));
  const queues = settings?.queues ?? [];
  const cats = [
    ...CATEGORIES.filter((c) => counts[c.key]).map((c) => ({ id: c.key as string, label: t(c.label), icon: c.icon, color: c.color })),
    ...(settings?.customCategories ?? []).filter((c) => counts[`custom:${c.name}`]).map((c) => ({ id: `custom:${c.name}`, label: c.name, icon: Folder, color: customCategoryColor(c.name, c.icon) }))
  ];
  const kinds = KINDS.filter((k) => counts[k.id]);
  // Nothing worth a menu: one category and one source, no queues or tags.
  const menuUseful = cats.length > 1 || kinds.length > 1 || queues.length > 0 || tags.length > 0;
  if (downloads.length === 0) return null;

  const pick = (v: string) => {
    setAnchor(null);
    onView((view === v ? 'all' : v) as View);
  };
  const item = (id: string, label: string, Icon: LucideIcon, color?: string) => (
    <MenuItem key={id} selected={view === id} onClick={() => pick(id)}>
      <ListItemIcon sx={{ color }}>
        <Icon size={16} />
      </ListItemIcon>
      <ListItemText>{label}</ListItemText>
      <Box component="span" className="tabular-nums" sx={{ ml: 2, color: 'text.secondary', fontSize: 12 }}>
        {count(counts[id] ?? 0)}
      </Box>
      {view === id && <Check size={14} style={{ marginLeft: 8 }} />}
    </MenuItem>
  );

  return (
    <Flex direction="row" alignItems="center" spacing={1.5} sx={{ px: 6, pb: 3, flexWrap: 'wrap', rowGap: 1.5 }} role="toolbar" aria-label={t('Filter the list')}>
      {chips.map((s) => {
        const on = view === s.id;
        return (
          <Chip
            key={s.id}
            label={`${t(s.label)} ${count(counts[s.id] ?? 0)}`}
            variant={on ? 'filled' : 'outlined'}
            color={on ? 'primary' : 'default'}
            aria-pressed={on}
            onClick={() => onView((on && s.id !== 'all' ? 'all' : s.id) as View)}
            sx={{ fontWeight: 600 }}
          />
        );
      })}
      {isMenuView(view) && (
        <Chip label={viewTitle(view)} color="primary" onDelete={() => onView('all')} deleteIcon={<X size={14} />} sx={{ fontWeight: 600 }} />
      )}
      {menuUseful && (
        <Chip
          icon={<ListFilter size={14} />}
          label={t('Filter')}
          variant="outlined"
          onClick={(e) => setAnchor(e.currentTarget)}
          aria-haspopup="menu"
          sx={{ fontWeight: 600, '& .MuiChip-icon': { ml: 1.25 } }}
        />
      )}
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { minWidth: 240, maxHeight: '70vh' } } }}>
        {cats.length > 1 && [<ListSubheader key="hc">{t('Categories')}</ListSubheader>, ...cats.map((c) => item(c.id, c.label, c.icon, c.color))]}
        {kinds.length > 1 && [<Divider key="dk" />, <ListSubheader key="hk">{t('Sources')}</ListSubheader>, ...kinds.map((k) => item(k.id, t(k.label), k.icon))]}
        {queues.length > 0 && [
          <Divider key="dq" />,
          <ListSubheader key="hq">{t('Queues')}</ListSubheader>,
          item('queue:main', t('Main queue'), ListOrdered),
          ...queues.map((q) => item(`queue:${q.id}`, q.name, ListOrdered))
        ]}
        {tags.length > 0 && [<Divider key="dt" />, <ListSubheader key="ht">{t('Tags')}</ListSubheader>, ...tags.map((k) => item(k, k.slice(4), Tag))]}
        {!cats.length && !kinds.length && !queues.length && !tags.length && (
          <MenuItem disabled>
            <ListItemIcon>
              <FileIcon size={16} />
            </ListItemIcon>
            <ListItemText>{t('Nothing to filter yet')}</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </Flex>
  );
}
