import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, IconButton, InputAdornment, MenuItem, Select, TextField, Tooltip, Typography } from '@mui/material';
import { AlertTriangle, ArrowDown, ArrowUp, Check, Download as DownloadIcon, File as FileIcon, Filter, Globe, Magnet, Play, Search, SearchX } from 'lucide-react';
import type { SearchOutcome, SearchResult, SearchSiteView, TrackerAccess } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { bytes } from '../../lib/format';
import { openAdd, run, toast, useApp } from '../../lib/store';
import { EmptyState, IconBox } from '../common';
import { Flex } from '../Flex';
import { PageCard, SpinIcon } from './rss/ui';
import { SitesPanel } from './search/SitesPanel';
import { WatchDialog, useWatch } from './search/Watch';

type Sort = 'seeders' | 'size' | 'name' | 'date';

const SORTERS: Record<Sort, (a: SearchResult, b: SearchResult) => number> = {
  seeders: (a, b) => (b.seeders ?? -1) - (a.seeders ?? -1),
  size: (a, b) => (b.size ?? 0) - (a.size ?? 0),
  name: (a, b) => a.title.localeCompare(b.title),
  date: (a, b) => (b.published ?? '').localeCompare(a.published ?? '')
};

function ResultRow({ r, siteName, done, fetching, onWatch, onDownload }: { r: SearchResult; siteName: string; done: boolean; fetching: boolean; onWatch: () => void; onDownload: () => void }) {
  return (
    <Flex direction="row" alignItems="center" spacing={3} sx={(th) => ({ px: 5, py: 2.5, borderBottom: `1px solid ${th.vars.palette.line.main}`, '&:hover': { bgcolor: th.vars.palette.action.hover } })}>
      <IconBox icon={r.download.startsWith('magnet:') ? Magnet : FileIcon} size={32} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" noWrap title={r.title}>
          {r.title}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap component="div">
          {siteName}
          {r.size ? ` · ${bytes(r.size)}` : ''}
          {r.published ? ` · ${r.published}` : ''}
        </Typography>
      </Box>
      {r.seeders != null && (
        <Flex direction="row" alignItems="center" justifyContent="flex-end" spacing={2.5} className="tabular-nums" sx={{ width: 88, flexShrink: 0 }}>
          <Tooltip title={t('Seeders')}>
            <Flex direction="row" alignItems="center" spacing={0.5} sx={(th) => ({ color: th.vars.palette.status.success.fg })}>
              <ArrowUp size={12} />
              <Typography variant="caption">{r.seeders}</Typography>
            </Flex>
          </Tooltip>
          {r.leechers != null && (
            <Tooltip title={t('Leechers')}>
              <Flex direction="row" alignItems="center" spacing={0.5} sx={{ color: 'text.secondary' }}>
                <ArrowDown size={12} />
                <Typography variant="caption">{r.leechers}</Typography>
              </Flex>
            </Tooltip>
          )}
        </Flex>
      )}
      {r.page && (
        <Tooltip title={t('Open page')}>
          <IconButton size="small" aria-label={t('Open page')} onClick={() => run(() => api.openUrl(r.page!))}>
            <Globe size={16} />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip title={t('Watch in system player')}>
        <span>
          <Button size="small" variant="outlined" startIcon={<Play size={14} />} disabled={fetching} onClick={onWatch}>
            {t('Watch')}
          </Button>
        </span>
      </Tooltip>
      <Button
        size="small"
        variant="outlined"
        color={done ? 'success' : 'primary'}
        startIcon={done ? <Check size={14} /> : <DownloadIcon size={14} />}
        disabled={fetching}
        onClick={onDownload}
      >
        {done ? t('Added') : t('Download')}
      </Button>
    </Flex>
  );
}

export function SearchPage() {
  const downloads = useApp((s) => s.downloads);
  const settings = useApp((s) => s.settings);
  useApp((s) => s.langRev);

  const [sites, setSites] = useState<SearchSiteView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [access, setAccess] = useState<Record<string, TrackerAccess>>({});
  const [checking, setChecking] = useState<string | null>(null);
  const [fetching, setFetching] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState('');
  const [sort, setSort] = useState<Sort>('seeders');
  const [filter, setFilter] = useState('');
  const [siteFilter, setSiteFilter] = useState('');

  const watch = useWatch();

  const siteName = useMemo(() => Object.fromEntries(sites.map((s) => [s.id, s.name])), [sites]);
  const enabledCount = sites.filter((s) => s.enabled).length;
  const protectedSite = useMemo(() => new Set(sites.filter((s) => s.protected).map((s) => s.id)), [sites]);
  const addedUrls = useMemo(() => new Set(downloads.map((d) => d.url)), [downloads]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (outcome?.results ?? []).filter((r) => (!siteFilter || r.site === siteFilter) && (!q || r.title.toLowerCase().includes(q)));
    return [...list].sort(SORTERS[sort]);
  }, [outcome, filter, siteFilter, sort]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of outcome?.results ?? []) c[r.site] = (c[r.site] ?? 0) + 1;
    return c;
  }, [outcome]);

  const load = useCallback(async () => {
    try {
      setSites(await api.searchSites());
      setAccess(Object.fromEntries((await api.trackerAccess()).map((a) => [a.site, a])));
      setLoadError(null);
    } catch (e) {
      const msg = errorText(e);
      setLoadError(msg);
      toast('error', msg);
    } finally {
      setLoaded(true);
    }
  }, []);

  // Reload the site list when the settings (site toggles) change from elsewhere, e.g. the Settings page.
  useEffect(() => {
    load();
  }, [load, settings?.searchEnabled, settings?.searchDisabled, settings?.searchSites]);

  async function checkAccess(site: string) {
    setChecking(site);
    try {
      const a = await api.trackerCheck(site);
      setAccess((cur) => ({ ...cur, [site]: a }));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setChecking(null);
    }
  }

  async function sessionTorrent(r: SearchResult): Promise<string | null> {
    setFetching(r.download);
    try {
      return await api.trackerTorrent(r.site, r.download);
    } catch (e) {
      toast('error', errorText(e));
      setAccess(Object.fromEntries((await api.trackerAccess().catch(() => [])).map((a) => [a.site, a])));
      return null;
    } finally {
      setFetching(null);
    }
  }

  async function onWatch(r: SearchResult) {
    if (protectedSite.has(r.site)) {
      const file = await sessionTorrent(r);
      if (file) await watch.start({ torrentFile: file, source: r.download, mode: 'system', title: r.title });
      return;
    }
    await watch.start({ source: r.download, mode: 'system', title: r.title });
  }

  async function onDownload(r: SearchResult) {
    if (protectedSite.has(r.site)) {
      const file = await sessionTorrent(r);
      if (file) openAdd({ url: r.download, kind: 'torrent', pageTitle: r.title, torrentFile: file });
      return;
    }
    openAdd({ url: r.download, kind: 'torrent', pageTitle: r.title });
  }

  async function search() {
    const q = query.trim();
    if (!q || busy) return;
    if (!enabledCount) {
      toast('info', t('Turn on at least one site first'));
      return;
    }
    setBusy(true);
    setSiteFilter('');
    setFilter('');
    setSearchError(null);
    try {
      setOutcome(await api.torrentSearch(q));
      setSearched(q);
    } catch (e) {
      const msg = errorText(e);
      setSearchError(msg);
      toast('error', msg);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (loadError && !sites.length) {
    body = (
      <Box sx={{ p: 6 }}>
        <Alert severity="error" action={<Button onClick={load}>{t('Retry')}</Button>}>
          {loadError}
        </Alert>
      </Box>
    );
  } else if (busy && !outcome) {
    body = (
      <EmptyState icon={Search} title={t('Searching…')} body="" />
    );
  } else if (outcome) {
    body = (
      <>
        {outcome.errors.map((err) => (
          <Flex key={err.site} direction="row" alignItems="center" spacing={2} sx={(th) => ({ mx: 5, mt: 3, px: 3, py: 2, borderRadius: '8px', bgcolor: th.vars.palette.status.danger.bg, color: th.vars.palette.status.danger.fg })}>
            <AlertTriangle size={15} style={{ flexShrink: 0 }} />
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {siteName[err.site] ?? err.site}
            </Typography>
            <Typography variant="body2" noWrap title={err.error} sx={{ minWidth: 0 }}>
              {err.error}
            </Typography>
          </Flex>
        ))}
        {rows.length ? (
          rows.map((r) => (
            <ResultRow
              key={r.site + r.download}
              r={r}
              siteName={siteName[r.site] ?? r.site}
              done={addedUrls.has(r.download)}
              fetching={fetching === r.download}
              onWatch={() => onWatch(r)}
              onDownload={() => onDownload(r)}
            />
          ))
        ) : (
          <EmptyState icon={SearchX} title={t('Nothing found for “{query}”.', { query: searched })} body="" />
        )}
      </>
    );
  } else {
    body = (
      <EmptyState
        icon={searchError ? AlertTriangle : Magnet}
        title={searchError ? t('Search failed') : t('Search torrents on several sites at once')}
        body={
          searchError ??
          t('Results from every site you turn on appear together. You can add your own sites, such as a Jackett or Prowlarr feed.') + ' ' + t('Only download files you have the right to download.')
        }
      />
    );
  }

  return (
    <>
      <Flex direction="row" alignItems="center" sx={{ px: 6, pt: 5, pb: 4 }}>
        <Typography variant="h4" component="h1">
          {t('Torrent search')}
        </Typography>
      </Flex>
      <PageCard>
        <SitesPanel sites={sites} loaded={loaded} counts={counts} access={access} checking={checking} onCheck={checkAccess} onReload={load} />
        <Flex sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          <Flex
            spacing={3}
            component="form"
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              search();
            }}
            sx={(th) => ({ px: 5, py: 3.5, borderBottom: `1px solid ${th.vars.palette.line.main}` })}
          >
            <Flex direction="row" spacing={2}>
              <TextField
                autoFocus
                fullWidth
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search torrents…')}
                aria-label={t('Search torrents…')}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> } }}
              />
              <Button type="submit" variant="contained" disabled={busy || !query.trim()} startIcon={busy ? <SpinIcon spinning /> : undefined} sx={{ flexShrink: 0 }}>
                {busy ? t('Searching…') : t('Search')}
              </Button>
            </Flex>
            {outcome && (
              <Flex direction="row" alignItems="center" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 2 }}>
                <Chip clickable label={`${t('All')} · ${outcome.results.length}`} color={siteFilter === '' ? 'primary' : 'default'} variant={siteFilter === '' ? 'filled' : 'outlined'} onClick={() => setSiteFilter('')} />
                {Object.entries(counts).map(([id, n]) => (
                  <Chip key={id} clickable label={`${siteName[id] ?? id} · ${n}`} color={siteFilter === id ? 'primary' : 'default'} variant={siteFilter === id ? 'filled' : 'outlined'} onClick={() => setSiteFilter(siteFilter === id ? '' : id)} />
                ))}
                <Box sx={{ flex: 1 }} />
                <TextField
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={t('Filter results…')}
                  aria-label={t('Filter results…')}
                  sx={{ width: 200 }}
                  slotProps={{ input: { startAdornment: <InputAdornment position="start"><Filter size={14} /></InputAdornment> } }}
                />
                <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} inputProps={{ 'aria-label': t('Sort by') }}>
                  <MenuItem value="seeders">{t('Most seeders')}</MenuItem>
                  <MenuItem value="size">{t('Largest')}</MenuItem>
                  <MenuItem value="date">{t('Newest')}</MenuItem>
                  <MenuItem value="name">{t('Name')}</MenuItem>
                </Select>
              </Flex>
            )}
          </Flex>
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>{body}</Box>
        </Flex>
      </PageCard>
      <WatchDialog view={watch.view} onClose={() => watch.stop()} onChoose={watch.choose} />
    </>
  );
}
