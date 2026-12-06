// Owner: settings-files agent. Section: security (level presets, safer downloads, certificates, stored data).
// Cloud scan keys and the app self-update keys of the upstream presets are left out (not available in Segirt).
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { ShieldCheck } from 'lucide-react';
import type { Settings } from '../../types';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, run, toast } from '../../lib/store';
import { Flex } from '../Flex';
import { ChoiceGrid } from './ChoiceGrid';
import { Row, Section, Toggle, useSettings } from './kit';

const SECURITY_KEYS = [
  'markDownloads',
  'skipTorrentPrograms',
  'checkSignatures',
  'checkRealType',
  'warnDisguisedNames',
  'askForPrograms',
  'askBeforeStartingPrograms',
  'bridgeRequirePairing',
  'tlsAcceptInvalidCerts',
  'blockInsecureRedirects',
  'blockInsecurePrograms',
  'blockPrivateLinks',
  'clickNLoad',
  'clickNLoadKnownOnly',
  'httpsOnly',
  'askBeforeOpeningFiles',
  'autoDetectSha256',
  'confirmBrowserDownloads',
  'privacyClearCookiesOnExit',
  'autoExtract'
] as const;
type SecurityKey = (typeof SECURITY_KEYS)[number];
type Values = Record<SecurityKey, boolean>;

const base: Values = {
  markDownloads: true,
  skipTorrentPrograms: true,
  checkSignatures: true,
  checkRealType: true,
  warnDisguisedNames: true,
  askForPrograms: false,
  askBeforeStartingPrograms: false,
  bridgeRequirePairing: true,
  tlsAcceptInvalidCerts: false,
  blockInsecureRedirects: false,
  blockInsecurePrograms: false,
  blockPrivateLinks: false,
  clickNLoad: true,
  clickNLoadKnownOnly: false,
  httpsOnly: false,
  askBeforeOpeningFiles: false,
  autoDetectSha256: true,
  confirmBrowserDownloads: false,
  privacyClearCookiesOnExit: false,
  autoExtract: true
};
const standard: Values = { ...base, askForPrograms: true, askBeforeStartingPrograms: true, blockInsecureRedirects: true, confirmBrowserDownloads: true };
const high: Values = { ...standard, blockInsecurePrograms: true, blockPrivateLinks: true, clickNLoadKnownOnly: true, privacyClearCookiesOnExit: true };
const strict: Values = { ...high, httpsOnly: true, askBeforeOpeningFiles: true, clickNLoad: false, autoExtract: false };

const EXTRA: Record<string, string> = {
  standard: 'Also asks before a download from the browser starts.',
  high: 'Also asks before a download from the browser starts, and removes saved browser cookies when the app closes.',
  strict: 'Also asks before a download from the browser starts, removes saved browser cookies when the app closes and does not unpack archives automatically.'
};

const LEVELS: { id: string; label: string; desc: string; values: Values }[] = [
  { id: 'basic', label: 'Basic', desc: 'Checks run quietly in the background and nothing asks for confirmation. Disguised programs and broken signatures are still marked.', values: base },
  { id: 'standard', label: 'Standard (recommended)', desc: 'The default. Asks before programs are downloaded from the browser or started, and stops secure links that redirect to unencrypted ones.', values: standard },
  { id: 'high', label: 'High', desc: "Standard, and also refuses programs from unencrypted links, refuses links to your local network from the browser and accepts Click'n'Load only from known link-protection sites.", values: high },
  { id: 'strict', label: 'Strict', desc: "High, and also refuses every unencrypted (http://) link, asks before any downloaded file opens and turns Click'n'Load off.", values: strict }
];

function levelOf(s: Settings): string {
  return LEVELS.find((l) => SECURITY_KEYS.every((k) => !!s[k] === l.values[k]))?.id ?? 'custom';
}

