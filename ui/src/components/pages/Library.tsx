// The library: every finished download as a file you own, not a transfer that happened. It keeps where
// each file came from (site and page), finds files the user moved to another folder, and groups them
// by when they arrived. Backed by the download history (extras.rs) and library.rs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, TextField, Tooltip, Typography } from '@mui/material';
import { BarChart3, Download as DownloadIcon, FileQuestion, FolderOpen, Globe, Library, Search, SearchX, Trash2, X } from 'lucide-react';
import { api, errorText } from '../../lib/api';
import { t, tc, locale } from '../../lib/i18n';
import { bytes, count, extension } from '../../lib/format';
import { CATEGORIES, PROGRAM_FILE, categoryInfo, type CategoryInfo } from '../../lib/model';
import { goTo, openAdd, patchSettings, run, toast, useApp } from '../../lib/store';
import type { Category, CleanupItem, HistoryItem, LibraryFileState, RuleHint } from '../../types';
import { shadow } from '../../theme';
import { EmptyState, IconBox, StatusBadge } from '../common';
import { Flex } from '../Flex';
import { CleanupCard, RuleHintCard } from './LibraryHelpers';

const MAX_SHOWN = 600;
/** How many of the shown files are checked on disk at a time. */
const CHECK_BATCH = 200;
const DAY = 86_400_000;

type Filter = 'all' | 'missing' | Category;

/** The item's category: the one the user picked when it is a built-in one, else the recorded one, else by extension (older entries). */
function categoryOfItem(i: HistoryItem): CategoryInfo {
  const picked = i.custom && !i.custom.startsWith('custom:') ? i.custom : '';
  const key = (picked || i.category || '') as Category;
  if (CATEGORIES.some((c) => c.key === key)) return categoryInfo(key);
  if (i.kind === 'media') return categoryInfo('video');
  const ext = extension(i.name).toLowerCase();
  return CATEGORIES.find((c) => c.defaults.includes(ext)) ?? categoryInfo('other');
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Heading of the time group an item falls in: today, yesterday, this week, this month, then by month. */
function groupOf(at: number, now: number): string {
  const today = startOfDay(now);
  if (at >= today) return t('Today');
  if (at >= today - DAY) return t('Yesterday');
  const weekStart = today - ((new Date(now).getDay() + 6) % 7) * DAY;
  if (at >= weekStart) return t('Earlier this week');
  const n = new Date(now);
  if (at >= new Date(n.getFullYear(), n.getMonth(), 1).getTime()) return t('Earlier this month');
  return new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(new Date(at));
}

/** Time of day for recent items, the date for older ones. */
function when(at: number, now: number): string {
  if (at >= startOfDay(now) - DAY) return new Intl.DateTimeFormat(locale(), { timeStyle: 'short' }).format(new Date(at));
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale(), sameYear ? { day: 'numeric', month: 'short' } : { dateStyle: 'medium' }).format(new Date(at));
}

/** The last two folders of a path, enough to recognise where a file sits ("Downloads\Videos"). */
function shortFolder(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  parts.pop();
  return parts.slice(-2).join('\\');
}

function Thumb({ item, cat }: { item: HistoryItem; cat: CategoryInfo }) {
  const [broken, setBroken] = useState(false);
  if (item.thumbnail && !broken)
    return (
      <Box aria-hidden sx={(th) => ({ width: 40, height: 40, flexShrink: 0, borderRadius: '10px', overflow: 'hidden', bgcolor: th.vars.palette.background.muted })}>
        <Box component="img" src={item.thumbnail} alt="" loading="lazy" onError={() => setBroken(true)} sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </Box>
    );
  return <IconBox icon={cat.icon} size={40} color={cat.color} />;
}

