import { useEffect, useState } from 'react';
import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, List, ListItem, Typography } from '@mui/material';
import type { AddRequest, Pending } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { resolvePending, run, toast, useApp } from '../lib/store';
import { AddForm } from './AddForm';
import { Flex } from './Flex';

/** Handles requests the backend queues for the main window (app://pending). */
export function PendingHost({ onSetupBrowser, onAddRequest }: { onSetupBrowser: () => void; onAddRequest: (r: AddRequest) => void }) {
  const pending = useApp((s) => s.pending);
  const p = pending[0];
  useEffect(() => {
    if (!p) return;
    if (p.type === 'add') onAddRequest(p.request);
    else if (p.type === 'openTorrent') onAddRequest({ url: p.path, kind: 'torrent', torrentFile: p.path });
    else if (p.type === 'setupExtensions') onSetupBrowser();
    else return;
    resolvePending(p);
  }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const done = () => resolvePending(p);

  switch (p.type) {
    case 'add':
    case 'openTorrent':
    case 'setupExtensions':
      return null;
    case 'pair':
      return (
        <Dialog open onClose={done} maxWidth="xs" fullWidth aria-labelledby="pair-title">
          <DialogTitle id="pair-title">{t('Connect a browser?')}</DialogTitle>
          <DialogContent>
            <Typography variant="body1" sx={{ mb: 3 }}>
              {t('A browser extension asks to send downloads to Segirt.')}
            </Typography>
            <Typography variant="body2" color="text.secondary" className="selectable" sx={{ overflowWrap: 'anywhere' }}>
              {p.origin}
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => (run(() => api.approveExtension(p.origin, false)), done())}>{t('Refuse')}</Button>
            <Button variant="contained" autoFocus onClick={() => (run(() => api.approveExtension(p.origin, true), t('Browser connected')), done())}>
              {t('Allow')}
            </Button>
          </DialogActions>
        </Dialog>
      );
    case 'duplicate':
      return (
        <Dialog open onClose={done} maxWidth="sm" fullWidth aria-labelledby="dup-title">
          <DialogTitle id="dup-title">{t('Already in the list')}</DialogTitle>
          <DialogContent>
            <Typography variant="body1">{t('{name} is already in the list.', { name: p.existing.name })}</Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={done}>{t('Skip')}</Button>
            <Button variant="contained" onClick={() => (run(() => api.add({ ...p.request, allowDuplicate: true })), done())}>
              {t('Add anyway')}
            </Button>
          </DialogActions>
        </Dialog>
      );
    case 'batch':
      return <BatchDialog key={p.batch.pageUrl} p={p} onDone={done} />;
    case 'categoryLanguage':
      return (
        <Dialog open onClose={done} maxWidth="sm" fullWidth aria-labelledby="catlang-title">
          <DialogTitle id="catlang-title">{t('Rename the category folders?')}</DialogTitle>
          <DialogContent>
            <Typography variant="body1" sx={{ mb: 2 }}>
              {t('The folders can follow the new language. Files inside are moved with them.')}
            </Typography>
            {p.folders.map(([a, b]) => (
              <Typography key={a} variant="body2" color="text.secondary">
                {a} → {b}
              </Typography>
            ))}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => (run(() => api.applyCategoryLanguage(false)), done())}>{t('Keep the names')}</Button>
            <Button variant="contained" onClick={() => (run(() => api.applyCategoryLanguage(true)), done())}>
              {t('Rename')}
            </Button>
          </DialogActions>
        </Dialog>
      );
  }
}

function BatchDialog({ p, onDone }: { p: Extract<Pending, { type: 'batch' }>; onDone: () => void }) {
  const items = p.batch.items;
  const [picked, setPicked] = useState<Set<number>>(() => new Set(items.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  const toggle = (i: number) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  async function add() {
    setBusy(true);
    let n = 0;
    for (const i of picked) {
      const it = items[i];
      const ok = await run(() =>
        api.add({
          url: it.url,
          kind: it.kind,
          filename: it.filename ?? null,
          referrer: it.referrer ?? p.batch.pageUrl,
          userAgent: p.batch.userAgent ?? null,
          cookies: p.batch.cookies,
          pageTitle: p.batch.pageTitle ?? null,
          thumbnail: it.thumbnail ?? null
        })
      );
      if (ok) n++;
    }
    setBusy(false);
    toast('success', t('{n} downloads added', { n }));
    onDone();
  }
  return (
    <Dialog open onClose={onDone} maxWidth="sm" fullWidth aria-labelledby="batch-title">
      <DialogTitle id="batch-title">{t('Downloads on this page')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }} noWrap>
          {p.batch.pageTitle || p.batch.pageUrl}
        </Typography>
        <List dense sx={{ maxHeight: 360, overflowY: 'auto' }}>
          {items.map((it, i) => (
            <ListItem key={i} disableGutters>
              <FormControlLabel
                sx={{ minWidth: 0, mr: 0 }}
                control={<Checkbox size="small" checked={picked.has(i)} onChange={() => toggle(i)} />}
                label={
                  <Typography variant="body2" noWrap title={it.url}>
                    {it.name || it.filename || it.url}
                  </Typography>
                }
              />
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onDone}>{t('Cancel')}</Button>
        <Button variant="contained" disabled={!picked.size || busy} onClick={add}>
          {t('Add {n}', { n: picked.size })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function AddDialog({ request, open, onClose }: { request: AddRequest | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="add-title">
      <DialogTitle id="add-title">{t('Add link')}</DialogTitle>
      <DialogContent sx={{ pt: '12px !important' }}>
        <Flex>
          {open && (
            <AddForm
              key={request?.url ?? 'new'}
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
