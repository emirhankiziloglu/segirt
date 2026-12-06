import { useState } from 'react';
import { Box, Button, IconButton, List, Skeleton, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { Plus, Trash2 } from 'lucide-react';
import type { SearchSiteView, TrackerAccess } from '../../../types';
import { api } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { locale } from '../../../lib/i18n';
import { getState, patchSettings, run, toast } from '../../../lib/store';
import { Flex } from '../../Flex';
import { hueOf } from '../rss/ui';

const ACCESS_TEXT: Record<string, string> = {
  ready: 'Ready',
  signin: 'Sign-in required',
  challenge: 'Browser check required',
  unavailable: 'Browser not connected',
  limited: 'Rate limited',
  network: 'Network error',
  unknown: 'Not checked yet'
};
const ACCESS_TONE: Record<string, 'success' | 'pending' | 'danger' | 'neutral'> = {
  ready: 'success',
  signin: 'pending',
  challenge: 'pending',
  limited: 'pending',
  unavailable: 'danger',
  network: 'danger',
  unknown: 'neutral'
};

export const accessText = (state: string) => t(ACCESS_TEXT[state] ?? ACCESS_TEXT.unknown);

function Avatar({ name }: { name: string }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: 26,
        height: 26,
        borderRadius: '8px',
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        fontSize: 12,
        fontWeight: 700,
        textTransform: 'uppercase',
        color: `hsl(${hueOf(name)} 45% 32%)`,
        bgcolor: `hsl(${hueOf(name)} 60% 90%)`
      }}
    >
      {name.trim().charAt(0)}
    </Box>
  );
}

export function SitesPanel({
  sites,
  loaded,
  counts,
  access,
  checking,
  onCheck,
  onReload
}: {
  sites: SearchSiteView[];
  loaded: boolean;
  counts: Record<string, number>;
  access: Record<string, TrackerAccess>;
  checking: string | null;
  onCheck: (site: string) => void;
  onReload: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const validNew = /^https?:\/\//i.test(newUrl.trim()) && newUrl.includes('{query}');

  async function toggle(site: SearchSiteView) {
    const s = getState().settings;
    if (!s) return;
    const patch = site.protected
      ? { searchEnabled: site.enabled ? (s.searchEnabled ?? []).filter((d) => d !== site.id) : [...(s.searchEnabled ?? []), site.id] }
      : site.builtin
        ? { searchDisabled: site.enabled ? [...s.searchDisabled, site.id] : s.searchDisabled.filter((d) => d !== site.id) }
        : { searchSites: s.searchSites.map((c) => (c.url === site.id ? { ...c, enabled: !site.enabled } : c)) };
    if (await patchSettings(patch)) await onReload();
  }

  async function removeSite(site: SearchSiteView) {
    const s = getState().settings;
    if (!s || site.builtin) return;
    if (await patchSettings({ searchSites: s.searchSites.filter((c) => c.url !== site.id) })) await onReload();
  }

  async function addSite() {
    const s = getState().settings;
    const url = newUrl.trim();
    if (!s || !validNew) return;
    if (s.searchSites.some((c) => c.url === url)) {
      toast('info', t('This site is already in the list'));
      return;
    }
    if (await patchSettings({ searchSites: [...s.searchSites, { name: newName.trim(), url, enabled: true }] })) {
      setNewName('');
      setNewUrl('');
      setAdding(false);
      await onReload();
    }
  }

  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(locale()) : '');

  return (
    <Flex sx={(th) => ({ width: 300, flexShrink: 0, minHeight: 0, borderRight: `1px solid ${th.vars.palette.line.main}` })}>
      <Box sx={{ px: 4, pt: 3.5, pb: 1.5 }}>
        <Typography variant="subtitle2">{t('Torrent search')}</Typography>
        <Typography variant="caption" color="text.secondary">
          {t('Sites to search')}
        </Typography>
      </Box>
      <List disablePadding sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 2 }}>
        {!loaded && [0, 1, 2, 3].map((i) => <Skeleton key={i} variant="rounded" height={44} sx={{ mb: 1 }} />)}
        {sites.map((s) => {
          const a = access[s.id];
          const state = a?.state ?? 'unknown';
          const tone = ACCESS_TONE[state];
          return (
            <Flex
              key={s.id}
              direction="row"
              alignItems="flex-start"
              spacing={2.5}
              sx={(th) => ({ px: 2, py: 1.5, borderRadius: '8px', '& .remove': { opacity: 0 }, '&:hover': { bgcolor: th.vars.palette.action.hover }, '&:hover .remove, &:focus-within .remove': { opacity: 1 } })}
            >
              <Switch size="small" checked={s.enabled} onChange={() => toggle(s)} slotProps={{ input: { 'aria-label': s.name } }} />
              <Avatar name={s.name} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" noWrap color={s.enabled ? 'text.primary' : 'text.secondary'}>
                  {s.name}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="div" title={s.url}>
                  {s.protected ? t('Uses your browser session') : s.builtin ? t('Built in') : t('Added by you')}
                  {counts[s.id] !== undefined ? ` · ${counts[s.id]}` : ''}
                </Typography>
                {s.protected && s.enabled && (
                  <>
                    <Typography
                      variant="caption"
                      component="div"
                      title={a?.message || ''}
                      sx={(th) => ({ color: tone === 'neutral' ? th.vars.palette.text.secondary : th.vars.palette.status[tone].fg })}
                    >
                      {accessText(state)}
                      {a?.confirmedAt ? ` · ${t('confirmed {time}', { time: when(a.confirmedAt) })}` : ''}
                    </Typography>
                    {state === 'unavailable' && (
                      <Typography variant="caption" color="text.secondary" component="div">
                        {a?.message}
                      </Typography>
                    )}
                    <Flex direction="row" spacing={1} sx={{ mt: 1 }}>
                      <Button size="small" variant="outlined" disabled={checking === s.id} onClick={() => onCheck(s.id)}>
                        {checking === s.id ? t('Checking…') : t('Check access')}
                      </Button>
                      <Button size="small" variant="outlined" onClick={() => run(() => api.trackerOpen(s.id))}>
                        {t('Open site')}
                      </Button>
                    </Flex>
                  </>
                )}
              </Box>
              {!s.builtin && (
                <Tooltip title={t('Remove')}>
                  <IconButton className="remove" size="small" aria-label={t('Remove')} onClick={() => removeSite(s)}>
                    <Trash2 size={14} />
                  </IconButton>
                </Tooltip>
              )}
            </Flex>
          );
        })}
      </List>
      <Flex spacing={2} sx={(th) => ({ p: 3, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
        {adding ? (
          <>
            <TextField value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t('Name (optional)')} aria-label={t('Name (optional)')} />
            <TextField value={newUrl} onChange={(e) => setNewUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addSite()} placeholder="https://…/api?t=search&q={query}" aria-label="URL" />
            <Typography variant="caption" color="text.secondary">
              {t('The site must answer with an RSS, Atom or Torznab feed (for example Jackett or Prowlarr). Put {query} where the search words go.')}
            </Typography>
            <Flex direction="row" spacing={2}>
              <Button fullWidth variant="contained" startIcon={<Plus size={15} />} disabled={!validNew} onClick={addSite}>
                {t('Add site')}
              </Button>
              <Button onClick={() => setAdding(false)}>{t('Cancel')}</Button>
            </Flex>
          </>
        ) : (
          <Button variant="outlined" startIcon={<Plus size={15} />} onClick={() => setAdding(true)}>
            {t('Add a site')}
          </Button>
        )}
      </Flex>
    </Flex>
  );
}
