import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Select,
  TextField,
  Typography
} from '@mui/material';
import { File, Folder, FolderOpen, Magnet } from 'lucide-react';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { toast, useApp } from '../../lib/store';
import { Field } from '../common';
import { Flex } from '../Flex';

const PIECES: [number, string][] = [
  [0, 'Automatic'],
  [256, '256 KiB'],
  [512, '512 KiB'],
  [1024, '1 MiB'],
  [2048, '2 MiB'],
  [4096, '4 MiB'],
  [8192, '8 MiB'],
  [16384, '16 MiB']
];

const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'torrent';

/** Builds a .torrent from a file or folder. The lead mounts this once and opens it from the sidebar or the command palette. */
export function CreateTorrentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const [source, setSource] = useState('');
  const [trackers, setTrackers] = useState('');
  const [piece, setPiece] = useState(0);
  const [saveTo, setSaveTo] = useState('');
  const [seed, setSeed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSource('');
    setSaveTo('');
    setError(null);
    setTrackers((settings?.extraTrackers ?? []).join('\n'));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (folder: boolean) => {
    const res = await openDialog({ directory: folder, multiple: false }).catch(() => null);
    if (typeof res === 'string') {
      setSource(res);
      if (!saveTo) {
        const dir = (settings?.downloadDir ?? '').replace(/[\\/]+$/, '');
        setSaveTo(`${dir}\\${baseName(res)}.torrent`);
      }
    }
  };

  const pickSave = async () => {
    const res = await saveDialog({ defaultPath: saveTo || `${baseName(source)}.torrent`, filters: [{ name: 'Torrent', extensions: ['torrent'] }] }).catch(() => null);
    if (res) setSaveTo(res);
  };

  const create = async () => {
    if (!source || !saveTo) return;
    setBusy(true);
    setError(null);
    try {
      await api.createTorrent(source, trackers.split('\n'), piece || null, saveTo, seed);
      toast('success', seed ? t('Torrent created and seeding') : t('Torrent created'));
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="ct-title">
      <DialogTitle id="ct-title">{t('Create torrent')}</DialogTitle>
      <DialogContent>
        <Flex spacing={4} sx={{ pt: 1 }}>
          <Field label={t('File or folder to share')}>
            <Flex direction="row" spacing={2}>
              <TextField fullWidth value={source} onChange={(e) => setSource(e.target.value)} />
              <Button variant="outlined" startIcon={<File size={16} />} onClick={() => pick(false)}>
                {t('File')}
              </Button>
              <Button variant="outlined" startIcon={<Folder size={16} />} onClick={() => pick(true)}>
                {t('Folder')}
              </Button>
            </Flex>
          </Field>
          <Field label={t('Trackers (one per line)')}>
            <TextField multiline minRows={3} maxRows={6} value={trackers} onChange={(e) => setTrackers(e.target.value)} placeholder="udp://tracker.opentrackr.org:1337/announce" />
          </Field>
          <Flex direction="row" spacing={3} alignItems="flex-start">
            <Box sx={{ width: 170, flexShrink: 0 }}>
              <Field label={t('Piece size')}>
                <Select value={piece} onChange={(e) => setPiece(Number(e.target.value))}>
                  {PIECES.map(([v, l]) => (
                    <MenuItem key={v} value={v}>
                      {t(l)}
                    </MenuItem>
                  ))}
                </Select>
              </Field>
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Field label={t('Save .torrent as')}>
                <Flex direction="row" spacing={2}>
                  <TextField fullWidth value={saveTo} onChange={(e) => setSaveTo(e.target.value)} />
                  <Button variant="outlined" aria-label={t('Save .torrent as')} onClick={pickSave} sx={{ minWidth: 44, px: 0 }}>
                    <FolderOpen size={16} />
                  </Button>
                </Flex>
              </Field>
            </Box>
          </Flex>
          <FormControlLabel control={<Checkbox checked={seed} onChange={(e) => setSeed(e.target.checked)} />} label={t('Start seeding right away')} />
          {error && (
            <Typography variant="body2" color="error" sx={{ overflowWrap: 'anywhere' }}>
              {error}
            </Typography>
          )}
        </Flex>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button variant="contained" startIcon={<Magnet size={16} />} disabled={busy || !source || !saveTo} onClick={create}>
          {busy ? t('Hashing files…') : t('Create torrent')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