export function LibraryPage() {
  const historyEnabled = useApp((s) => s.settings?.historyEnabled !== false);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [files, setFiles] = useState<Record<string, LibraryFileState>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [site, setSite] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState<HistoryItem | null>(null);
  const [cleanup, setCleanup] = useState<CleanupItem[]>([]);
  const [cleanupHidden, setCleanupHidden] = useState(false);
  const [hints, setHints] = useState<RuleHint[]>([]);
  const asked = useRef(new Set<string>());
  const now = Date.now();

  const load = useCallback(async () => {
    setItems(await api.downloadHistory().catch(() => [] as HistoryItem[]));
    setLoading(false);
  }, []);
  const loadHints = useCallback(() => api.libraryRuleHints().then(setHints).catch(() => {}), []);
  const loadCleanup = useCallback(() => api.libraryCleanup().then(setCleanup).catch(() => {}), []);
  useEffect(() => {
    void load();
    void loadHints();
    void loadCleanup();
  }, [load, loadHints, loadCleanup]);

  const cats = useMemo(() => new Map(items.map((i) => [i.id, categoryOfItem(i)])), [items]);

  const matching = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return items.filter((i) => {
      if (site && i.host !== site) return false;
      if (filter === 'missing' ? files[i.id]?.state !== 'missing' : filter !== 'all' && cats.get(i.id)?.key !== filter) return false;
      if (!q) return true;
      return [i.name, i.host, i.page ?? '', i.url, i.path || i.dir].some((v) => v.toLocaleLowerCase().includes(q));
    });
  }, [items, search, filter, site, files, cats]);
  const shown = useMemo(() => matching.slice(0, MAX_SHOWN), [matching]);

  // Check the shown files on disk (a batch at a time); files found in another folder are reported once.
  useEffect(() => {
    const ids = shown.map((i) => i.id).filter((id) => !asked.current.has(id)).slice(0, CHECK_BATCH);
    if (!ids.length) return;
    ids.forEach((id) => asked.current.add(id));
    let live = true;
    api
      .libraryCheck(ids)
      .then((states) => {
        if (!live) return;
        setFiles((prev) => ({ ...prev, ...Object.fromEntries(states.map((s) => [s.id, s])) }));
        const moved = states.filter((s) => s.state === 'moved');
        if (moved.length) {
          setItems((list) => list.map((i) => {
            const m = moved.find((s) => s.id === i.id);
            if (!m) return i;
            return { ...i, path: m.path, name: m.path.split(/[\\/]/).pop() || i.name };
          }));
          toast('info', t('{count} files were found in their new folder.', { count: moved.length }));
          void loadHints();
        }
      })
      .catch(() => ids.forEach((id) => asked.current.delete(id)));
    return () => {
      live = false;
    };
  }, [shown, loadHints]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length, missing: 0 };
    for (const i of items) {
      const k = cats.get(i.id)!.key;
      c[k] = (c[k] ?? 0) + 1;
      if (files[i.id]?.state === 'missing') c.missing += 1;
    }
    return c;
  }, [items, cats, files]);
  const totalSize = useMemo(() => items.reduce((sum, i) => sum + (i.size ?? 0), 0), [items]);

  const groups = useMemo(() => {
    const out: { label: string; items: HistoryItem[] }[] = [];
    for (const i of shown) {
      const label = groupOf(i.at, now);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(i);
      else out.push({ label, items: [i] });
    }
    return out;
    // `now` only matters across midnight; regrouping on every render is not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  const again = (i: HistoryItem) => openAdd({ url: i.url, dir: i.dir || null, allowDuplicate: true });

  const open = async (i: HistoryItem, confirmed = false) => {
    try {
      await api.libraryOpen(i.id, confirmed);
    } catch (e) {
      const msg = errorText(e);
      if (/confirm_start|blocked_threat/.test(msg)) setConfirmOpen(i);
      else toast('error', msg);
    }
  };

  const remove = async (i: HistoryItem) => {
    await run(() => api.downloadHistoryRemove(i.id));
    setItems((list) => list.filter((x) => x.id !== i.id));
  };

  const clearAll = async () => {
    setConfirmClear(false);
    const ok = await run(async () => {
      await api.downloadHistoryClear();
      return true;
    });
    if (ok) setItems([]);
  };

  const chip = (key: Filter, label: string, n: number, cat?: CategoryInfo) => {
    const on = filter === key;
    return (
      <Chip
        key={key}
        label={`${label} ${count(n)}`}
        icon={cat ? <cat.icon size={14} color={cat.color} /> : undefined}
        variant={on ? 'filled' : 'outlined'}
        color={on ? 'primary' : 'default'}
        onClick={() => setFilter(on && key !== 'all' ? 'all' : key)}
        aria-pressed={on}
        sx={{ fontWeight: 600, '& .MuiChip-icon': { ml: 1.25 }, ...(on && cat ? { '& .MuiChip-icon': { ml: 1.25, color: 'inherit' } } : {}) }}
      />
    );
  };

  const searching = !!search.trim() || filter !== 'all' || !!site;

  return (
    <>
      <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 6, pt: 5, pb: 3, flexWrap: 'wrap', rowGap: 3 }}>
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography variant="h4" component="h1">
            {t('Library')}
          </Typography>
          <Typography variant="body2" color="text.secondary" className="tabular-nums" sx={{ mt: 0.5 }}>
            {t('{count} files', { count: count(items.length) })}
            {totalSize > 0 ? ` · ${bytes(totalSize)}` : ''}
          </Typography>
        </Box>
        <Button startIcon={<BarChart3 size={16} />} onClick={() => goTo('stats')} sx={{ color: 'text.secondary' }}>
          {t('Statistics')}
        </Button>
        <TextField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
          placeholder={t('Search by name, site, page or folder…')}
          aria-label={t('Search by name, site, page or folder…')}
          sx={{ width: 340, maxWidth: '100%' }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search size={16} />
                </InputAdornment>
              )
            }
          }}
        />
      </Flex>

      {items.length > 0 && (
        <Flex direction="row" alignItems="center" spacing={1.5} sx={{ px: 6, pb: 3, flexWrap: 'wrap', rowGap: 1.5 }} role="toolbar" aria-label={t('Filter the library')}>
          {chip('all', t('All'), counts.all)}
          {CATEGORIES.filter((c) => counts[c.key]).map((c) => chip(c.key, t(c.label), counts[c.key], c))}
          {counts.missing > 0 && chip('missing', t('Not found'), counts.missing)}
          {site && <Chip label={site} onDelete={() => setSite(null)} icon={<Globe size={14} />} sx={{ fontWeight: 600, '& .MuiChip-icon': { ml: 1.25 } }} />}
        </Flex>
      )}

      <Box sx={{ flex: 1, minHeight: 0, mx: 6, mb: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
        {!historyEnabled && (
          <Alert
            severity="info"
            action={
              <Button size="small" color="inherit" onClick={() => patchSettings({ historyEnabled: true })}>
                {t('Turn on')}
              </Button>
            }
          >
            {t('The library is turned off. New downloads are not remembered.')}
          </Alert>
        )}

        {hints[0] && <RuleHintCard key={hints[0].key} hint={hints[0]} onDone={() => setHints((h) => h.slice(1))} />}
        {cleanup.length > 0 && !cleanupHidden && (
          <CleanupCard
            items={cleanup}
            onClose={() => setCleanupHidden(true)}
            onTrashed={(ids) => {
              setFiles((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, { id, state: 'trashed' as const, path: prev[id]?.path ?? '' }])) }));
              void loadCleanup();
            }}
          />
        )}

        <Box
          sx={(th) => ({
            flex: 1,
            minHeight: 0,
            borderRadius: '16px',
            bgcolor: th.vars.palette.background.paper,
            boxShadow: shadow.card,
            overflow: 'auto',
            ...th.applyStyles('dark', { boxShadow: 'none', outline: `1px solid ${th.vars.palette.line.main}` })
          })}
        >
          {shown.length ? (
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {groups.map((g) => (
                <Box component="li" key={g.label}>
                  <Typography
                    variant="overline"
                    component="h2"
                    color="text.secondary"
                    sx={(th) => ({ display: 'block', position: 'sticky', top: 0, zIndex: 1, px: 5, pt: 3, pb: 1, lineHeight: 1.6, fontWeight: 700, letterSpacing: '.06em', bgcolor: th.vars.palette.background.paper })}
                  >
                    {g.label}
                  </Typography>
                  <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {g.items.map((i) => (
                      <LibraryRow
                        key={i.id}
                        item={i}
                        cat={cats.get(i.id)!}
                        file={files[i.id]}
                        now={now}
                        onOpen={() => open(i)}
                        onReveal={() => run(() => api.libraryReveal(i.id))}
                        onPage={() => i.page && run(() => api.openUrl(i.page!))}
                        onAgain={() => again(i)}
                        onRemove={() => remove(i)}
                        onSite={() => i.host && setSite(i.host)}
                      />
                    ))}
                  </Box>
                </Box>
              ))}
              {matching.length > shown.length && (
                <Typography variant="caption" color="text.secondary" component="li" sx={{ display: 'block', p: 4, textAlign: 'center' }}>
                  {t('Showing the latest {count} files. Search to find older ones.', { count: MAX_SHOWN })}
                </Typography>
              )}
            </Box>
          ) : loading ? null : searching ? (
            <EmptyState
              icon={SearchX}
              title={t('Nothing matches.')}
              body={t('Search looks at names, sites, pages and folders.')}
              action={
                <Button
                  onClick={() => {
                    setSearch('');
                    setFilter('all');
                    setSite(null);
                  }}
                >
                  {t('Show everything')}
                </Button>
              }
            />
          ) : (
            <EmptyState icon={Library} title={t('Library')} body={t('Finished downloads collect here with the site and page they came from. Files you move to another folder are found again.')} />
          )}
        </Box>

        {items.length > 0 && (
          <Flex direction="row" justifyContent="flex-end">
            <Button size="small" color="inherit" startIcon={<Trash2 size={14} />} onClick={() => setConfirmClear(true)} sx={{ color: 'text.secondary' }}>
              {t('Clear the library')}
            </Button>
          </Flex>
        )}
      </Box>

      <Dialog open={confirmClear} onClose={() => setConfirmClear(false)} maxWidth="xs" fullWidth aria-labelledby="clear-library-title">
        <DialogTitle id="clear-library-title">{t('Clear the library?')}</DialogTitle>
        <DialogContent>
          <Typography variant="body1">{t('The library forgets every entry. The files themselves stay where they are.')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => setConfirmClear(false)}>
            {t('Cancel')}
          </Button>
          <Button variant="contained" color="error" onClick={clearAll}>
            {t('Clear')}
          </Button>
        </DialogActions>
      </Dialog>

      {confirmOpen && (
        <Dialog open onClose={() => setConfirmOpen(null)} maxWidth="xs" fullWidth aria-labelledby="library-open-title">
          <DialogTitle id="library-open-title">{PROGRAM_FILE.test(confirmOpen.name) ? t('Start this program?') : t('Open this file?')}</DialogTitle>
          <DialogContent>
            <Typography variant="body1" sx={{ mb: 1, overflowWrap: 'anywhere', fontWeight: 600 }}>
              {confirmOpen.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {PROGRAM_FILE.test(confirmOpen.name)
                ? t('{name} was downloaded from the internet. Start it only if you trust where it came from.', { name: confirmOpen.host || confirmOpen.name })
                : t('{name} was downloaded from the internet. Open it only if you trust where it came from.', { name: confirmOpen.host || confirmOpen.name })}
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button autoFocus onClick={() => setConfirmOpen(null)}>
              {t('Cancel')}
            </Button>
            <Button
              variant="contained"
              onClick={() => {
                const i = confirmOpen;
                setConfirmOpen(null);
                void open(i, true);
              }}
            >
              {PROGRAM_FILE.test(confirmOpen.name) ? tc('button', 'Start') : t('Open')}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}

function LibraryRow({
  item: i,
  cat,
  file,
  now,
  onOpen,
  onReveal,
  onPage,
  onAgain,
  onRemove,
  onSite
}: {
  item: HistoryItem;
  cat: CategoryInfo;
  file?: LibraryFileState;
  now: number;
  onOpen: () => void;
  onReveal: () => void;
  onPage: () => void;
  onAgain: () => void;
  onRemove: () => void;
  onSite: () => void;
}) {
  const trashed = file?.state === 'trashed';
  const missing = file?.state === 'missing' || trashed;
  const folder = shortFolder(file?.path || i.path || `${i.dir}\\${i.name}`);
  return (
    <Flex
      component="li"
      direction="row"
      alignItems="center"
      spacing={3}
      onDoubleClick={() => !missing && onOpen()}
      sx={(th) => ({
        px: 5,
        py: 2.5,
        borderTop: `1px solid ${th.vars.palette.line.main}`,
        '&:hover': { bgcolor: th.vars.palette.background.muted },
        '& .lib-actions > *': { opacity: 0, transition: 'opacity 120ms' },
        '&:hover .lib-actions > *, &:focus-within .lib-actions > *': { opacity: 1 }
      })}
    >
      <Box sx={{ opacity: missing ? 0.45 : 1, display: 'flex' }}>
        <Thumb item={i} cat={cat} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Flex direction="row" alignItems="center" spacing={2} sx={{ minWidth: 0 }}>
          <Typography variant="body1" noWrap title={i.name} sx={{ fontWeight: 600, minWidth: 0, color: missing ? 'text.secondary' : undefined }}>
            {i.name}
          </Typography>
          {missing && <StatusBadge tone="neutral" label={trashed ? t('In the Recycle Bin') : t('Not found')} />}
        </Flex>
        <Typography variant="body2" color="text.secondary" noWrap component="div" sx={{ mt: 0.25 }}>
          {i.host && (
            <Box
              component="button"
              type="button"
              onClick={onSite}
              title={t('Show only files from {site}', { site: i.host })}
              sx={(th) => ({ all: 'unset', cursor: 'pointer', color: th.vars.palette.text.primary, fontWeight: 500, borderRadius: '4px', '&:hover': { textDecoration: 'underline' }, '&:focus-visible': { outline: `2px solid ${th.vars.palette.brand.main}`, outlineOffset: 2 } })}
            >
              {i.host}
            </Box>
          )}
          {[i.size ? bytes(i.size) : '', folder, when(i.at, now)]
            .filter(Boolean)
            .map((x, n) => (i.host || n > 0 ? ' · ' : '') + x)
            .join('')}
        </Typography>
      </Box>
      <Flex direction="row" alignItems="center" spacing={0.5} className="lib-actions" sx={{ flexShrink: 0 }}>
        {i.page && (
          <Tooltip title={t('Open the page it came from')}>
            <IconButton size="small" aria-label={t('Open the page it came from')} onClick={onPage}>
              <Globe size={17} />
            </IconButton>
          </Tooltip>
        )}
        {!missing && (
          <Tooltip title={t('Show in folder')}>
            <IconButton size="small" aria-label={t('Show in folder')} onClick={onReveal}>
              <FolderOpen size={17} />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t('Download it again')}>
          <IconButton size="small" aria-label={t('Download it again')} onClick={onAgain}>
            <DownloadIcon size={17} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Remove from the library')}>
          <IconButton size="small" aria-label={t('Remove from the library')} onClick={onRemove}>
            <X size={17} />
          </IconButton>
        </Tooltip>
      </Flex>
      <Box sx={{ width: 96, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
        {missing ? (
          <Button variant="outlined" size="small" startIcon={<FileQuestion size={14} />} onClick={onAgain}>
            {t('Get again')}
          </Button>
        ) : (
          <Button variant="outlined" size="small" onClick={onOpen} disabled={!file}>
            {PROGRAM_FILE.test(i.name) ? tc('button', 'Start') : t('Open')}
          </Button>
        )}
      </Box>
    </Flex>
  );
}
