import { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ShieldAlert } from 'lucide-react';
import type { Download } from '../types';
import { api, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { initSecondary, useApp } from '../lib/store';
import { Flex } from '../components/Flex';

const win = getCurrentWindow();
const close = () => win.close().catch(() => win.destroy());

/** Asks before Segirt runs a downloaded program. */
export function ConfirmWindow() {
  const [item, setItem] = useState<Download | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useApp((s) => s.langRev);

  useEffect(() => {
    (async () => {
      const id = await api.askConfirm().catch(() => null);
      const boot = id ? await api.bootstrap().catch(() => null) : null;
      const d = boot?.downloads.find((x) => x.id === id) ?? null;
      if (!boot || !d) return close();
      await initSecondary(boot.settings);
      setItem(d);
    })();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!item) return null;
  return (
    <Box sx={(t) => ({ height: '100vh', bgcolor: t.vars.palette.background.paper, p: 6 })}>
      <Flex spacing={4}>
        <Flex direction="row" spacing={3} alignItems="center">
          <Box sx={(t) => ({ color: t.vars.palette.status.pending.fg })}>
            <ShieldAlert size={28} />
          </Box>
          <Typography variant="h5" component="h1">
            {t('Run this program?')}
          </Typography>
        </Flex>
        <Typography variant="subtitle1" sx={{ overflowWrap: 'anywhere' }}>
          {item.name}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {item.url}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('Programs from the internet can harm your computer. Only run it if you trust where it came from.')}
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <Flex direction="row" spacing={2} justifyContent="flex-end">
          <Button variant="contained" autoFocus onClick={close}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.openFile(item.id, true);
                close();
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('Run')}
          </Button>
        </Flex>
      </Flex>
    </Box>
  );
}
