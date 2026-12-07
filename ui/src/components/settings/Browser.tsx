// Owner: settings-network agent. Sections: browser (bridge, download window, extension install, approved browsers).
import { useEffect, useState } from 'react';
import { Box, Button, Switch, Typography } from '@mui/material';
import { ask } from '@tauri-apps/plugin-dialog';
import { FolderOpen, Globe, Puzzle, Trash2 } from 'lucide-react';
import type { Browser } from '../../types';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, run, saveSettings, toast, useApp } from '../../lib/store';
import { Flex } from '../Flex';
import { MoreOptions, NumberField, Row, Section, SelectKey, Toggle, useSettings } from './kit';

/** Which browser family an approved extension origin belongs to. */
function extensionBrowser(origin: string) {
  if (origin.startsWith('moz-extension://')) return 'Firefox';
  if (origin.startsWith('safari-web-extension://')) return 'Safari';
  return 'Chrome / Edge / Brave / Opera / Vivaldi';
}

export function BrowserSettings() {
  const s = useSettings();
  const bridge = useApp((x) => x.bridge);
  const [browsers, setBrowsers] = useState<Browser[] | null>(null);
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
  async function removeOne(origin: string) {
    const name = extensionBrowser(origin);
    const sure = await ask(t('Remove the Segirt extension from {name}? It removes itself within half a minute while the browser is open.', { name }), {
      title: t('Remove from browser'),
      kind: 'warning'
    });
    if (!sure) return;
    const next = await run(() => api.removeExtension(origin));
    if (next) {
      await saveSettings(next);
      toast('success', t('The extension removes itself from {name} within half a minute while the browser is open.', { name }));
    }
  }
  async function removeEverywhere() {
    const sure = await ask(
      t('Remove the Segirt extension from every browser and forget all connections? Segirt also stops registering itself with your browsers. You can install it again at any time.'),
      { title: t('Remove completely'), kind: 'warning' }
    );
    if (!sure) return;
    const next = await run(() => api.removeExtensionEverywhere());
    if (next) {
      await saveSettings({ ...next, trustedExtensions: [], extensionSetupDone: false });
      toast('success', t('The extension removes itself from every open browser within half a minute.'));
    }
  }

  return (
    <>
      <Section title={t('Browser bridge')} description={t('The Segirt extension sends downloads to the app on this computer only (127.0.0.1). A browser must be approved once before it can send anything.')}>
        <Row label={t('Status')}>
          <Flex direction="row" alignItems="center" spacing={2}>
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: bridge?.running ? 'success.main' : 'error.main' }} />
            <Typography variant="body2" sx={{ color: bridge?.running ? 'success.main' : 'warning.main', fontWeight: 600 }}>
              {bridge?.running ? t('Listening on {address}', { address: `127.0.0.1:${bridge.port}` }) : bridge?.error ?? t('Not running')}
            </Typography>
          </Flex>
        </Row>
        <Toggle k="bridgeEnabled" label={t('Enable the browser extension bridge')} help={t('A local-only endpoint (127.0.0.1) the Segirt extension uses to send downloads.')} />
        <MoreOptions inside>
        <Row label={t('Bridge port')} help={t('Must match the port set in the extension (default 6871).')} htmlFor="set-bridgePort">
          <NumberField k="bridgePort" min={1024} max={65535} width={120} />
        </Row>
        <Toggle k="bridgeRequirePairing" label={t('Browsers must be approved')} help={t('Recommended. Without it any extension on this computer can add downloads.')} />
        <Toggle
          k="clickNLoad"
          label={t("Click'n'Load for link-protection sites")}
          help={t(
            "Off by default; while it is off, Segirt keeps no port open for it. Link-protection sites (filecrypt, keeplinks, linkcrypt and others) have a Click'n'Load button that sends their links to a download manager. Their links then open here for review, together with the archive passwords. If such a page shows a CAPTCHA, solve it in the browser first; Segirt never solves CAPTCHAs by itself."
          )}
        />
        <Toggle
          k="clickNLoadKnownOnly"
          label={t('Only from known link-protection sites')}
          help={t("Click'n'Load links are accepted only from known link-protection sites, not from any web page.")}
          disabled={!s.clickNLoad}
        />
        </MoreOptions>
      </Section>

      <Section title={t('Download window')}>
        <Row label={t('Look of the download windows')} help={t('“Like my browser” gives the start, progress and finished windows the look of the browser the download came from (Chrome, Edge, Firefox, Brave, Opera or Opera GX), or of Windows’ default browser.')} htmlFor="set-windowStyle">
          <SelectKey
            k="windowStyle"
            options={[
              { value: 'browser', label: t('Like my browser') },
              { value: 'segirt', label: t('Segirt') }
            ]}
          />
        </Row>
        <Toggle
          k="progressWindow"
          label={t('Show a progress window for each browser download')}
          help={t(
            'On by default. Downloads the browser extension sends start right away and a small window shows their progress, speed and details, with a speed limiter and what to do when they finish. With Ask before every download on, that window asks first.'
          )}
        />
        <Toggle
          k="confirmBrowserDownloads"
          label={t('Ask before every download')}
          help={t(
            'On by default. Every download the browser extension sends opens its own small window, separate from the main window, where you can change the folder, the file name, the quality or the SHA-256. The download then starts in that window with its progress and details, and also appears in the main list.'
          )}
        />
        <MoreOptions inside>
        <Toggle
          k="siteOptions"
          label={t('Show only the options the site needs')}
          help={t(
            'On by default. On sites that only have sound, such as SoundCloud or Bandcamp, the extension menu and the new download window show only the audio formats, without video qualities or video formats.'
          )}
        />
        <Toggle
          k="fullscreenVideoButton"
          label={t('Show the download icon in fullscreen videos')}
          help={t('On by default. When a video plays in fullscreen, the browser extension shows a small download icon in the top-left corner. Its × button hides it on that page only; turn this off to hide it everywhere.')}
        />
        <Row
          label={t('Remember the folder I choose')}
          help={
            <>
              {t('The new download window opens with the folder you saved to last time. Turn this off to forget it and use the default download folder again.')}
              {s.rememberDir && s.rememberedDir && (
                <Flex direction="row" alignItems="center" spacing={2} sx={{ mt: 1, minWidth: 0 }}>
                  <FolderOpen size={14} style={{ flexShrink: 0 }} />
                  <Typography variant="caption" noWrap title={s.rememberedDir} sx={{ minWidth: 0 }}>
                    {s.rememberedDir}
                  </Typography>
                  <Button variant="text" size="small" onClick={() => patchSettings({ rememberedDir: '' })}>
                    {t('Forget')}
                  </Button>
                </Flex>
              )}
            </>
          }
          htmlFor="set-rememberDir"
        >
          <RememberDirSwitch />
        </Row>
        <Row
          label={t('Remember what to do when a download finishes')}
          help={t('The choices on the When finished tab of the download window are kept for the next downloads.')}
          htmlFor="set-askRememberFinish"
        >
          <RememberFinishSwitch />
        </Row>
        <Toggle k="askOpenFile" label={t('Open the file when this download finishes')} disabled={!s.askRememberFinish} />
        <Toggle k="askOpenFolder" label={t('Open its folder when this download finishes')} disabled={!s.askRememberFinish} />
        <Toggle k="askCloseWindow" label={t('Close this window when this download finishes')} disabled={!s.askRememberFinish} />
        </MoreOptions>
      </Section>

      <Section title={t('Install the extension')} description={t('Chrome and Edge: open the extensions page, turn on developer mode and load the unpacked folder. Firefox: load it as a temporary add-on from about:debugging; Mozilla has to sign it before it can stay installed.')}>
        {browsers === null && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            {t('Looking for browsers…')}
          </Typography>
        )}
        {browsers?.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            {t('No supported browser was found.')}
          </Typography>
        )}
        {browsers?.map((b) => (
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

      <Section
        title={t('Connected extensions')}
        action={
          <Button variant="outlined" color="error" startIcon={<Trash2 size={16} />} onClick={removeEverywhere}>
            {t('Remove completely')}
          </Button>
        }
      >
        {s.trustedExtensions.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('None yet. Segirt asks when a browser connects for the first time.')}
          </Typography>
        ) : (
          s.trustedExtensions.map((o) => (
            <Row key={o} label={extensionBrowser(o)} help={<Box component="span" title={o} sx={{ fontFamily: 'ui-monospace, Consolas, monospace', wordBreak: 'break-all' }}>{o}</Box>}>
              <Button variant="text" color="error" startIcon={<Globe size={16} />} onClick={() => removeOne(o)}>
                {t('Remove from browser')}
              </Button>
            </Row>
          ))
        )}
      </Section>
    </>
  );
}

function RememberDirSwitch() {
  const s = useSettings();
  if (!s) return null;
  return (
    <Toggle2
      id="set-rememberDir"
      checked={s.rememberDir}
      label={t('Remember the folder I choose')}
      onChange={(v) => patchSettings({ rememberDir: v, ...(v ? {} : { rememberedDir: '' }) })}
    />
  );
}

function RememberFinishSwitch() {
  const s = useSettings();
  if (!s) return null;
  return (
    <Toggle2
      id="set-askRememberFinish"
      checked={s.askRememberFinish}
      label={t('Remember what to do when a download finishes')}
      onChange={(v) => patchSettings({ askRememberFinish: v, ...(v ? {} : { askOpenFile: false, askOpenFolder: false, askCloseWindow: false }) })}
    />
  );
}

function Toggle2({ id, checked, label, onChange }: { id: string; checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return <Switch id={id} checked={checked} onChange={(e) => onChange(e.target.checked)} slotProps={{ input: { 'aria-label': label } }} />;
}
