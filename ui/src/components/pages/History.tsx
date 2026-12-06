import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, InputAdornment, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { Clock, Download as DownloadIcon, File as FileIcon, Film, Magnet, Search, SearchX, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { bytes, count, dateTime } from '../../lib/format';
import { openAdd, openSettings, patchSettings, run, useApp } from '../../lib/store';
import type { HistoryItem } from '../../types';
import { shadow } from '../../theme';
import { EmptyState, IconBox } from '../common';
import { Flex } from '../Flex';

const MAX_SHOWN = 1000;

function kindIcon(kind: string) {
  return kind === 'torrent' ? Magnet : kind === 'media' ? Film : FileIcon;
}

export function HistoryPage() {
  const historyEnabled = useApp((s) => s.settings?.historyEnabled !== false);
  const historyWarn = useApp((s) => s.settings?.historyWarn !== false);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async () => {
    setItems(await api.downloadHistory().catch(() => [] as HistoryItem[]));
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    const list = q ? items.filter((i) => i.name.toLocaleLowerCase().includes(q) || i.url.toLocaleLowerCase().includes(q) || i.host.toLocaleLowerCase().includes(q)) : items;
    return list.slice(0, MAX_SHOWN);
  }, [items, search]);

  const again = (i: HistoryItem) => openAdd({ url: i.url, dir: i.dir || null, allowDuplicate: true });

  const remove = async (i: HistoryItem) => {
    await run(() => api.downloadHistoryRemove(i.id));
    setItems((list) => list.filter((x) => !(x.id === i.id && x.at === i.at)));
  };

  const clearAll = async () => {
    setConfirmClear(false);
    const ok = await run(async () => {
      await api.downloadHistoryClear();
      return true;
    });
    if (ok) setItems([]);
  };

  return (
    <>
      <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 6, pt: 5, pb: 4, flexWrap: 'wrap', rowGap: 3 }}>
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography variant="h4" component="h1">
            {t('Download history')}
          </Typography>
          <Typography variant="body2" color="text.secondary" className="tabular-nums" sx={{ mt: 0.5 }}>
            {t('{count} entries', { count: count(items.length) })}
          </Typography>
        </Box>
        <TextField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
          placeholder={t('Search by name, site or link…')}
          aria-label={t('Search by name, site or link…')}
          sx={{ width: 320 }}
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
        <Button variant="outlined" color="error" startIcon={<Trash2 size={16} />} disabled={!items.length} onClick={() => setConfirmClear(true)}>
          {t('Clear history')}
        </Button>
      </Flex>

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
            {t('Download history is turned off. New downloads are not remembered.')}
          </Alert>
        )}
        <Flex direction="row" alignItems="center" spacing={2}>
          <FormControlLabel
            control={<Switch checked={historyWarn} onChange={(e) => patchSettings({ historyWarn: e.target.checked })} />}
            label={t('Warn about links downloaded before')}
            sx={{ m: 0 }}
          />
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
            {t('On by default. Adding a link that is already in the history asks before downloading it again.')}
          </Typography>
          <Button size="small" onClick={() => openSettings('privacy')}>
            {t('Privacy')}
          </Button>
        </Flex>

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
              {shown.map((i) => {
                const Icon = kindIcon(i.kind);
                return (
                  <Flex
                    key={i.id + i.at}
                    component="li"
                    direction="row"
                    alignItems="center"
                    spacing={3}
                    sx={(th) => ({ px: 5, py: 3, borderBottom: `1px solid ${th.vars.palette.line.main}`, '&:last-of-type': { borderBottom: 0 }, '&:hover': { bgcolor: th.vars.palette.background.muted } })}
                  >
                    <IconBox icon={Icon} size={34} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body1" noWrap title={i.name} sx={{ fontWeight: 500 }}>
                        {i.name}
                      </Typography>
                      <Typography variant="body2" color="text.secondary" noWrap title={i.url}>
                        {i.host || i.url}
                        {i.size ? ` · ${bytes(i.size)}` : ''} · {dateTime(i.at)}
                      </Typography>
                    </Box>
                    <Tooltip title={t('Download it again')}>
                      <Button variant="outlined" size="small" startIcon={<DownloadIcon size={14} />} onClick={() => again(i)}>
                        {t('Download again')}
                      </Button>
                    </Tooltip>
                    <Tooltip title={t('Remove from history')}>
                      <IconButton aria-label={t('Remove from history')} onClick={() => remove(i)}>
                        <X size={16} />
                      </IconButton>
                    </Tooltip>
                  </Flex>
                );
              })}
              {items.length > shown.length && !search && (
                <Typography variant="caption" color="text.secondary" component="li" sx={{ display: 'block', p: 4, textAlign: 'center' }}>
                  {t('Showing the latest {count} entries. Search to find older ones.', { count: MAX_SHOWN })}
                </Typography>
              )}
            </Box>
          ) : loading ? null : search ? (
            <EmptyState icon={SearchX} title={t('Nothing matches the search.')} body={t('Search looks at names, sites and links.')} action={<Button onClick={() => setSearch('')}>{t('Clear search')}</Button>} />
          ) : (
            <EmptyState icon={Clock} title={t('Download history')} body={t('Finished downloads are remembered here, even after you remove them from the list.')} />
          )}
        </Box>
      </Box>

      <Dialog open={confirmClear} onClose={() => setConfirmClear(false)} maxWidth="xs" fullWidth aria-labelledby="clear-history-title">
        <DialogTitle id="clear-history-title">{t('Download history')}</DialogTitle>
        <DialogContent>
          <Typography variant="body1">{t('Clear the whole download history? The downloaded files stay where they are.')}</Typography>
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
    </>
  );
}
