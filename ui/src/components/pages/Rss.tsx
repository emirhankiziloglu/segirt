import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, IconButton, InputAdornment, List, ListItemButton, Skeleton, TextField, Tooltip, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { Check, Download as DownloadIcon, File as FileIcon, Film, Globe, ListChecks, Magnet, Plus, Rss, Search, SearchX, Settings, Trash2 } from 'lucide-react';
import type { FeedView, RssItem } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { bytes, dateTime } from '../../lib/format';
import { getState, openAdd, openSettings, patchSettings, run, toast, useApp } from '../../lib/store';
import { EmptyState } from '../common';
import { Flex } from '../Flex';
import { Gallery } from './rss/Gallery';
import { isYoutube } from './rss/builtin';
import { PageCard, SpinIcon } from './rss/ui';

function Dot({ tone }: { tone: 'success' | 'danger' | 'neutral' }) {
  return <Box component="span" sx={(th) => ({ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, bgcolor: tone === 'neutral' ? th.vars.palette.text.disabled : th.vars.palette.status[tone].fg })} />;
}

function ItemRow({ feed, item, onDownload, onChoose }: { feed: FeedView; item: RssItem; onDownload: (id: string) => void; onChoose: (item: RssItem) => void }) {
  const done = feed.downloaded.includes(item.id);
  const Icon = item.download.startsWith('magnet:') ? Magnet : isYoutube(item.download) ? Film : FileIcon;
  return (
    <Flex direction="row" alignItems="center" spacing={3} sx={(th) => ({ px: 5, py: 2.5, borderBottom: `1px solid ${th.vars.palette.line.main}`, '&:hover': { bgcolor: th.vars.palette.action.hover } })}>
      <Box sx={(th) => ({ color: th.vars.palette.text.secondary, display: 'flex' })}>
        <Icon size={16} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" noWrap title={item.title}>
          {item.title}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap component="div">
          {item.published ?? ''}
          {item.size ? ` · ${bytes(item.size)}` : ''}
        </Typography>
      </Box>
      {item.page && (
        <Tooltip title={t('Open page')}>
          <IconButton size="small" aria-label={t('Open page')} onClick={() => run(() => api.openUrl(item.page!))}>
            <Globe size={16} />
          </IconButton>
        </Tooltip>
      )}
      {done ? (
        <Flex direction="row" alignItems="center" spacing={1} sx={(th) => ({ color: th.vars.palette.status.success.fg })}>
          <Check size={14} />
          <Typography variant="caption">{t('Added')}</Typography>
        </Flex>
      ) : (
        <>
          {!isYoutube(item.download) && (
            <Button size="small" variant="outlined" startIcon={<ListChecks size={14} />} onClick={() => onChoose(item)}>
              {t('Choose files')}
            </Button>
          )}
          <Button size="small" variant="outlined" startIcon={<DownloadIcon size={14} />} onClick={() => onDownload(item.id)}>
            {t('Download')}
          </Button>
        </>
      )}
    </Flex>
  );
}

