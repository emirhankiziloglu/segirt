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
  Skeleton,
  Snackbar,
  Typography
} from '@mui/material';
import { Download as DownloadIcon, Play, Plus, Puzzle, SearchX, Square } from 'lucide-react';
import type { AddRequest, Download } from './types';
import { api } from './lib/api';
import { t } from './lib/i18n';
import type { View } from './lib/model';
import { closeAdd, dismissToast, goTo, initMain, openAdd as openAddDialog, openSettings, run, selectDownload, useApp } from './lib/store';
import { TitleBar, TITLE_BAR_HEIGHT } from './components/TitleBar';
import { Sidebar } from './components/SidebarSlim';
import { ViewFilter } from './components/ViewFilter';
import { matchesView, viewTitle } from './lib/views';
import { Toolbar } from './components/Toolbar';
import { CommandPalette } from './components/CommandPalette';
import { CategoryDialog } from './components/CategoryDialog';
import { CreateTorrentDialog } from './components/details/CreateTorrentDialog';
import { DownloadDialogs } from './components/details/DownloadDialogs';
import { CaptchaPanel, NoticeStack } from './components/add/Overlays';
import { linksFromText } from './components/add/links';
import { matchesTag, tagFilter } from './components/details/lib';
import { DownloadTable, type RowActions } from './components/DownloadTable';
import { DetailsDrawer } from './components/DetailsDrawer';
import { StatusBar } from './components/StatusBar';
import { AddDialog, PendingHost } from './components/PendingHost';
import { SettingsView } from './components/SettingsView';
import { LinkGrabberPage } from './components/pages/LinkGrabber';
import { RssPage } from './components/pages/Rss';
import { StatsPage } from './components/pages/Stats';
import { LibraryPage } from './components/pages/Library';
import { EmptyState } from './components/common';
import { ErrorBoundary } from './components/ErrorBoundary';
import { shadow } from './theme';
import { Flex } from './components/Flex';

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

