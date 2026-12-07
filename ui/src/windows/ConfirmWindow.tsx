import { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ShieldAlert } from 'lucide-react';
import type { Download } from '../types';
import { api, errorText } from '../lib/api';
import { t, tc } from '../lib/i18n';
import { bytes, extension, hostOf } from '../lib/format';
import { initSecondary, useApp } from '../lib/store';
import { useWindowSkin } from './WindowFrame';
import { StatusBadge } from '../components/common';
import { Flex } from '../components/Flex';
import { PROGRAM_FILE_FULL, isDisguised, signatureView } from '../components/details/lib';

const win = getCurrentWindow();
const close = () => win.close().catch(() => win.destroy());

/** Asks before Segirt starts a downloaded program or opens a file that could be harmful. */
export function ConfirmWindow() {
  const [item, setItem] = useState<Download | null>(null);
  useWindowSkin(item?.browser);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const settings = useApp((s) => s.settings);
  useApp((s) => s.langRev);

  useEffect(() => {
    let stops: (() => void)[] = [];
    (async () => {
      const id = await api.askConfirm().catch(() => null);
      const boot = id ? await api.bootstrap().catch(() => null) : null;
      const d = boot?.downloads.find((x) => x.id === id) ?? null;
      if (!boot || !d) return close();
      await initSecondary(boot.settings);
      setItem(d);
      const pick = (e: { payload: Download[] }) => {
        const next = e.payload.find((x) => x.id === id);
        if (next) setItem(next);
      };
      stops = [await listen<Download[]>('downloads://changed', pick), await listen<Download[]>('downloads://patch', pick)];
    })();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => {
      stops.forEach((s) => s());
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!item) return null;

  const disguised = isDisguised(item, settings);
  const program = PROGRAM_FILE_FULL.test(item.name) || disguised;
  const sig = signatureView(item.signature);
  const danger = item.scanState === 'threat';

  async function confirm() {
    if (!item || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.openFile(item.id, true);
      close();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box sx={(th) => ({ height: '100vh', bgcolor: th.vars.palette.background.paper, p: 6, overflowY: 'auto' })} role="dialog" aria-modal="true" aria-label={program ? t('Start this program?') : t('Open this file?')}>
      <Flex spacing={4}>
        <Flex direction="row" spacing={3} alignItems="flex-start">
          <Box sx={(th) => ({ color: danger ? th.vars.palette.status.danger.fg : th.vars.palette.status.pending.fg, display: 'flex', mt: 0.5 })}>
            <ShieldAlert size={28} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h5" component="h1">
              {program ? t('Start this program?') : t('Open this file?')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {program
                ? t('{name} was downloaded from the internet. Start it only if you trust where it came from.', { name: item.name })
                : t('{name} was downloaded from the internet. Open it only if you trust where it came from.', { name: item.name })}
            </Typography>
          </Box>
        </Flex>

        <Flex direction="row" spacing={3} alignItems="center" sx={(th) => ({ p: 3, borderRadius: '12px', bgcolor: th.vars.palette.background.muted })}>
          <Box sx={(th) => ({ width: 36, height: 36, borderRadius: '10px', display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0, bgcolor: th.vars.palette.background.paper, color: th.vars.palette.text.secondary })}>
            {extension(item.name).slice(0, 4).toUpperCase()}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap title={item.name} sx={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>
              {item.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap component="div">
              {[item.total ? bytes(item.total) : null, hostOf(item.url)].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </Flex>

        {disguised && (
          <Alert severity="error" icon={false}>
            {t('The name of this file hides that it is a program, for example “invoice.pdf.exe”. This is a common trick of malware.')}
          </Alert>
        )}
        {sig && (
          <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
            <Typography variant="body2">{t('Digital signature')}</Typography>
            <StatusBadge tone={sig.valid ? 'success' : sig.tone === 'bad' ? 'danger' : 'pending'} label={sig.valid ? sig.text : t(sig.text)} />
          </Flex>
        )}
        {item.scanState === 'threat' && (
          <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
            <Typography variant="body2">{t('Antivirus')}</Typography>
            <StatusBadge tone="danger" label={t('Blocked by your antivirus')} />
          </Flex>
        )}
        {item.scanState === 'marked' && (
          <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
            <Typography variant="body2">SmartScreen</Typography>
            <StatusBadge tone="success" label={t('Checks the file when it starts')} />
          </Flex>
        )}

        {error && <Alert severity="error">{error}</Alert>}

        <Flex direction="row" spacing={2} justifyContent="flex-end">
          <Button variant={danger ? 'outlined' : 'text'} autoFocus onClick={close}>
            {t('Cancel')}
          </Button>
          <Button variant={danger ? 'text' : 'contained'} color={danger ? 'error' : 'primary'} disabled={busy} onClick={confirm}>
            {danger ? (program ? t('Start anyway') : t('Open anyway')) : program ? tc('button', 'Start') : t('Open')}
          </Button>
        </Flex>
      </Flex>
    </Box>
  );
}
