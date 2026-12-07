// Send a finished download to a phone: a QR code for a short-lived link on the local network.
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { api, errorText, type PhoneShare } from '../../lib/api';
import { t } from '../../lib/i18n';
import { bytes, duration } from '../../lib/format';
import { copyText, dialogs } from './lib';

export function sendToPhone(id: string) {
  dialogs.set({ phoneFor: id });
}

export function PhoneShareDialog() {
  const id = dialogs.use((s) => s.phoneFor);
  const [share, setShare] = useState<PhoneShare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!id) return;
    let live = true;
    setShare(null);
    setError(null);
    api
      .shareToPhone(id)
      .then((s) => live && setShare(s))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    if (!share) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [share]);

  const left = share ? Math.max(0, Math.round((share.expiresAt - now) / 1000)) : 0;
  const close = () => dialogs.set({ phoneFor: null });
  const stop = () => {
    void api.stopPhoneShare();
    close();
  };

  return (
    <Dialog open={!!id} onClose={close} maxWidth="xs" fullWidth>
      <DialogTitle>{t('Send to phone')}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error">{error}</Alert>}
        {!error && !share && <Typography color="text.secondary">{t('Preparing the link…')}</Typography>}
        {share && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {t('Scan the code with the phone camera. The phone has to be on the same Wi-Fi as this computer.')}
            </Typography>
            <Box
              role="img"
              aria-label={t('QR code for the download link')}
              sx={{ mx: 'auto', width: 220, height: 220, p: 2, bgcolor: '#fff', borderRadius: 2, '& svg': { width: '100%', height: '100%', display: 'block' } }}
              dangerouslySetInnerHTML={{ __html: share.qr }}
            />
            <Typography variant="subtitle2" noWrap title={share.name} sx={{ mt: 3, textAlign: 'center' }}>
              {share.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p" className="tabular-nums" sx={{ textAlign: 'center' }}>
              {bytes(share.size)} · {left > 0 ? t('Link works for {time}', { time: duration(left) }) : t('The link has expired')}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 2 }}>
              {t('Only this file can be opened through the link, and only from your local network. Windows may ask once whether Segirt may use the network.')}
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {share && (
          <Button onClick={() => copyText(share.url, t('Link copied'))} sx={{ mr: 'auto' }}>
            {t('Copy link')}
          </Button>
        )}
        {share ? (
          <>
            <Button onClick={stop}>{t('Stop sharing')}</Button>
            <Button variant="contained" onClick={close}>
              {t('Done')}
            </Button>
          </>
        ) : (
          <Button onClick={close}>{t('Close')}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