function ClearAllDialog({ items, onClose }: { items: Download[] | null; onClose: () => void }) {
  const [withFiles, setWithFiles] = useState(false);
  useEffect(() => setWithFiles(false), [items]);
  if (!items) return null;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="clear-all-title">
      <DialogTitle id="clear-all-title">{t('Remove all {count} downloads from the list?', { count: items.length })}</DialogTitle>
      <DialogContent>
        <FormControlLabel control={<Checkbox checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />} label={t('Also delete the files from the disk')} />
      </DialogContent>
      <DialogActions>
        <Button autoFocus onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          variant="contained"
          color={withFiles ? 'error' : 'primary'}
          onClick={() => {
            run(() => api.removeMany(items.map((d) => d.id), withFiles), t('Removed from the list'));
            onClose();
          }}
        >
          {withFiles ? t('Remove and delete') : t('Remove')}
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
  const settings = useApp((s) => s.settings);
  const tag = tagFilter.use((s) => s.tag);
  useApp((s) => s.langRev);

  const [view, setView] = useState<string>('all');
  const [clearAll, setClearAll] = useState<Download[] | null>(null);
  const [categoryEdit, setCategoryEdit] = useState<number | null | undefined>(undefined);
  const [createTorrent, setCreateTorrent] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const page = useApp((s) => s.page);
  const section = useApp((s) => s.settingsSection);
  const addOpen = useApp((s) => s.addOpen);
  const addRequest = useApp((s) => s.addRequest);
  const settingsOpen = page === 'settings';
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
      // A whole forum post or a list works too: every link in the text is taken.
      const links = linksFromText(e.clipboardData?.getData('text') ?? '');
      if (links.length) openAdd({ url: links.join('\n') });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [openAdd]);

  const items = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const list = downloads.filter((d) => matchesView(d, view as View, settings) && matchesTag(d, tag) && (!q || d.name.toLocaleLowerCase().includes(q) || d.url.toLocaleLowerCase().includes(q)));
    const rank = (d: Download) => (d.status === 'active' ? 0 : d.status === 'queued' ? 1 : d.status === 'paused' ? 2 : d.status === 'failed' ? 3 : 4);
    return list.sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r) return r;
      if (a.status === 'queued' && b.status === 'queued') return (a.queuePos ?? 0) - (b.queuePos ?? 0);
      return (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt);
    });
  }, [downloads, view, query, settings, tag]);

  const actions: RowActions = useMemo(() => ({ onDetails: (d) => setDetailsId(d.id) }), []);

  const details = detailsId ? downloads.find((d) => d.id === detailsId) ?? null : null;

  return (
    <Box sx={(t) => ({ display: 'flex', height: '100vh', bgcolor: t.vars.palette.background.frame })}>
      <TitleBar />
      <Sidebar
        view={view as View}
        page={page}
        onView={(v) => {
          setView(v);
          goTo('downloads');
        }}
      />
      <Box
        component="main"
        sx={(t) => ({
          flex: 1,
          minWidth: 0,
          m: 2,
          ml: 0,
          mt: `${TITLE_BAR_HEIGHT}px`,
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
              <ErrorBoundary resetKey={section}>
                <SettingsView section={section} onSection={(id) => openSettings(id)} />
              </ErrorBoundary>
            </Box>
          </>
        ) : page !== 'downloads' ? (
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <ErrorBoundary resetKey={page}>
            {page === 'grabber' && <LinkGrabberPage />}
            {page === 'rss' && <RssPage />}
            {page === 'stats' && <StatsPage />}
            {page === 'history' && <LibraryPage />}
            </ErrorBoundary>
          </Box>
        ) : (
          <>
            <Toolbar
              title={viewTitle(view as View)}
              query={query}
              onQuery={setQuery}
              searchRef={searchRef}
              onCreateTorrent={() => setCreateTorrent(true)}
              onClearAll={(all) => setClearAll(all)}
              actions={
                view.startsWith('queue:') && (
                  <>
                    <Button variant="contained" startIcon={<Play size={16} />} onClick={() => run(() => api.queueStart(view.slice(6)), t('Queue started'))}>
                      {t('Start queue')}
                    </Button>
                    <Button variant="outlined" startIcon={<Square size={15} />} onClick={() => run(() => api.queueStop(view.slice(6)), t('Queue stopped'))}>
                      {t('Stop queue')}
                    </Button>
                  </>
                )
              }
            />
            <ViewFilter view={view} onView={(v) => setView(v)} />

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
                    title={downloads.length ? t('Nothing here') : t('Download in your browser as usual')}
                    body={
                      downloads.length
                        ? t('Downloads of this kind show up here.')
                        : t('When you click a download on a site, Segirt takes it over and it shows up here. Got a list of links, like the parts of an archive? Copy it and press Ctrl+V in this window.')
                    }
                    action={
                      downloads.length ? undefined : (settings?.trustedExtensions?.length ?? 0) === 0 ? (
                        <Button variant="contained" startIcon={<Puzzle size={16} />} onClick={() => openSettings('browser')}>
                          {t('Set up the browser extension')}
                        </Button>
                      ) : (
                        <Button startIcon={<Plus size={16} />} onClick={() => openAdd(null)}>
                          {t('Add links')}
                        </Button>
                      )
                    }
                  />
                )}
              </Box>
            </Box>
          </>
        )}
        <StatusBar />
      </Box>

      <DetailsDrawer d={details} onClose={() => setDetailsId(null)} />
      <DownloadDialogs />
      <NoticeStack />
      <CaptchaPanel />
      <ClearAllDialog items={clearAll} onClose={() => setClearAll(null)} />
      <CreateTorrentDialog open={createTorrent} onClose={() => setCreateTorrent(false)} />
      {categoryEdit !== undefined && <CategoryDialog open index={categoryEdit} onClose={() => setCategoryEdit(undefined)} />}
      <CommandPalette
        onResetView={() => {
          setView('all');
          setQuery('');
        }}
        onCreateTorrent={() => setCreateTorrent(true)}
        onNewCategory={() => setCategoryEdit(null)}
      />
      <AddDialog request={addRequest} open={addOpen} onClose={closeAdd} />
      <PendingHost onAddRequest={openAdd} />
      <Toasts />
    </Box>
  );
}
