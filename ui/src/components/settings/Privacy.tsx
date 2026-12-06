// Owner: settings-app agent. Section: anonymity (Privacy): Tor, download history, fewer traces, stored cookies.
import { useState } from 'react';
import { Alert, Button, Typography } from '@mui/material';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, run, toast } from '../../lib/store';
import { Flex } from '../Flex';
import { Row, Section, TextKey, Toggle, useSettings } from './kit';

type Tone = 'success' | 'error' | 'info';

export function PrivacySettings() {
  const s = useSettings();
  const [tor, setTor] = useState<{ busy: boolean; text: string; tone: Tone }>({ busy: false, text: '', tone: 'info' });
  if (!s) return null;

  async function detect() {
    setTor({ busy: true, text: t('Looking for Tor…'), tone: 'info' });
    const found = await api.torDetect().catch(() => null);
    if (found) {
      await patchSettings({ torProxy: found });
      setTor({ busy: false, text: t('Tor found at {address}.', { address: found }), tone: 'success' });
    } else {
      setTor({ busy: false, text: t('Tor was not found. Start Tor Browser (port 9150) or the Tor service (port 9050) first.'), tone: 'error' });
    }
  }

  async function check() {
    setTor({ busy: true, text: t('Checking the connection through Tor…'), tone: 'info' });
    try {
      const r = await api.torCheck(s!.torProxy);
      setTor(
        r.isTor
          ? { busy: false, text: t('Connected through Tor. Sites see the address {ip}, not yours.', { ip: r.ip }), tone: 'success' }
          : { busy: false, text: t('This proxy is not Tor. Sites see {ip}.', { ip: r.ip }), tone: 'error' }
      );
    } catch (e) {
      setTor({ busy: false, text: errorText(e), tone: 'error' });
    }
  }

  async function clearCookies() {
    const n = await run(() => api.clearCookies());
    if (n !== undefined) toast('success', t('{count} cookie files removed', { count: n }));
  }

  return (
    <>
      <Section title={t('Tor')}>
        <Alert severity="info" icon={false} sx={{ mb: 2, alignItems: 'flex-start', '& p + p': { mt: 1 } }}>
          <Typography variant="body2" component="p">
            {t('Tor sends downloads through three relays around the world, so the site you download from sees a Tor address instead of yours, and your internet provider only sees that you use Tor, not what you download.')}
          </Typography>
          <Typography variant="body2" component="p">
            {t('Tor is slower than a direct connection, and some sites block it. Segirt does not include Tor: start Tor Browser or the Tor service, then turn this on.')}
          </Typography>
        </Alert>
        <Toggle
          k="torEnabled"
          label={t('Download through Tor')}
          help={t('Off by default. Links and videos are downloaded through Tor, including the name lookups, so nothing leaks around it. If Tor is not running, downloads stop instead of going out directly.')}
        />
        <Row label={t('Tor proxy')} htmlFor="set-torProxy">
          <TextKey k="torProxy" mono width={300} placeholder="socks5h://127.0.0.1:9050" />
        </Row>
        <Flex direction="row" alignItems="center" spacing={2} sx={{ pb: 2 }}>
          <Button variant="outlined" disabled={tor.busy} onClick={detect}>
            {t('Find Tor')}
          </Button>
          <Button variant="outlined" disabled={tor.busy} onClick={check}>
            {t('Test')}
          </Button>
        </Flex>
        {tor.text && (
          <Typography variant="body2" role="status" sx={{ color: tor.tone === 'success' ? 'success.main' : tor.tone === 'error' ? 'error.main' : 'text.secondary', pb: 2 }}>
            {tor.text}
          </Typography>
        )}
        <Toggle
          k="torBlockTorrents"
          label={t('Block torrents while Tor is on')}
          help={t('On by default and recommended. BitTorrent connects to other people directly and over UDP, which Tor cannot carry, so torrents would reveal your real address even with Tor on. The Tor Project asks people not to use BitTorrent over Tor.')}
        />
      </Section>

      <Section title={t('Download history')}>
        <Toggle k="historyEnabled" label={t('Remember finished downloads')} help={t('On by default. Finished downloads are kept in the download history, also after they are removed from the list.')} />
        <Toggle k="historyWarn" label={t('Warn about links downloaded before')} help={t('On by default. Adding a link that is already in the history asks before downloading it again.')} disabled={!s.historyEnabled} />
        <Toggle k="privacyClearHistoryOnExit" label={t('Clear the download history on exit')} help={t('The history is kept only while the app is open.')} disabled={!s.historyEnabled} />
      </Section>

      <Section title={t('Leave fewer traces')}>
        <Toggle
          k="privacyGpc"
          label={t('Ask sites not to track or sell your data')}
          help={t('Sends the Global Privacy Control (Sec-GPC) and Do Not Track signals with every download. Sites decide themselves whether to follow them.')}
        />
        <Toggle
          k="privacyHideNames"
          label={t('Hide file names in notifications')}
          help={t('Notices only say that a download started, finished or failed, without its name. Useful on shared or recorded screens.')}
        />
        <Toggle
          k="privacyNoReferrer"
          label={t('Do not send the page address (Referer)')}
          help={t('Sites are not told which page a download link came from. A few hosts need it and refuse the download without it.')}
        />
        <Toggle
          k="privacyClearFinishedOnExit"
          label={t('Remove finished downloads from the list on exit')}
          help={t('The list forgets completed downloads when Segirt closes. The files themselves stay where they are.')}
        />
        <Toggle
          k="privacyClearCookiesOnExit"
          label={t('Delete saved site cookies on exit')}
          help={t('Cookies that the browser extension handed over for protected downloads are deleted when Segirt closes.')}
        />
        <Toggle k="privacyForgetLinkgrabber" label={t('Do not remember LinkGrabber links')} help={t('Links collected in LinkGrabber are kept only while the app is open.')} />
      </Section>

      <Section title={t('Stored data')}>
        <Row label={t('Clear saved browser cookies')} help={t('Cookies that the browser extension handed over for protected downloads.')}>
          <Button variant="outlined" onClick={clearCookies}>
            {t('Clear saved browser cookies')}
          </Button>
        </Row>
      </Section>
    </>
  );
}
