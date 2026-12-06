// Owner: settings-torrent-media agent. Section: remote (web remote control).
import { useEffect, useState } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import { Copy, Eye, EyeOff, QrCode, RefreshCw, SquareArrowOutUpRight } from 'lucide-react';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, toast } from '../../lib/store';
import { Flex } from '../Flex';
import { StatusBadge } from '../common';
import { NumberField, Row, Section, TextSetting, Toggle, useSettings } from './kit';

type RemoteStatus = { running: boolean; port: number; addresses: string[]; error: string | null };

async function copyText(text: string) {
  await navigator.clipboard.writeText(text).catch(() => {});
  toast('success', t('Copied'));
}

/** The QR code comes as SVG markup from our own backend. It is shown as an image (data URI), never injected into the page, so it cannot run script. */
function QrImage({ svg }: { svg: string }) {
  return <Box component="img" alt={t('QR code')} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} sx={{ width: 180, height: 180, borderRadius: 1.5, bgcolor: '#fff', flexShrink: 0 }} />;
}

export function RemoteSettings() {
  const s = useSettings();
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [qr, setQr] = useState<{ address: string; svg: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api
        .remoteStatus()
        .then((r) => alive && setStatus(r))
        .catch(() => {});
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!s) return null;

  async function toggleQr(address: string) {
    if (qr?.address === address) return setQr(null);
    try {
      setQr({ address, svg: await api.qrSvg(address) });
    } catch (e) {
      toast('error', errorText(e));
    }
  }
  async function newPassword() {
    try {
      await patchSettings({ remotePassword: await api.remoteNewPassword() });
      setShowPassword(true);
    } catch (e) {
      toast('error', errorText(e));
    }
  }

  const tooShort = s.remoteEnabled && s.remotePassword.trim().length < 8;

  return (
    <>
      <Section title={t('Remote control')} description={t('Control Segirt from your phone, a tablet or another computer: see the downloads with their speed, add links, pause, resume, remove and change the speed limit in a web browser. Nothing needs to be installed on the other device.')}>
        <Toggle k="remoteEnabled" label={t('Turn on remote control')} help={t('Off by default.')} />
        <Row label={t('Password')} help={tooShort ? undefined : t('At least 8 characters. Anyone who knows it can control your downloads, so use a long one.')}>
          <Flex direction="row" spacing={2} alignItems="center">
            <TextSetting value={s.remotePassword} password={!showPassword} mono width={240} ariaLabel={t('Password')} onCommit={(v) => patchSettings({ remotePassword: v })} />
            <Tooltip title={showPassword ? t('Hide') : t('Show')}>
              <IconButton aria-label={showPassword ? t('Hide') : t('Show')} onClick={() => setShowPassword((v) => !v)}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </IconButton>
            </Tooltip>
            <Button variant="outlined" startIcon={<RefreshCw size={16} />} onClick={newPassword}>
              {t('Create one')}
            </Button>
            <Button variant="outlined" startIcon={<Copy size={16} />} disabled={!s.remotePassword} onClick={() => copyText(s.remotePassword)}>
              {t('Copy')}
            </Button>
          </Flex>
        </Row>
        {tooShort && (
          <Typography variant="body2" sx={(th) => ({ color: th.vars.palette.error.main, pb: 2 })}>
            {t('The password needs at least 8 characters; until then remote control stays off.')}
          </Typography>
        )}
        <Row label={t('Port')} htmlFor="set-remotePort">
          <NumberField k="remotePort" min={1024} max={65535} width={120} />
        </Row>
        <Toggle k="remoteLan" label={t('Allow other devices on my network')} help={t('Off by default, so only this computer can open it. Turn it on to use your phone on the same Wi-Fi. Windows may ask once whether Segirt may accept connections. Do not open this port on your router.')} />
      </Section>

      <Section title={t('What the remote control may do')}>
        <Toggle k="remoteAllowAdd" label={t('Add downloads')} help={t('On by default. Links pasted on the other device are added here.')} />
        <Toggle k="remoteAllowDelete" label={t('Remove downloads and delete their files')} help={t('Off by default.')} />
      </Section>

      <Section title={t('Status')}>
        {status?.running ? (
          <>
            <Flex direction="row" spacing={3} alignItems="center" sx={{ mb: 2 }}>
              <StatusBadge tone="success" label={t('On, port {port}', { port: status.port })} />
              <Typography variant="body2" color="text.secondary">
                {t('Running. Open one of these addresses in a browser:')}
              </Typography>
            </Flex>
            {status.addresses.map((address) => (
              <Box key={address} sx={(th) => ({ py: 2, '& + &': { borderTop: `1px solid ${th.vars.palette.line.main}` } })}>
                <Flex direction="row" spacing={2} alignItems="center">
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 0, userSelect: 'text', fontFamily: 'ui-monospace, Consolas, monospace' }}>
                    {address}
                  </Typography>
                  <Button variant="outlined" startIcon={<SquareArrowOutUpRight size={16} />} onClick={() => api.openUrl(address)}>
                    {t('Open')}
                  </Button>
                  <Button variant="outlined" startIcon={<Copy size={16} />} onClick={() => copyText(address)}>
                    {t('Copy')}
                  </Button>
                  <Button variant={qr?.address === address ? 'contained' : 'outlined'} startIcon={<QrCode size={16} />} onClick={() => toggleQr(address)}>
                    {t('QR code')}
                  </Button>
                </Flex>
                {qr?.address === address && (
                  <Flex direction="row" spacing={3} alignItems="center" sx={{ mt: 3 }}>
                    <QrImage svg={qr.svg} />
                    <Typography variant="body2" color="text.secondary">
                      {t('Scan it with the phone camera to open the remote control. The phone has to be on the same network.')}
                    </Typography>
                  </Flex>
                )}
              </Box>
            ))}
          </>
        ) : status?.error ? (
          <Typography variant="body2" sx={(th) => ({ color: th.vars.palette.error.main })}>
            {status.error}
          </Typography>
        ) : (
          <StatusBadge tone="neutral" label={t('Off.')} />
        )}
        <Box component="ul" sx={{ m: 0, mt: 4, pl: 5, color: 'text.secondary', typography: 'body2', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <li>{t('After 5 wrong passwords a device has to wait 10 minutes.')}</li>
          <li>{t('The connection is not encrypted, so use it only on networks you trust, such as your home Wi-Fi.')}</li>
          <li>{t('Saving a new password logs out every device.')}</li>
        </Box>
      </Section>
    </>
  );
}
