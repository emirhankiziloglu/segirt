import { useMemo, useState } from 'react';
import { Alert, Avatar, Box, Button, IconButton, InputAdornment, MenuItem, Select, TextField, Tooltip, Typography } from '@mui/material';
import { Archive, Check, Film, Plus, Rss, Search, Shield, X } from 'lucide-react';
import { api, errorText } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { toast } from '../../../lib/store';
import { Flex } from '../../Flex';
import { IconBox } from '../../common';
import { BUILT_IN, IA_TYPES, archiveFeed, looksLikeSite } from './builtin';
import { Panel, SpinIcon } from './ui';

type Found = { url: string; title: string; sub: string; artwork: string | null };

export function Gallery({
  busy,
  subscribed,
  canClose,
  onClose,
  onAdd,
  onOpen
}: {
  busy: boolean;
  subscribed: Set<string>;
  canClose: boolean;
  onClose: () => void;
  onAdd: (url: string, name?: string) => Promise<boolean>;
  onOpen: (url: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Found[] | null>(null);
  const [foundFor, setFoundFor] = useState('');
  const [ytLink, setYtLink] = useState('');
  const [iaTerm, setIaTerm] = useState('');
  const [iaType, setIaType] = useState('');

  const q = query.trim();
  const site = looksLikeSite(q);

  const builtIn = useMemo(() => {
    const s = q.toLowerCase();
    if (!s || site) return BUILT_IN;
    return BUILT_IN.filter((b) => (b.name + ' ' + t(b.name) + ' ' + b.tags + ' ' + t(b.desc)).toLowerCase().includes(s));
  }, [q, site]);

  async function find() {
    if (!q || finding) return;
    setFinding(true);
    try {
      if (site) {
        const r = await api.discoverFeeds(q);
        setFound(r.map((f) => ({ url: f.url, title: f.title || f.url, sub: f.title ? f.url : '', artwork: null })));
      } else {
        const r = await api.podcastSearch(q);
        setFound(r.map((p) => ({ url: p.feedUrl, title: p.name, sub: p.author + (p.episodes ? ` · ${t('{count} episodes', { count: p.episodes })}` : ''), artwork: p.artwork })));
      }
      setFoundFor(q);
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setFinding(false);
    }
  }

  async function addYoutube() {
    if (await onAdd(ytLink.trim())) setYtLink('');
  }

  async function addArchive() {
    const label = [iaTerm.trim(), iaType ? t(IA_TYPES.find((x) => x[0] === iaType)![1]) : ''].filter(Boolean).join(' · ') || t('Everything');
    if (await onAdd(archiveFeed(iaTerm, iaType), `Internet Archive: ${label}`)) setIaTerm('');
  }

  return (
    <Box sx={{ flex: 1, minWidth: 0, overflow: 'auto', p: 5 }}>
      <Flex spacing={4} sx={{ maxWidth: 820 }}>
        <Flex direction="row" alignItems="flex-start" spacing={3}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="h6" component="h2">
              {t('Find feeds')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {t('Search podcasts by name, or paste a website address to find its feeds. Below are built-in feeds from official sources that share their files legally.')}
            </Typography>
          </Box>
          {canClose && (
            <Tooltip title={t('Close')}>
              <IconButton aria-label={t('Close')} onClick={onClose}>
                <X size={16} />
              </IconButton>
            </Tooltip>
          )}
        </Flex>

        <Flex direction="row" spacing={2}>
          <TextField
            fullWidth
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && find()}
            placeholder={t('Podcast name, topic or website address…')}
            aria-label={t('Podcast name, topic or website address…')}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> } }}
          />
          <Button variant="contained" disabled={!q || finding} onClick={find} startIcon={finding ? <SpinIcon spinning /> : <Search size={16} />} sx={{ flexShrink: 0 }}>
            {site ? t('Find feeds') : t('Search podcasts')}
          </Button>
        </Flex>

        {found && (
          <Panel>
            <Flex direction="row" alignItems="center" sx={(th) => ({ px: 4, py: 1.5, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
              <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
                {t('{count} results for “{query}”', { count: found.length, query: foundFor })}
              </Typography>
              <IconButton size="small" aria-label={t('Close')} onClick={() => setFound(null)}>
                <X size={14} />
              </IconButton>
            </Flex>
            <Box sx={{ maxHeight: 340, overflow: 'auto', p: 1 }}>
              {found.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ p: 4 }}>
                  {t('No feeds found.')}
                </Typography>
              )}
              {found.map((f) => (
                <Flex key={f.url} direction="row" alignItems="center" spacing={3} sx={(th) => ({ px: 3, py: 2, borderRadius: '8px', '&:hover': { bgcolor: th.vars.palette.action.hover } })}>
                  {f.artwork ? (
                    <Avatar variant="rounded" src={f.artwork} slotProps={{ img: { referrerPolicy: 'no-referrer' } }} sx={{ width: 38, height: 38, borderRadius: '8px' }} />
                  ) : (
                    <IconBox icon={Rss} size={38} />
                  )}
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" noWrap title={f.title}>
                      {f.title}
                    </Typography>
                    {f.sub && (
                      <Typography variant="caption" color="text.secondary" noWrap component="div" title={f.sub}>
                        {f.sub}
                      </Typography>
                    )}
                  </Box>
                  {subscribed.has(f.url) ? (
                    <Flex direction="row" alignItems="center" spacing={1} sx={(th) => ({ color: th.vars.palette.status.success.fg })}>
                      <Check size={14} />
                      <Typography variant="caption">{t('Added')}</Typography>
                    </Flex>
                  ) : (
                    <Button size="small" variant="outlined" disabled={busy} startIcon={<Plus size={14} />} onClick={() => onAdd(f.url, f.title !== f.url ? f.title : '')}>
                      {t('Add feed')}
                    </Button>
                  )}
                </Flex>
              ))}
            </Box>
          </Panel>
        )}

        <Flex direction="row" alignItems="center" spacing={1.5} sx={{ color: 'text.secondary', pt: 2 }}>
          <Shield size={14} />
          <Typography variant="overline">{t('Built-in feeds')}</Typography>
        </Flex>
        {builtIn.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('No built-in feed matches the search.')}
          </Typography>
        ) : (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 3 }}>
            {builtIn.map((b) => {
              const added = subscribed.has(b.url);
              return (
                <Panel key={b.url} sx={{ p: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <Flex direction="row" alignItems="center" spacing={2.5}>
                    <IconBox icon={b.icon} size={32} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="subtitle2" noWrap>
                        {t(b.name)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap component="div">
                        {new URL(b.url).hostname}
                      </Typography>
                    </Box>
                  </Flex>
                  <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                    {t(b.desc)}
                  </Typography>
                  {added ? (
                    <Button size="small" variant="outlined" startIcon={<Check size={14} />} onClick={() => onOpen(b.url)}>
                      {t('Added')}
                    </Button>
                  ) : (
                    <Button size="small" variant="outlined" disabled={busy} startIcon={<Plus size={14} />} onClick={() => onAdd(b.url, t(b.name))}>
                      {t('Add feed')}
                    </Button>
                  )}
                </Panel>
              );
            })}
          </Box>
        )}

        <Panel sx={{ p: 4 }}>
          <Flex spacing={2.5}>
            <Flex direction="row" alignItems="center" spacing={2}>
              <Film size={16} />
              <Typography variant="subtitle2">{t('YouTube and YouTube Music')}</Typography>
            </Flex>
            <Typography variant="body2" color="text.secondary">
              {t('Paste the link of a channel, an artist or a playlist. New videos and songs appear here, and the download uses the video quality from Settings → Media.')}
            </Typography>
            <Flex direction="row" spacing={2}>
              <TextField fullWidth value={ytLink} onChange={(e) => setYtLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addYoutube()} placeholder="https://www.youtube.com/@…" aria-label="YouTube" />
              <Button variant="outlined" disabled={!ytLink.trim() || busy} startIcon={<Plus size={16} />} onClick={addYoutube} sx={{ flexShrink: 0 }}>
                {t('Add feed')}
              </Button>
            </Flex>
          </Flex>
        </Panel>

        <Panel sx={{ p: 4 }}>
          <Flex spacing={2.5}>
            <Flex direction="row" alignItems="center" spacing={2}>
              <Archive size={16} />
              <Typography variant="subtitle2">Internet Archive</Typography>
            </Flex>
            <Typography variant="body2" color="text.secondary">
              {t('Follow anything on archive.org: type a search, or leave it empty to see everything new. Each item is downloaded completely through its own torrent. Some uploads there are not licensed for sharing, so check the item page first.')}
            </Typography>
            <Flex direction="row" spacing={2}>
              <TextField fullWidth value={iaTerm} onChange={(e) => setIaTerm(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addArchive()} placeholder={t('Search archive.org, for example linux or collection:prelinger')} aria-label="Internet Archive" />
              <Select value={iaType} onChange={(e) => setIaType(e.target.value)} sx={{ minWidth: 150 }}>
                {IA_TYPES.map(([id, label]) => (
                  <MenuItem key={id} value={id}>
                    {t(label)}
                  </MenuItem>
                ))}
              </Select>
              <Button variant="outlined" disabled={busy} startIcon={<Plus size={16} />} onClick={addArchive} sx={{ flexShrink: 0 }}>
                {t('Add feed')}
              </Button>
            </Flex>
          </Flex>
        </Panel>

        <Alert severity="info" icon={false} sx={{ bgcolor: 'transparent', p: 0, color: 'text.secondary' }}>
          {t('Spotify has no feeds, and its music is copy-protected, so it cannot be downloaded. Podcasts on Spotify usually have their own public feed: find them with Search podcasts.')}
        </Alert>
      </Flex>
    </Box>
  );
}
