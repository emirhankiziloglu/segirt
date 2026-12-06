import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import { Clapperboard, FolderOpen, Play } from 'lucide-react';
import type { PlaybackRequest, PlaybackView } from '../../../types';
import { api, errorText } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { bytes } from '../../../lib/format';
import { toast } from '../../../lib/store';
import { Flex } from '../../Flex';
import { SpinIcon } from '../rss/ui';

const DONE = ['choose', 'ready', 'failed', 'cancelled'];

/** "Watch in system player": starts a playback session and polls it, like upstream's store.watchTorrent. */
export function useWatch() {
  const [view, setView] = useState<PlaybackView | null>(null);
  const request = useRef<PlaybackRequest | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const current = useRef<PlaybackView | null>(null);
  current.current = view;

  const poll = useCallback((p: PlaybackView) => {
    clearTimeout(timer.current);
    if (DONE.includes(p.state)) return;
    timer.current = setTimeout(async () => {
      const next = await api.playbackStatus(p.id).catch(() => null);
      if (!next || current.current?.id !== p.id) return;
      current.current = next;
      setView(next);
      poll(next);
    }, 700);
  }, []);

  const stop = useCallback((cancel = true) => {
    clearTimeout(timer.current);
    const p = current.current;
    if (cancel && p && !['ready', 'failed', 'cancelled'].includes(p.state)) api.playbackCancel(p.id).catch(() => {});
    if (cancel) {
      current.current = null;
      setView(null);
    }
  }, []);

  const start = useCallback(
    async (req: PlaybackRequest) => {
      stop(false);
      request.current = req;
      try {
        const p = await api.playbackStart(req);
        current.current = p;
        setView(p);
        poll(p);
      } catch (e) {
        toast('error', errorText(e));
      }
    },
    [poll, stop]
  );

  const choose = useCallback(
    async (file: number) => {
      if (!request.current) return;
      const old = current.current?.id;
      if (old) api.playbackCancel(old).catch(() => {});
      await start({ ...request.current, file });
    },
    [start]
  );

  useEffect(() => () => stop(true), [stop]);

  return { view, start, stop, choose };
}

export function WatchDialog({ view: p, onClose, onChoose }: { view: PlaybackView | null; onClose: () => void; onChoose: (file: number) => void }) {
  if (!p) return null;
  const busy = ['resolving', 'adding'].includes(p.state);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      toast('error', errorText(e));
    }
  };
  const step =
    p.state === 'resolving'
      ? t('Getting the torrent’s file list…')
      : p.state === 'adding'
        ? t('Preparing the file for playback…')
        : p.state === 'choose'
          ? t('This torrent has several videos. Choose one:')
          : p.state === 'ready'
            ? p.opened
              ? t('Opened in your media player.')
              : t('No app is set to open .m3u playlists. Show the playlist and open it with your player, for example VLC.')
            : p.state === 'cancelled'
              ? t('Cancelled.')
              : (p.error ?? '');
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="watch-title">
      <DialogTitle id="watch-title">{t('Watch in system player')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" noWrap title={p.title} sx={{ mb: 3 }}>
          {p.title || t('Torrent')}
        </Typography>
        <Flex direction="row" alignItems="flex-start" spacing={2}>
          {busy && <SpinIcon spinning size={15} />}
          <Typography variant="body2" color={p.state === 'failed' ? 'error' : 'text.primary'} sx={{ overflowWrap: 'anywhere' }}>
            {step}
          </Typography>
        </Flex>
        {p.state === 'choose' && (
          <List dense sx={(th) => ({ mt: 3, maxHeight: 260, overflow: 'auto', border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '10px', p: 0 })}>
            {p.files.map((f) => (
              <ListItemButton key={f.index} onClick={() => onChoose(f.index)} sx={{ gap: 2.5 }}>
                <Clapperboard size={15} />
                <ListItemText primary={f.name} slotProps={{ primary: { noWrap: true, title: f.name } }} />
                <Typography variant="caption" color="text.secondary">
                  {bytes(f.size)}
                </Typography>
              </ListItemButton>
            ))}
          </List>
        )}
        {(p.state === 'ready' || busy) && (
          <Box sx={{ mt: 3 }}>
            <Typography variant="caption" color="text.secondary">
              {t('The file downloads while it plays, so keep Segirt running. Your player decodes the video itself; if it cannot play the format, try another player.')}{' '}
              {p.reused && t('This torrent was already in your downloads, so that download is used.')}
            </Typography>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {p.state === 'ready' ? (
          <>
            <Button startIcon={<FolderOpen size={16} />} onClick={() => act(() => api.playbackReveal(p.id))}>
              {t('Show playlist')}
            </Button>
            <Button variant="contained" startIcon={<Play size={16} />} onClick={() => act(() => api.playbackOpen(p.id))}>
              {t('Open again')}
            </Button>
          </>
        ) : busy || p.state === 'choose' ? (
          <Button onClick={onClose}>{t('Cancel')}</Button>
        ) : (
          <Button onClick={onClose}>{t('Close')}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