export function SecuritySettings() {
  const s = useSettings();
  const [smartscreen, setSmartscreen] = useState<'on' | 'off' | 'missing' | 'unsupported' | null>(null);
  useEffect(() => {
    api.smartscreenStatus().then(setSmartscreen).catch(() => setSmartscreen('unsupported'));
  }, []);
  if (!s) return null;
  const level = levelOf(s);
  const current = LEVELS.find((l) => l.id === level);
  const windows = navigator.userAgent.includes('Windows');
  const mac = navigator.userAgent.includes('Mac');
  const shield = mac ? 'Gatekeeper' : 'Windows SmartScreen';

  async function revoke(origin: string) {
    const next = await run(() => api.approveExtension(origin, false));
    if (next) patchSettings({ trustedExtensions: next.trustedExtensions });
  }
  async function clearCookies() {
    const n = await run(() => api.clearCookies());
    if (n !== undefined) toast('success', t('{count} cookie files removed', { count: n }));
  }

  return (
    <>
      <Section title={t('Security level')} description={t('Sets all the options below at once. Changing one of them yourself makes it Custom.')}>
        <ChoiceGrid
          label={t('Security level')}
          value={level}
          options={LEVELS.map((l) => ({ value: l.id, title: t(l.label), desc: '' }))}
          onChange={(id) => {
            const l = LEVELS.find((x) => x.id === id);
            if (l) patchSettings(l.values as Partial<Settings>);
          }}
        />
        <Box sx={(th) => ({ mt: 3, p: 3, maxWidth: 620, borderRadius: '10px', bgcolor: th.vars.palette.background.muted })}>
          <Typography variant="subtitle2">{current ? t(current.label) : t('Custom')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {current ? t(current.desc) + (EXTRA[current.id] ? ' ' + t(EXTRA[current.id]) : '') : t('Your own mix of the options below. Pick a level to go back to a ready-made set.')}
          </Typography>
        </Box>
      </Section>

      {smartscreen && smartscreen !== 'unsupported' && (
        <Section title={shield}>
          {smartscreen === 'missing' && <Alert severity="error" sx={{ mb: 2 }}>{t('{name} was not found on this system. It may have been removed from the Windows image (for example a modified ISO), so these options are turned off.', { name: shield })}</Alert>}
          {smartscreen === 'off' && <Alert severity="warning" sx={{ mb: 2 }}>{mac ? t('Gatekeeper is turned off on this Mac, so these options are turned off.') : t('SmartScreen is turned off (Windows Security › App & browser control › Reputation-based protection, or a group policy), so these options are turned off.')}</Alert>}
          {smartscreen === 'on' && (
            <Flex direction="row" spacing={1.5} alignItems="center" sx={{ color: 'success.main', mb: 1 }}>
              <ShieldCheck size={16} />
              <Typography variant="body2">{t('{name} is active.', { name: shield })}</Typography>
            </Flex>
          )}
          <Toggle
            k="markDownloads"
            disabled={smartscreen !== 'on'}
            label={mac ? t('Mark downloaded files for Gatekeeper') : t('Mark downloaded files for SmartScreen')}
            help={mac ? t('Adds the quarantine flag, so macOS checks apps and documents from the internet when they are opened.') : t('Adds the “downloaded from the internet” mark (Mark of the Web), so Windows SmartScreen and Office check the file when it is opened, like files downloaded with a browser.')}
          />
        </Section>
      )}

      <Section title={t('Safer downloads')}>
        <Toggle k="httpsOnly" label={t('Only allow encrypted (HTTPS) links')} help={t('Links that start with http:// are refused, because anyone on the network can read or swap what they download. Torrents are not affected.')} />
        <Toggle k="blockInsecurePrograms" label={t('Do not download programs from unencrypted links')} help={t('Programs and scripts (.exe, .msi, .bat, …) from links that start with http:// are refused, because they could be swapped on the way. Other files still download.')} />
        <Toggle k="blockPrivateLinks" label={t('Refuse links to your local network from the browser')} help={t("Links to addresses in your own network, such as 192.168.x.x, localhost or a router, are refused when the browser extension or Click'n'Load sends them. A web page cannot make Segirt reach devices at home this way. Links you add yourself still work.")} />
        <Toggle k="skipTorrentPrograms" label={t('Leave program files in torrents unticked')} help={t('On by default. When a torrent contains programs or scripts (.exe, .bat, .scr, …), they are not selected and a warning is shown. Fake videos and games often hide malware this way.')} />
        {windows && <Toggle k="checkSignatures" label={t('Check digital signatures of downloaded programs')} help={t('On by default. Programs are checked with Windows Authenticode: signed ones show their publisher, unsigned or broken ones get a warning in the list and before they start.')} />}
        <Toggle k="checkRealType" label={t('Check the real file type')} help={t('On by default. When a download is really a program although its name says otherwise, for example an .exe renamed to .pdf or .mp3, it is marked as a disguised program, you get an alert and it does not open without a warning.')} />
        <Toggle k="askForPrograms" label={t('Always ask before downloading programs from the browser')} help={t('On by default. Programs and scripts that the browser extension sends (.exe, .msi, .bat, …) open the small download window first, so nothing runnable is saved without you seeing it.')} />
        <Toggle k="warnDisguisedNames" label={t('Warn about disguised programs')} help={t('On by default. Files whose name hides that they are programs, such as “invoice.pdf.exe” or names with hidden right-to-left characters, are marked in the list and always ask before they start.')} />
      </Section>

      <Section title={t('Opening downloaded programs')}>
        <Toggle k="askBeforeStartingPrograms" label={t('Ask before starting downloaded programs')} help={t('On by default, so a program you downloaded never starts by accident. Double-clicking a program (.exe, .msi, scripts, installers) or pressing its open button first shows what SmartScreen knows about it. Other files open as usual.')} />
        <Toggle k="askBeforeOpeningFiles" label={t('Ask before opening any downloaded file')} help={t('Every downloaded file, not only programs, asks once before it opens. Documents and media can also carry harmful content.')} />
        <Toggle k="bridgeRequirePairing" label={t('Require approval for browser extensions')} help={t('Each browser extension must be approved once before it can add downloads. Web pages can never use the bridge.')} />
      </Section>

      <Section title={t('Trusted extensions')}>
        {s.trustedExtensions.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('None yet.')}
          </Typography>
        ) : (
          s.trustedExtensions.map((o) => (
            <Row key={o} label={<span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{o}</span>}>
              <Button variant="text" color="error" onClick={() => revoke(o)}>
                {t('Revoke')}
              </Button>
            </Row>
          ))
        )}
      </Section>

      <Section title={t('Certificates')}>
        <Toggle k="tlsAcceptInvalidCerts" label={t('Accept invalid TLS certificates')} help={t('Not recommended: allows downloads from servers with expired or self-signed certificates, which also allows tampering. SHA-256 verification still protects you.')} />
        {s.tlsAcceptInvalidCerts && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {t('While this is on, anyone on the network can swap a file before it reaches you.')}
          </Alert>
        )}
        <Toggle k="blockInsecureRedirects" label={t('Block redirects from HTTPS to HTTP')} help={t('Stops a download when a secure link redirects to an unencrypted address, where the file could be swapped on the way. Connections always use TLS 1.2 or newer.')} />
      </Section>

      <Section title={t('Stored data')}>
        <Toggle k="privacyClearCookiesOnExit" label={t('Delete saved site cookies on exit')} help={t('Cookies that the browser extension handed over for protected downloads are deleted when Segirt closes.')} />
        <Row label={t('Clear saved browser cookies')}>
          <Button variant="outlined" onClick={clearCookies}>
            {t('Clear saved browser cookies')}
          </Button>
        </Row>
      </Section>
    </>
  );
}
