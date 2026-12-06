import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  ListItemText,
  Menu,
  MenuItem,
  Skeleton,
  Snackbar,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import { Download as DownloadIcon, MoreHorizontal, Pause, Play, Plus, Search, SearchX, Trash2 } from 'lucide-react';
import type { AddRequest, Download } from './types';
import { api } from './lib/api';
import { t } from './lib/i18n';
import { CATEGORIES, PROGRAM_FILE, inView, type View } from './lib/model';
import { closeAdd, dismissToast, goTo, initMain, openAdd as openAddDialog, openSettings, run, selectDownload, useApp } from './lib/store';
import { Sidebar } from './components/Sidebar';
import { DownloadTable, type RowActions } from './components/DownloadTable';
import { DetailsDrawer } from './components/DetailsDrawer';
import { StatusBar } from './components/StatusBar';
import { AddDialog, PendingHost } from './components/PendingHost';
import { SettingsView } from './components/SettingsView';
import { LinkGrabberPage } from './components/pages/LinkGrabber';
import { RssPage } from './components/pages/Rss';
import { SearchPage } from './components/pages/Search';
import { StatsPage } from './components/pages/Stats';
import { HistoryPage } from './components/pages/History';
import { EmptyState } from './components/common';
import { shadow } from './theme';
import { Flex } from './components/Flex';

const VIEW_TITLES: Record<string, string> = {
  all: 'All downloads',
  running: 'In progress',
  completed: 'Completed',
  stopped: 'Paused or failed'
};

function viewTitle(v: View): string {
  return t(VIEW_TITLES[v] ?? CATEGORIES.find((c) => c.key === v)?.label ?? 'All downloads');
}

function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const first = toasts[0];
  if (!first) return null;
  return (
    <Snackbar
      key={first.id}
      open
      autoHideDuration={first.kind === 'error' ? 8000 : 4000}
      onClose={(_, reason) => reason !== 'clickaway' && dismissToast(first.id)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ bottom: { xs: 72 } }}
    >
      <Alert
        severity={first.kind}
        variant="filled"
        onClose={() => dismissToast(first.id)}
        sx={(t) => ({ boxShadow: shadow.menu, maxWidth: 560, ...(first.kind === 'info' || first.kind === 'success' ? { bgcolor: t.vars.palette.primary.main, color: t.vars.palette.primary.contrastText } : {}) })}
      >
        {first.message}
      </Alert>
    </Snackbar>
  );
}

