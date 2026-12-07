import { useEffect, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, Typography } from '@mui/material';
import type { AddRequest } from '../types';
import { api, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { resolvePending, run, saveSettings, selectDownload, toast, useApp } from '../lib/store';
import { AddForm } from './AddForm';
import { BatchDialog } from './add/BatchDialog';
import { DuplicateActions, duplicateBody, duplicateTitle } from './add/DuplicateAlert';
import { ExtensionSetupDialog } from './add/ExtensionSetup';
import { GrabbedCard } from './add/Overlays';
import { Flex } from './Flex';

function browserName(origin: string) {
  if (origin.startsWith('moz-extension://')) return 'Firefox';
  if (origin.startsWith('safari-web-extension://')) return 'Safari';
  return 'Chrome / Edge / Brave / Opera';
}

const languageName = (code: string) => (code === 'tr' ? 'Türkçe' : code === 'en' ? 'English' : code);

/** Handles requests the backend queues for the main window (app://pending), plus the global overlays. */
export function PendingHost({ onAddRequest }: { onSetupBrowser?: () => void; onAddRequest: (r: AddRequest) => void }) {
  const pending = useApp((s) => s.pending);
  const [setup, setSetup] = useState(false);
  const p = pending[0];

  useEffect(() => {
    if (!p) return;
    if (p.type === 'add') onAddRequest(p.request);
    else if (p.type === 'openTorrent') onAddRequest({ url: '', kind: 'torrent', torrentFile: p.path });
    else if (p.type === 'setupExtensions') setSetup(true);
    else return;
    resolvePending(p);
  }, [p]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = () => p && resolvePending(p);

  /** The backend saved the new settings already; round-trip them so the store follows. */
  const syncSettings = async (next: Awaited<ReturnType<typeof api.approveExtension>>) => {
    await saveSettings(next);
  };

  async function answerPair(origin: string, allow: boolean) {
    done();
    try {
      await syncSettings(await api.approveExtension(origin, allow));
      if (allow) toast('success', t('Browser extension connected'));
    } catch (e) {
      toast('error', errorText(e));
    }
  }

  async function answerCategoryLanguage(rename: boolean) {
    done();
    try {
      const moved = await api.applyCategoryLanguage(rename);
      if (rename && moved > 0) toast('success', t('{count} folders renamed', { count: moved }));
      await saveSettings(await api.getSettings());
    } catch (e) {
      toast('error', errorText(e));
    }
  }

  let dialog = null;
  if (p) {
    switch (p.type) {
      case 'pair':
        dialog = (
          <Dialog open onClose={() => answerPair(p.origin, false)} maxWidth="xs" fullWidth aria-labelledby="pair-title">
            <DialogTitle id="pair-title" component="div">
              <Typography variant="h6" component="h2">
                {t('Connect browser extension?')}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400 }}>
                {browserName(p.origin)}
              </Typography>
            </DialogTitle>
            <DialogContent>
              <Typography variant="body1" sx={{ mb: 3 }}>
                {t('A Segirt browser extension asks to send downloads to this app. Only allow it if you just installed the extension or pressed “Connect”.')}
              </Typography>
              <Typography variant="body2" color="text.secondary" className="selectable" sx={{ overflowWrap: 'anywhere', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }}>
                {p.origin}
              </Typography>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => answerPair(p.origin, false)}>{t('Deny')}</Button>
              <Button variant="contained" autoFocus onClick={() => answerPair(p.origin, true)}>
                {t('Allow')}
              </Button>
            </DialogActions>
          </Dialog>
        );
        break;
      case 'duplicate':
        dialog = (
          <Dialog open onClose={done} maxWidth="xs" fullWidth aria-labelledby="dup-title">
            <DialogTitle id="dup-title">{duplicateTitle(p.existing)}</DialogTitle>
            <DialogContent>
              <Typography variant="subtitle2" sx={{ mb: 1, overflowWrap: 'anywhere' }}>
                {p.existing.name}
              </Typography>
              <Typography variant="body1">{duplicateBody(p.existing)}</Typography>
            </DialogContent>
            <DialogActions>
              <DuplicateActions
                d={p.existing}
                onSkip={done}
                onShow={() => {
                  selectDownload(p.existing.id);
                  done();
                }}
                onAgain={() => {
                  run(() => api.add({ ...p.request, allowDuplicate: true }));
                  done();
                }}
              />
            </DialogActions>
          </Dialog>
        );
        break;
      case 'batch':
        dialog = <BatchDialog key={p.batch.pageUrl + p.batch.items.length} batch={p.batch} onClose={done} />;
        break;
      case 'categoryLanguage':
        dialog = (
          <Dialog open onClose={() => answerCategoryLanguage(false)} maxWidth="sm" fullWidth aria-labelledby="catlang-title">
            <DialogTitle id="catlang-title">{t('Rename the category folders?')}</DialogTitle>
            <DialogContent>
              <Typography variant="body1" sx={{ mb: 3 }}>
                {t('The app language is now {language}. Rename the category folders in your download folder to match? Downloads in them move along.', { language: languageName(p.to) })}
              </Typography>
              <List dense disablePadding sx={{ maxHeight: 180, overflowY: 'auto' }}>
                {p.folders.map(([a, b]) => (
                  <ListItem key={a} disableGutters sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5, gap: 1.5 }}>
                    <Typography component="span" variant="inherit" color="text.secondary" noWrap>
                      {a}
                    </Typography>
                    <span aria-hidden>→</span>
                    <Typography component="span" variant="inherit" noWrap>
                      {b}
                    </Typography>
                  </ListItem>
                ))}
              </List>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => answerCategoryLanguage(false)}>{t('Keep current names')}</Button>
              <Button variant="contained" onClick={() => answerCategoryLanguage(true)}>
                {t('Rename folders')}
              </Button>
            </DialogActions>
          </Dialog>
        );
        break;
    }
  }

  return (
    <>
      {dialog}
      <ExtensionSetupDialog open={setup} onClose={() => setSetup(false)} />
      <GrabbedCard />
    </>
  );
}

export function AddDialog({ request, open, onClose }: { request: AddRequest | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="add-title">
      <DialogTitle id="add-title">{t('New Task')}</DialogTitle>
      <DialogContent sx={{ pt: '12px !important', pb: 0 }}>
        <Flex>
          {open && (
            <AddForm
              key={`${request?.url ?? ''}|${request?.torrentFile ?? ''}`}
              initial={request}
              onCancel={onClose}
              onDone={(_, n) => {
                toast('success', n > 1 ? t('{n} downloads added', { n }) : t('Download added'));
                onClose();
              }}
            />
          )}
        </Flex>
      </DialogContent>
    </Dialog>
  );
}
