import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  InputAdornment,
  MenuItem,
  Select,
  TextField,
  Typography
} from '@mui/material';
import { Download, File, FolderOpen, Image, Link2, List, Music, Search, Film } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { BatchItem, PageBatch } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, toast, useApp } from '../../lib/store';
import { Field } from '../common';
import { Flex } from '../Flex';
import { QUALITIES } from './qualities';

type Filter = 'all' | 'video' | 'image' | 'audio' | 'file' | 'post';
const FILTERS: { id: Filter; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All', icon: List },
  { id: 'video', label: 'Videos', icon: Film },
  { id: 'image', label: 'Images', icon: Image },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'file', label: 'Files', icon: File },
  { id: 'post', label: 'Posts', icon: Link2 }
];
const ICONS: Record<string, LucideIcon> = { video: Film, image: Image, audio: Music, file: File, post: Link2 };

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.startsWith('magnet:') ? 'magnet' : '';
  }
};
const ext = (url: string) => {
  try {
    const m = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
    return m ? m[1].toUpperCase() : '';
  } catch {
    return '';
  }
};
const folderName = (title: string) =>
  title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80) || 'Segirt';

/** "Download from this page": the pending list the browser extension sends (videos, images, files, posts). */
export function BatchDialog({ batch, onClose }: { batch: PageBatch; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hideKnown, setHideKnown] = useState(true);
  const [quality, setQuality] = useState('best');
  const [dir, setDir] = useState(settings?.downloadDir ?? '');
  const [subfolder, setSubfolder] = useState(true);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const known = useMemo(() => new Set(downloads.map((d) => d.url)), [downloads]);
  const items = useMemo(() => batch.items.filter((i) => !(hideKnown && known.has(i.url))), [batch, hideKnown, known]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length };
    for (const i of items) c[i.mediaType] = (c[i.mediaType] ?? 0) + 1;
    return c;
  }, [items]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => (filter === 'all' || i.mediaType === filter) && (!q || (i.name ?? '').toLowerCase().includes(q) || i.url.toLowerCase().includes(q)));
  }, [items, filter, search]);
  const chosen = useMemo(() => items.filter((i) => selected.has(i.url)), [items, selected]);
  const hasMedia = chosen.some((i) => i.kind === 'media');

  useEffect(() => {
    const media = batch.items.filter((i) => i.mediaType === 'video' || i.mediaType === 'post');
    setSelected(new Set((media.length ? media : batch.items).filter((i) => !known.has(i.url)).map((i) => i.url)));
    setFilter('all');
    setSearch('');
  }, [batch]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (u: string) =>
    setSelected((cur) => {
      const n = new Set(cur);
      if (n.has(u)) n.delete(u);
      else n.add(u);
      return n;
    });
  const selectVisible = (on: boolean) =>
    setSelected((cur) => {
      const n = new Set(cur);
      for (const i of visible) {
        if (on) n.add(i.url);
        else n.delete(i.url);
      }
      return n;
    });
  const invertVisible = () =>
    setSelected((cur) => {
      const n = new Set(cur);
      for (const i of visible) {
        if (n.has(i.url)) n.delete(i.url);
        else n.add(i.url);
      }
      return n;
    });

  async function browse() {
    const res = await openDialog({ directory: true, defaultPath: dir || undefined }).catch(() => null);
    if (typeof res === 'string') setDir(res);
  }

  function targetDir() {
    if (!subfolder) return dir || null;
    if (!dir) return null;
    return `${dir.replace(/[\\/]+$/, '')}\\${folderName(batch.pageTitle || host(batch.pageUrl))}`;
  }

  async function start() {
    if (!chosen.length) return;
    setBusy(true);
    setProgress(0);
    const target = targetDir();
    let failed = 0;
    for (const item of chosen as BatchItem[]) {
      try {
        await api.add({
          url: item.url,
          kind: item.kind,
          quality: item.kind === 'media' ? quality : null,
          dir: target,
          filename: item.filename ?? null,
          pageTitle: item.name ?? null,
          thumbnail: item.thumbnail ?? null,
          referrer: item.referrer ?? batch.pageUrl,
          userAgent: batch.userAgent ?? null,
          cookies: batch.cookies ?? [],
          extractPassword: batch.passwords?.[0] ?? null,
          startPaused: paused
        });
      } catch (e) {
        failed++;
        console.warn('batch add failed', item.url, errorText(e));
      }
      setProgress((p) => p + 1);
    }
    setBusy(false);
    const added = chosen.length - failed;
    const sent = (batch.passwords ?? []).map((p) => p.trim()).filter(Boolean);
    if (added > 0 && sent.length) {
      // Passwords the page sent along are kept only once the user adds its links.
      const saved = settings?.extractPasswords ?? [];
      const merged = [...saved, ...sent.filter((p) => !saved.includes(p))];
      if (merged.length !== saved.length) void patchSettings({ extractPasswords: merged });
    }
    toast(failed ? 'warning' : 'success', failed ? t('{added} added, {failed} failed', { added, failed }) : t('{count} downloads added', { count: added }));
    onClose();
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="batch-title" slotProps={{ paper: { sx: { height: 'min(86vh, 760px)' } } }}>
      <DialogTitle id="batch-title" component="div">
        <Typography variant="h6" component="h2">
          {t('Download from this page')}
        </Typography>
        <Typography variant="body2" color="text.secondary" noWrap title={batch.pageUrl} sx={{ fontWeight: 400 }}>
          {batch.pageTitle || batch.pageUrl}
        </Typography>
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 3, minHeight: 0 }}>
        <Flex direction="row" alignItems="center" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 2, pt: 1 }}>
          {FILTERS.filter((f) => f.id === 'all' || counts[f.id]).map((f) => {
            const Icon = f.icon;
            return (
              <Chip
                key={f.id}
                clickable
                icon={<Icon size={14} />}
                label={`${t(f.label)} ${counts[f.id] ?? 0}`}
                variant={filter === f.id ? 'filled' : 'outlined'}
                color={filter === f.id ? 'primary' : 'default'}
                onClick={() => setFilter(f.id)}
              />
            );
          })}
          <Box sx={{ flex: 1 }} />
          <TextField
            size="small"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Filter by name or address')}
            aria-label={t('Filter by name or address')}
            sx={{ width: 240 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={14} /></InputAdornment> } }}
          />
        </Flex>

        <Flex direction="row" alignItems="center" spacing={1}>
          <Button size="small" variant="text" onClick={() => selectVisible(true)}>
            {t('Select all')}
          </Button>
          <Button size="small" variant="text" onClick={() => selectVisible(false)}>
            {t('Select none')}
          </Button>
          <Button size="small" variant="text" onClick={invertVisible}>
            {t('Invert')}
          </Button>
          <Box sx={{ flex: 1 }} />
          <FormControlLabel
            control={<Checkbox size="small" checked={hideKnown} onChange={(e) => setHideKnown(e.target.checked)} />}
            label={<Typography variant="body2">{t('Hide items already in Segirt')}</Typography>}
          />
        </Flex>

        <Box sx={(th) => ({ flex: 1, minHeight: 120, overflowY: 'auto', border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '12px' })}>
          {visible.map((item) => {
            const Icon = ICONS[item.mediaType] ?? File;
            return (
              <Flex
                key={item.url}
                component="label"
                direction="row"
                alignItems="center"
                spacing={3}
                sx={(th) => ({ px: 3, py: 1.5, cursor: 'pointer', borderBottom: `1px solid ${th.vars.palette.line.main}`, '&:last-child': { borderBottom: 0 }, '&:hover': { bgcolor: th.vars.palette.action.hover } })}
              >
                <Checkbox size="small" checked={selected.has(item.url)} onChange={() => toggle(item.url)} sx={{ p: 0.5 }} />
                <Box sx={(th) => ({ width: 52, height: 34, borderRadius: '8px', bgcolor: th.vars.palette.background.muted, display: 'grid', placeItems: 'center', overflow: 'hidden', flexShrink: 0, color: th.vars.palette.text.secondary })}>
                  {item.thumbnail || item.mediaType === 'image' ? (
                    <Box component="img" src={item.thumbnail || item.url} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Icon size={15} />
                  )}
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" noWrap title={item.name ?? item.url}>
                    {item.name || item.url}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap component="div" title={item.url}>
                    {host(item.url)}
                    {ext(item.url) ? ` · ${ext(item.url)}` : ''}
                    {item.kind === 'media' ? ` · ${t('via yt-dlp')}` : ''}
                  </Typography>
                </Box>
                <Chip size="small" variant="outlined" label={t(FILTERS.find((f) => f.id === item.mediaType)?.label ?? 'Files')} />
              </Flex>
            );
          })}
          {!visible.length && (
            <Typography variant="body2" color="text.secondary" sx={{ p: 6, textAlign: 'center' }}>
              {t('Nothing matches this filter.')}
            </Typography>
          )}
        </Box>

        <Flex direction="row" spacing={3} alignItems="flex-start" sx={{ flexWrap: 'wrap', rowGap: 3 }}>
          <Box sx={{ flex: 1, minWidth: 260 }}>
            <Field label={t('Save to')}>
              <Flex direction="row" spacing={2}>
                <TextField fullWidth value={dir} onChange={(e) => setDir(e.target.value)} />
                <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={browse} sx={{ flexShrink: 0, minWidth: 'max-content' }}>
                  {t('Browse')}
                </Button>
              </Flex>
            </Field>
          </Box>
          {hasMedia && (
            <Box sx={{ width: 180 }}>
              <Field label={t('Video quality')}>
                <Select value={quality} onChange={(e) => setQuality(e.target.value)}>
                  {QUALITIES.map((q) => (
                    <MenuItem key={q.id} value={q.id}>
                      {t(q.label)}
                    </MenuItem>
                  ))}
                </Select>
              </Field>
            </Box>
          )}
        </Flex>
        <Flex direction="row" spacing={4} sx={{ flexWrap: 'wrap' }}>
          <FormControlLabel control={<Checkbox size="small" checked={subfolder} onChange={(e) => setSubfolder(e.target.checked)} />} label={<Typography variant="body2">{t('Put them in a folder named after the page')}</Typography>} />
          <FormControlLabel control={<Checkbox size="small" checked={paused} onChange={(e) => setPaused(e.target.checked)} />} label={<Typography variant="body2">{t('Add paused')}</Typography>} />
        </Flex>
        {settings && !settings.sequential && chosen.length > 3 && (
          <Typography variant="caption" color="text.secondary">
            {t('Tip: turn on “One at a time” in Settings → Transfer to download them one after another.')}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button variant="contained" startIcon={<Download size={16} />} disabled={busy || !chosen.length} onClick={start}>
          {busy ? t('Adding {done}/{total}…', { done: progress, total: chosen.length }) : t('Download {count} selected', { count: chosen.length })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
