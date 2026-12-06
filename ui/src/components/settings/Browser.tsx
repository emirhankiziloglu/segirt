// Owner: settings-network agent. Sections: browser (bridge, extension install, approved browsers).
import { useEffect, useState } from 'react';
import { Button, Typography } from '@mui/material';
import { FolderOpen, Puzzle } from 'lucide-react';
import type { Browser } from '../../types';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, run, toast, useApp } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberField, Row, Section, Toggle, useSettings } from './kit';

export function BrowserSettings() {
  const s = useSettings();
  const bridge = useApp((x) => x.bridge);
  const [browsers, setBrowsers] = useState<Browser[]>([]);
  useEffect(() => {
    api.browserList().then(setBrowsers).catch(() => setBrowsers([]));
    if (s && !s.extensionSetupDone) patchSettings({ extensionSetupDone: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;

  async function setup(b: Browser) {
    const folder = await run(() => api.setupExtension(b.id));
    if (folder) toast('info', t('Turn on developer mode, choose “Load unpacked” and select: {folder}', { folder }));
  }
  async function showFolder(firefox: boolean) {
    const dir = await run(() => api.extensionDir(firefox));
    if (dir) run(() => api.openPath(dir));
  }

  return (
    <>
      <Section title={t('Browser bridge')} description={t('The Segirt extension sends downloads to the app on this computer only (127.0.0.1). A browser must be approved once before it can send anything.')}>
        <Row label={t('Status')}>
          <Typography variant="body2" sx={{ color: bridge?.running ? 'success.main' : 'warning.main', fontWeight: 600 }}>
            {bridge?.running ? t('On, port {port}', { port: bridge.port }) : bridge?.error ?? t('Off')}
          </Typography>
        </Row>
        <Toggle k="bridgeEnabled" label={t('Accept downloads from browsers')} />
        <Row label={t('Port')} help={t('Change it in the extension too.')} htmlFor="set-bridgePort">
          <NumberField k="bridgePort" min={1024} max={65535} width={120} />
        </Row>
        <Toggle k="confirmBrowserDownloads" label={t('Ask before starting a download from the browser')} />
        <Toggle k="bridgeRequirePairing" label={t('Browsers must be approved')} help={t('Recommended. Without it any extension on this computer can add downloads.')} />
      </Section>
      <Section title={t('Install the extension')} description={t('Chrome and Edge: open the extensions page, turn on developer mode and load the unpacked folder. Firefox: load it as a temporary add-on from about:debugging; Mozilla has to sign it before it can stay installed.')}>
        {browsers.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            {t('No supported browser was found.')}
          </Typography>
        )}
        {browsers.map((b) => (
          <Row key={b.id} label={b.name} help={b.engine === 'firefox' ? t('Temporary add-on until Mozilla signs it') : t('Unpacked extension')}>
            <Button variant="outlined" startIcon={<Puzzle size={16} />} onClick={() => setup(b)}>
              {t('Open the extensions page')}
            </Button>
          </Row>
        ))}
        <Flex direction="row" spacing={2} sx={{ mt: 3 }}>
          <Button variant="text" startIcon={<FolderOpen size={16} />} onClick={() => showFolder(false)}>
            {t('Chrome / Edge folder')}
          </Button>
          <Button variant="text" startIcon={<FolderOpen size={16} />} onClick={() => showFolder(true)}>
            {t('Firefox folder')}
          </Button>
        </Flex>
      </Section>
      <Section title={t('Approved browsers')}>
        {s.trustedExtensions.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('None yet. Segirt asks when a browser connects for the first time.')}
          </Typography>
        ) : (
          s.trustedExtensions.map((o) => (
            <Row key={o} label={o}>
              <Button variant="text" color="error" onClick={() => run(() => api.removeExtension(o), t('Removed'))}>
                {t('Remove')}
              </Button>
            </Row>
          ))
        )}
      </Section>
    </>
  );
}