function RemoveDialog({ d, onClose }: { d: Download | null; onClose: () => void }) {
  const deleteDefault = useApp((s) => !!s.settings?.deleteFilesByDefault);
  const [withFile, setWithFile] = useState(deleteDefault);
  useEffect(() => setWithFile(deleteDefault && d?.status !== 'completed'), [d?.id, deleteDefault, d?.status]);
  if (!d) return null;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="remove-title">
      <DialogTitle id="remove-title">{t('Remove the download?')}</DialogTitle>
      <DialogContent>
        <Typography variant="body1" sx={{ mb: 3, overflowWrap: 'anywhere' }}>
          {d.name}
        </Typography>
        <FormControlLabel
          control={<Checkbox checked={withFile} onChange={(e) => setWithFile(e.target.checked)} />}
          label={d.status === 'completed' ? t('Also delete the file from the disk') : t('Also delete the partly downloaded file')}
        />
      </DialogContent>
      <DialogActions>
        <Button autoFocus onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          variant="contained"
          color={withFile ? 'error' : 'primary'}
          onClick={() => {
            run(() => api.remove(d.id, withFile), withFile ? t('Removed and deleted') : t('Removed from the list'));
            onClose();
          }}
        >
          {withFile ? t('Remove and delete') : t('Remove')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ConfirmOpenDialog({ d, onClose }: { d: Download | null; onClose: () => void }) {
  if (!d) return null;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="open-title">
      <DialogTitle id="open-title">{t('Run this program?')}</DialogTitle>
      <DialogContent>
        <Typography variant="body1" sx={{ mb: 2, overflowWrap: 'anywhere' }}>
          {d.name}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('Programs from the internet can harm your computer. Only run it if you trust where it came from.')}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button autoFocus variant="contained" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          onClick={() => {
            run(() => api.openFile(d.id, true));
            onClose();
          }}
        >
          {t('Run')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function App() {
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.error);
  const downloads = useApp((s) => s.downloads);
  const selectId = useApp((s) => s.selectId);
  const askPrograms = useApp((s) => s.settings?.askBeforeStartingPrograms !== false);
  useApp((s) => s.langRev);

  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Download | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<Download | null>(null);
  const page = useApp((s) => s.page);
  const section = useApp((s) => s.settingsSection);
  const addOpen = useApp((s) => s.addOpen);
  const addRequest = useApp((s) => s.addRequest);
  const settingsOpen = page === 'settings';
  const [bulkMenu, setBulkMenu] = useState<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    initMain();
  }, []);

  useEffect(() => {
    if (!selectId) return;
    goTo('downloads');
    setView('all');
    setSelected(selectId);
    setDetailsId(selectId);
    selectDownload(null);
  }, [selectId]);

  const openAdd = useCallback((r: AddRequest | null) => openAddDialog(r), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'n') {
          e.preventDefault();
          openAdd(null);
        } else if (k === 'f') {
          e.preventDefault();
          goTo('downloads');
          setTimeout(() => searchRef.current?.focus(), 0);
        } else if (e.key === ',') {
          e.preventDefault();
          openSettings();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openAdd]);

  // Paste a link anywhere (outside inputs) to add it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      const text = e.clipboardData?.getData('text') ?? '';
      if (/^(https?:\/\/|magnet:)/i.test(text.trim())) openAdd({ url: text.trim() });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [openAdd]);

  const items = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const list = downloads.filter((d) => inView(d, view) && (!q || d.name.toLocaleLowerCase().includes(q) || d.url.toLocaleLowerCase().includes(q)));
    const rank = (d: Download) => (d.status === 'active' ? 0 : d.status === 'queued' ? 1 : d.status === 'paused' ? 2 : d.status === 'failed' ? 3 : 4);
    return list.sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r) return r;
      if (a.status === 'queued' && b.status === 'queued') return (a.queuePos ?? 0) - (b.queuePos ?? 0);
      return (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt);
    });
  }, [downloads, view, query]);

  const openFile = useCallback(
    (d: Download) => {
      if (askPrograms && PROGRAM_FILE.test(d.name)) {
        setConfirmOpen(d);
        return;
      }
      api.openFile(d.id).catch((e) => {
        const s = String(e);
        if (/confirm_start|blocked_threat/.test(s)) setConfirmOpen(d);
        else run(() => Promise.reject(e));
      });
    },
    [askPrograms]
  );

  const actions: RowActions = useMemo(
    () => ({
      onDetails: (d) => setDetailsId(d.id),
      onRemove: (d) => setRemoving(d),
      onOpen: openFile
    }),
    [openFile]
  );

  const details = detailsId ? downloads.find((d) => d.id === detailsId) ?? null : null;
  const hasRunning = downloads.some((d) => d.status === 'active' || d.status === 'queued');
  const hasStopped = downloads.some((d) => d.status === 'paused' || d.status === 'failed');
  const hasCompleted = downloads.some((d) => d.status === 'completed');

  return (
    <Box sx={(t) => ({ display: 'flex', height: '100vh', bgcolor: t.vars.palette.background.frame })}>
      <Sidebar
        view={view}
        page={page}
        onView={(v) => {
          setView(v);
          goTo('downloads');
        }}
        onAdd={() => openAdd(null)}
      />
      <Box
        component="main"
        sx={(t) => ({
          flex: 1,
          minWidth: 0,
          m: 2,
          ml: 0,
          borderRadius: '20px',
          bgcolor: t.vars.palette.background.default,
          outline: `1px solid ${t.vars.palette.line.main}`,
          boxShadow: shadow.card,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        })}
      >
        {settingsOpen ? (
          <>
            <Flex direction="row" alignItems="center" sx={{ px: 6, pt: 5, pb: 1 }}>
              <Typography variant="h4" component="h1">
                {t('Settings')}
              </Typography>
            </Flex>
            <Box sx={{ flex: 1, minHeight: 0 }}>
              <SettingsView section={section} onSection={(id) => openSettings(id)} />
            </Box>
          </>
        ) : page !== 'downloads' ? (
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {page === 'grabber' && <LinkGrabberPage />}
            {page === 'rss' && <RssPage />}
            {page === 'search' && <SearchPage />}
            {page === 'stats' && <StatsPage />}
            {page === 'history' && <HistoryPage />}
          </Box>
        ) : (
          <>
            <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 6, pt: 5, pb: 4, flexWrap: 'wrap', rowGap: 3 }}>
              <Box sx={{ flex: 1, minWidth: 200 }}>
                <Typography variant="h4" component="h1">
                  {viewTitle(view)}
                </Typography>
              </Box>
              <TextField
                inputRef={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search downloads…')}
                aria-label={t('Search downloads…')}
                sx={{ width: 280 }}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <Search size={16} />
                      </InputAdornment>
                    )
                  }
                }}
                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              />
              <Button variant="outlined" startIcon={<Pause size={16} />} disabled={!hasRunning} onClick={() => run(() => api.pauseAll())}>
                {t('Pause all')}
              </Button>
              <Button variant="outlined" startIcon={<Play size={16} />} disabled={!hasStopped} onClick={() => run(() => api.resumeAll())}>
                {t('Resume all')}
              </Button>
              <Tooltip title={t('More actions')}>
                <IconButton aria-label={t('More actions')} onClick={(e) => setBulkMenu(e.currentTarget)}>
                  <MoreHorizontal size={18} />
                </IconButton>
              </Tooltip>
              <Menu anchorEl={bulkMenu} open={!!bulkMenu} onClose={() => setBulkMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                <MenuItem disabled={!hasCompleted} onClick={() => (setBulkMenu(null), run(() => api.clearFinished(), t('Completed downloads were cleared from the list')))}>
                  <Trash2 size={16} />
                  <ListItemText>{t('Clear completed from the list')}</ListItemText>
                </MenuItem>
              </Menu>
            </Flex>

            <Box sx={{ flex: 1, minHeight: 0, mx: 6, mb: 4 }}>
              <Box
                sx={(t) => ({
                  height: '100%',
                  borderRadius: '16px',
                  bgcolor: t.vars.palette.background.paper,
                  boxShadow: shadow.card,
                  overflow: 'auto',
                  ...t.applyStyles('dark', { boxShadow: 'none', outline: `1px solid ${t.vars.palette.line.main}` })
                })}
              >
                {!ready ? (
                  <Flex spacing={2} sx={{ p: 5 }}>
                    {[0, 1, 2, 3].map((i) => (
                      <Skeleton key={i} variant="rounded" height={44} />
                    ))}
                  </Flex>
                ) : bootError ? (
                  <Box sx={{ p: 6 }}>
                    <Alert severity="error">{bootError}</Alert>
                  </Box>
                ) : items.length ? (
                  <DownloadTable items={items} selectedId={selected} onSelect={setSelected} actions={actions} />
                ) : query ? (
                  <EmptyState icon={SearchX} title={t('Nothing matches “{q}”', { q: query })} body={t('Search looks at file names and links in this view.')} action={<Button onClick={() => setQuery('')}>{t('Clear search')}</Button>} />
                ) : (
                  <EmptyState
                    icon={DownloadIcon}
                    title={view === 'all' ? t('No downloads yet') : t('Nothing here')}
                    body={t('Paste a link with Ctrl+V, use Ctrl+N, or choose “Segirt ile indir” in your browser.')}
                    action={
                      <Button variant="contained" startIcon={<Plus size={16} />} onClick={() => openAdd(null)}>
                        {t('Add link')}
                      </Button>
                    }
                  />
                )}
              </Box>
            </Box>
          </>
        )}
        <StatusBar />
      </Box>

      <DetailsDrawer d={details} onClose={() => setDetailsId(null)} onRemove={setRemoving} onOpen={openFile} />
      <RemoveDialog d={removing} onClose={() => setRemoving(null)} />
      <ConfirmOpenDialog d={confirmOpen} onClose={() => setConfirmOpen(null)} />
      <AddDialog request={addRequest} open={addOpen} onClose={closeAdd} />
      <PendingHost onAddRequest={openAdd} onSetupBrowser={() => openSettings('browser')} />
      <Toasts />
    </Box>
  );
}