export function RssPage() {
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  useApp((s) => s.langRev);

  const [feeds, setFeeds] = useState<FeedView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [gallery, setGallery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [newFeed, setNewFeed] = useState('');
  // Items opened in the add dialog through "Choose files": marked as read once their download shows up.
  const chosen = useRef(new Map<string, { feed: string; item: string }>());

  const subscribed = useMemo(() => new Set((settings?.rssFeeds ?? []).map((f) => f.url)), [settings?.rssFeeds]);
  const showGallery = gallery || (loaded && !feeds.length);
  const feed = feeds.find((f) => f.url === selected) ?? feeds[0] ?? null;
  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (feed?.state.items ?? []).filter((i) => !q || i.title.toLowerCase().includes(q));
  }, [feed, search]);

  const load = useCallback(async () => {
    try {
      setFeeds(await api.rssFeeds());
      setLoadError(null);
    } catch (e) {
      const msg = errorText(e);
      setLoadError(msg);
      toast('error', msg);
    } finally {
      setLoaded(true);
    }
  }, []);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const added = await api.rssRefresh();
      if (added === 0) toast('info', t('Feeds are up to date'));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBusy(false);
      await load();
    }
  }, [load]);

  useEffect(() => {
    load();
    let off: (() => void) | undefined;
    let dead = false;
    listen('rss://changed', () => void load()).then((fn) => (dead ? fn() : (off = fn)));
    return () => {
      dead = true;
      off?.();
    };
  }, [load]);

  useEffect(() => {
    if (!chosen.current.size) return;
    for (const d of downloads) {
      const hit = chosen.current.get(d.url);
      if (hit) {
        chosen.current.delete(d.url);
        api.rssMark(hit.feed, hit.item).then(load).catch(() => {});
      }
    }
  }, [downloads, load]);

  async function addUrl(input: string, name = ''): Promise<boolean> {
    const s = getState().settings;
    if (!s || !/^https?:\/\//i.test(input)) return false;
    let url = input;
    try {
      url = (await api.rssResolve(input)).url;
    } catch (e) {
      toast('error', errorText(e));
      return false;
    }
    if (s.rssFeeds.some((f) => f.url === url)) {
      setSelected(url);
      setGallery(false);
      return false;
    }
    if (!(await patchSettings({ rssFeeds: [...s.rssFeeds, { url, name, enabled: true }] }))) return false;
    setSelected(url);
    setGallery(false);
    await refresh();
    return true;
  }

  async function addFeed() {
    if (await addUrl(newFeed.trim())) setNewFeed('');
  }

  async function removeFeed(url: string) {
    const s = getState().settings;
    if (!s) return;
    await patchSettings({ rssFeeds: s.rssFeeds.filter((f) => f.url !== url) });
    if (selected === url) setSelected(null);
    await load();
  }

  async function download(itemId: string) {
    if (!feed) return;
    if (await run(() => api.rssDownload(feed.url, itemId), t('Added to downloads'))) await load();
  }

  function chooseFiles(item: RssItem) {
    if (!feed) return;
    chosen.current.set(item.download, { feed: feed.url, item: item.id });
    openAdd({ url: item.download, pageTitle: item.title });
  }

  const sidebar = (
    <Flex sx={(th) => ({ width: 280, flexShrink: 0, minHeight: 0, borderRight: `1px solid ${th.vars.palette.line.main}` })}>
      <Flex direction="row" alignItems="center" sx={{ px: 4, pt: 3.5, pb: 1.5 }}>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          {t('RSS Feeds')}
        </Typography>
        <Tooltip title={t('Check feeds now')}>
          <span>
            <IconButton size="small" aria-label={t('Check feeds now')} disabled={busy} onClick={refresh}>
              <SpinIcon spinning={busy} size={15} />
            </IconButton>
          </span>
        </Tooltip>
      </Flex>
      <Box sx={{ px: 2, pb: 1 }}>
        <ListItemButton selected={showGallery} onClick={() => setGallery(true)} sx={{ borderRadius: '8px', gap: 2.5, minHeight: 36 }}>
          <Search size={15} />
          <Typography variant="body2">{t('Find feeds')}</Typography>
        </ListItemButton>
      </Box>
      <List disablePadding sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 2 }}>
        {!loaded && [0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={40} sx={{ mb: 1 }} />)}
        {loaded && !feeds.length && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 2 }}>
            {t('Add a feed below to follow new releases.')}
          </Typography>
        )}
        {feeds.map((f) => (
          <ListItemButton
            key={f.url}
            selected={!showGallery && feed?.url === f.url}
            onClick={() => {
              setSelected(f.url);
              setGallery(false);
            }}
            sx={{ borderRadius: '8px', gap: 2.5, minHeight: 44, mb: 0.5, '& .remove': { opacity: 0 }, '&:hover .remove, &:focus-within .remove': { opacity: 1 } }}
          >
            <Dot tone={f.state.error ? 'danger' : f.enabled ? 'success' : 'neutral'} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="body2" noWrap>
                {f.name}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap component="div">
                {f.state.items.length} · {f.state.updated ? dateTime(f.state.updated) : t('not checked yet')}
              </Typography>
            </Box>
            <Tooltip title={t('Remove')}>
              <IconButton
                className="remove"
                size="small"
                aria-label={t('Remove')}
                onClick={(e) => {
                  e.stopPropagation();
                  removeFeed(f.url);
                }}
              >
                <Trash2 size={14} />
              </IconButton>
            </Tooltip>
          </ListItemButton>
        ))}
      </List>
      <Flex spacing={2} sx={(th) => ({ p: 3, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
        <TextField value={newFeed} onChange={(e) => setNewFeed(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addFeed()} placeholder="https://…/rss" aria-label={t('Add feed')} />
        <Flex direction="row" spacing={2}>
          <Button fullWidth variant="outlined" startIcon={<Plus size={15} />} disabled={!newFeed.trim() || busy} onClick={addFeed}>
            {t('Add feed')}
          </Button>
          <Tooltip title={t('Download rules')}>
            <IconButton aria-label={t('Download rules')} onClick={() => openSettings('rss')}>
              <Settings size={16} />
            </IconButton>
          </Tooltip>
        </Flex>
      </Flex>
    </Flex>
  );

  let content;
  if (loadError && !feeds.length) {
    content = (
      <Box sx={{ flex: 1, p: 6 }}>
        <Alert severity="error" action={<Button onClick={load}>{t('Retry')}</Button>}>
          {loadError}
        </Alert>
      </Box>
    );
  } else if (showGallery) {
    content = (
      <Gallery
        busy={busy}
        subscribed={subscribed}
        canClose={feeds.length > 0}
        onClose={() => setGallery(false)}
        onAdd={addUrl}
        onOpen={(url) => {
          setSelected(url);
          setGallery(false);
        }}
      />
    );
  } else {
    content = (
      <Flex sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <Flex direction="row" alignItems="center" spacing={3} sx={(th) => ({ px: 5, py: 3, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="subtitle1" noWrap>
              {feed?.state.title || feed?.name || t('RSS Feeds')}
            </Typography>
            {feed?.state.error && (
              <Typography variant="caption" noWrap component="div" title={feed.state.error} sx={(th) => ({ color: th.vars.palette.status.danger.fg })}>
                {feed.state.error}
              </Typography>
            )}
          </Box>
          <TextField
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search…')}
            aria-label={t('Search…')}
            sx={{ width: 240 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={15} /></InputAdornment> } }}
          />
        </Flex>
        <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {!loaded ? (
            <Flex spacing={2} sx={{ p: 5 }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} variant="rounded" height={44} />
              ))}
            </Flex>
          ) : !feed ? (
            <EmptyState icon={Rss} title={t('No feeds yet.')} body={t('Add a feed below to follow new releases.')} />
          ) : items.length ? (
            items.map((item) => <ItemRow key={item.id} feed={feed} item={item} onDownload={download} onChoose={chooseFiles} />)
          ) : search ? (
            <EmptyState icon={SearchX} title={t('Nothing matches “{q}”', { q: search })} body="" action={<Button onClick={() => setSearch('')}>{t('Clear search')}</Button>} />
          ) : (
            <EmptyState icon={Rss} title={t('No items in this feed yet.')} body={feed.state.error ?? ''} />
          )}
        </Box>
      </Flex>
    );
  }

  return (
    <>
      <Flex direction="row" alignItems="center" sx={{ px: 6, pt: 5, pb: 4 }}>
        <Typography variant="h4" component="h1">
          {t('RSS Feeds')}
        </Typography>
      </Flex>
      <PageCard>
        {sidebar}
        {content}
      </PageCard>
    </>
  );
}
