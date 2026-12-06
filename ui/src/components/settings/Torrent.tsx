// Owner: settings-torrent-media agent.
// Sections: torrent, trackers, seeding, torrent privacy, IP filters, queueing, watch folder.
import { useEffect, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { Check, Download, FolderOpen, Play, Plus, X } from 'lucide-react';
import type { FilterStatus, Settings, SessionStatus } from '../../types';
import { api, errorText } from '../../lib/api';
import { dateTime, speed } from '../../lib/format';
import { t } from '../../lib/i18n';
import { patchSettings, toast, useApp } from '../../lib/store';
import { Flex } from '../Flex';
import { StatusBadge } from '../common';
import { NumberField, Row, SelectKey, Section, TextKey, TextSetting, Toggle, pickFile, pickFolder, useSettings } from './kit';

/** A text path bound to one key, with a Browse button (and Clear when `clearable`). */
export function PathKey({ k, placeholder, clearable, file, width = 360 }: { k: keyof Settings; placeholder?: string; clearable?: boolean; file?: { name: string; extensions: string[] }[]; width?: number | string }) {
  const value = useApp((s) => String(s.settings?.[k] ?? ''));
  const set = (v: string) => patchSettings({ [k]: v } as Partial<Settings>);
  async function browse() {
    const picked = file ? await pickFile(file, value) : await pickFolder(value);
    if (picked) set(picked);
  }
  return (
    <Flex direction="row" spacing={2} alignItems="center">
      <TextSetting id={`set-${String(k)}`} value={value} onCommit={set} placeholder={placeholder} width={width} mono />
      <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={browse}>
        {t('Browse')}
      </Button>
      {clearable && value && (
        <Button variant="text" aria-label={t('Clear')} onClick={() => set('')} sx={{ minWidth: 0, px: 2 }}>
          <X size={16} />
        </Button>
      )}
    </Flex>
  );
}

function EngineStatus() {
  const enabled = useApp((s) => !!s.settings?.torrentEnabled);
  const [info, setInfo] = useState<{ status: SessionStatus; error: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.torrentSessionStatus().then(setInfo).catch(() => setInfo(null));
  useEffect(() => {
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setBusy(true);
    try {
      await api.startTorrentEngine();
      toast('success', t('Torrent engine started'));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBusy(false);
      load();
    }
  }

  const st = info?.status;
  const running = !!st?.running;
  return (
    <Row
      label={t('Status')}
      help={
        info?.error ? (
          <Box component="span" sx={(th) => ({ color: th.vars.palette.error.main })}>
            {info.error}
          </Box>
        ) : running && st ? (
          `${t('{count} peers', { count: st.peers })} · ↓ ${speed(st.downloadSpeed)} · ↑ ${speed(st.uploadSpeed)}${st.dhtNodes != null ? ` · ${t('{count} DHT nodes', { count: st.dhtNodes })}` : ''}`
        ) : undefined
      }
    >
      <Flex direction="row" spacing={3} alignItems="center">
        <StatusBadge tone={running ? 'success' : info?.error ? 'danger' : 'neutral'} label={running ? t('Running') : t('Idle')} />
        {!running && (
          <Button variant="outlined" startIcon={<Play size={16} />} disabled={busy} onClick={start}>
            {t('Start the engine')}
          </Button>
        )}
      </Flex>
    </Row>
  );
}

export function TorrentSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section title={t('Torrent')} description={t('Changing these restarts the torrent engine; running torrents continue where they left off.')}>
        <Toggle k="torrentEnabled" label={t('BitTorrent engine (librqbit)')} help={t('Unchecked components are not loaded at startup.')} />
        <EngineStatus />
      </Section>
      <Section title={t('Adding torrents')}>
        <Row label={t('Save torrents to')} help={t('Empty = the normal download folder. When the new download window still shows the normal folder, torrents go here instead.')} htmlFor="set-torrentDir">
          <PathKey k="torrentDir" placeholder={s.downloadDir} clearable />
        </Row>
        <Toggle k="torrentStartPaused" label={t('Add torrents paused')} help={t('New torrents wait in the list until you start them, or until the scheduler starts them.')} />
        <Toggle k="torrentSkipEnabled" label={t('Leave extra files unticked')} help={t('Samples, .nfo, .txt and similar files that come with many torrents are not selected in the new download window.')} />
        <Row label={t('Skip patterns')} help={t('Separate with commas. A word matches anywhere in the file name, an entry starting with a dot matches the end (.nfo).')} disabled={!s.torrentSkipEnabled} htmlFor="set-torrentSkipPatterns">
          <TextKey k="torrentSkipPatterns" mono width={320} disabled={!s.torrentSkipEnabled} />
        </Row>
      </Section>
      <Section title={t('Connection')}>
        <Row label={t('Incoming TCP / UDP listen port')} help={t('Default 22155. Pick a port between 49160 and 65534 or keep the default; avoid 6881–6889 which many ISPs throttle. If the port is busy a random one is used.')} htmlFor="set-torrentPort">
          <NumberField k="torrentPort" min={1} max={65535} width={130} />
        </Row>
        <Toggle k="torrentUpnp" label={t('UPnP port forwarding')} help={t('Opens the port on your router automatically.')} />
        <Toggle k="torrentUtp" label={t('uTP (µTP) transport')} help={t('UDP-based peer connections in addition to TCP.')} />
        <Toggle k="torrentDht" label={t('DHT (trackerless peers)')} />
        <Toggle k="torrentLsd" label={t('Local Service Discovery')} help={t('Finds peers on your local network.')} />
        <Row label={t('Maximum peers per torrent')} help={t('Default 500. More peers usually means faster downloads; lower it if your router struggles with many connections.')} htmlFor="set-torrentPeerLimit">
          <NumberField k="torrentPeerLimit" min={10} max={2000} width={120} />
        </Row>
      </Section>
    </>
  );
}

export function TrackersSettings() {
  const s = useSettings();
  if (!s) return null;

  async function addPublic() {
    try {
      const list = await api.publicTrackers();
      const merged = [...new Set([...(s?.extraTrackers ?? []), ...list])];
      await patchSettings({ extraTrackers: merged });
      toast('success', t('{count} public trackers added', { count: list.length }));
    } catch (e) {
      toast('error', errorText(e));
    }
  }

  return (
    <Section title={t('Trackers')}>
      <Row label={t('Extra trackers')} help={t('Announced for every torrent, one URL per line.')} htmlFor="extraTrackers" />
      <TextSetting
        id="extraTrackers"
        multiline
        rows={8}
        mono
        width="100%"
        value={s.extraTrackers.join('\n')}
        placeholder="udp://tracker.opentrackr.org:1337/announce"
        onCommit={(v) => patchSettings({ extraTrackers: v.split('\n').map((x) => x.trim()).filter(Boolean) })}
      />
      <Button variant="outlined" startIcon={<Plus size={16} />} onClick={addPublic} sx={{ mt: 3, mb: 2 }}>
        {t('Add public tracker list')}
      </Button>
      <Toggle k="torrentPublicTrackers" label={t('Add public trackers automatically')} help={t('On by default. Torrents and magnet links that are not private also announce to a list of well-known public trackers (refreshed once a day), so they find more peers and download faster. Private torrents are never changed.')} />
      <Toggle k="torrentScrape" label={t('Scrape trackers for seeds / leechers')} help={t('Shown in the Sources tab of each torrent.')} />
      <Toggle k="torrentDisableTrackers" label={t('Disable trackers (DHT/PEX only)')} />
    </Section>
  );
}

export function SeedingSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section title={t('Seeding')}>
        <Toggle k="seedAfterComplete" label={t('Keep seeding after a torrent completes')} />
        <Row label={t('Stop seeding at share ratio')} help={t('0 = seed until removed.')} htmlFor="set-seedRatio">
          <NumberField k="seedRatio" min={0} max={1000} step="decimal" width={120} />
        </Row>
        <Row label={t('Stop seeding after (minutes)')} help={t('0 = no time limit.')} htmlFor="set-seedTimeLimit">
          <NumberField k="seedTimeLimit" min={0} max={5256000} width={120} />
        </Row>
        <Row label={t('When a limit is reached')} htmlFor="set-seedLimitAction">
          <SelectKey
            k="seedLimitAction"
            width={280}
            options={[
              { value: 'pause', label: t('Pause the torrent') },
              { value: 'remove', label: t('Remove the torrent, keep the files') },
              { value: 'delete', label: t('Remove the torrent and its files') }
            ]}
          />
        </Row>
      </Section>
      <Section title={t('Limits')}>
        <Row label={t('Torrent download limit (KB/s)')} help={t('0 = unlimited.')} htmlFor="set-torrentDownloadLimit">
          <NumberField k="torrentDownloadLimit" min={0} max={10000000} width={160} />
        </Row>
        <Row label={t('Torrent upload limit (KB/s)')} help={t('0 = unlimited.')} htmlFor="set-torrentUploadLimit">
          <NumberField k="torrentUploadLimit" min={0} max={10000000} width={160} />
        </Row>
      </Section>
    </>
  );
}

export function TorrentPrivacySettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <Section title={t('Privacy')} description={t('Private torrents never use DHT or LSD. Combine with IP Filters to block known bad ranges.')}>
      <Row label={t('SOCKS5 proxy for peer connections')} help={t('socks5://[user:pass@]host:port — e.g. a VPN provider or Tor. All outgoing peer connections go through it.')} htmlFor="set-torrentProxy">
        <TextKey k="torrentProxy" mono width={320} placeholder="socks5://127.0.0.1:9050" />
      </Row>
      <Row label={t('Bind to network interface')} help={t('Only use this adapter (e.g. "tun0", "wg0", "utun3") so traffic stops if the VPN drops. Linux and macOS.')} htmlFor="set-torrentBindInterface">
        <TextKey k="torrentBindInterface" mono width={240} placeholder="wg0" />
      </Row>
      <Toggle k="torrentIpv4Only" label={t('IPv4 only')} />
      <Toggle k="torBlockTorrents" label={t('Block torrents while Tor is on')} help={t('On by default and recommended. BitTorrent connects to other people directly and over UDP, which Tor cannot carry, so torrents would reveal your real address even with Tor on. The Tor Project asks people not to use BitTorrent over Tor.')} />
      <Toggle k="torrentHideClient" label={t('Hide client name and version')} help={t('Peers see a generic client name instead of "Segirt x.y".')} />
      <Toggle k="torrentLsd" label={t('Local Service Discovery')} help={t('Turn off to stop announcing torrents on your LAN.')} />
      <Toggle k="torrentDht" label={t('DHT')} help={t('Turn off to only get peers from trackers.')} />
      <Toggle k="torrentUpnp" label={t('UPnP port forwarding')} />
    </Section>
  );
}

const IP_LISTS = [
  { url: 'https://github.com/Naunter/BT_BlockLists/raw/master/bt_blocklists.gz', name: 'BT BlockLists', desc: 'A combined list for BitTorrent: anti-P2P companies, bad peers and known spies. The most complete one, about 8 MB.' },
  { url: 'https://list.iblocklist.com/?list=ydxerpxkpcfqjaybcssw&fileformat=p2p&archiveformat=gz', name: 'iBlocklist Level 1', desc: 'Companies that watch file sharing (anti-P2P), from iBlocklist. About 4 MB.' },
  { url: 'https://list.iblocklist.com/?list=gyisgnzbhppbvsphucsw&fileformat=p2p&archiveformat=gz', name: 'iBlocklist Level 2', desc: 'General corporate and government ranges, from iBlocklist. Stricter: it can block some normal peers. About 1 MB.' },
  { url: 'https://www.spamhaus.org/drop/drop.txt', name: 'Spamhaus DROP', desc: 'Networks taken over by spammers and criminals. Small and safe to use.' }
];
const FILTER_FILES = [{ name: 'IP filter', extensions: ['dat', 'p2p', 'txt', 'gz', 'zip'] }];

export function IpFilterSettings() {
  const s = useSettings();
  const [status, setStatus] = useState<FilterStatus | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    api.ipFilterStatus().then(setStatus).catch(() => {});
  }, []);
  if (!s) return null;

  async function reload() {
    setLoading(true);
    try {
      const next = await api.reloadIpFilter();
      setStatus(next);
      if (next.error) toast('error', next.error);
      else toast('success', t('{count} IP ranges loaded', { count: next.rules }));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setLoading(false);
    }
  }
  async function useList(url: string) {
    const saved = await patchSettings({ ipFilterSource: url, ipFilterEnabled: true, ipFilterAllowMode: false });
    if (saved) await reload();
  }

  const loadButton = (
    <Button variant="outlined" startIcon={<Download size={16} />} disabled={loading} onClick={reload}>
      {t('Load Now')}
    </Button>
  );

  return (
    <>
      <Section title={t('IP Filters')} description={t('Supports DAT (eMule), P2P (PeerGuardian) and CIDR lists. Files can be local or URLs, plain, gzipped or zipped. URLs are downloaded again after the reload period.')}>
        <Toggle k="ipFilterEnabled" label={t('Enable')} />
        <Toggle k="ipFilterAllowMode" label={t('ALLOW these ranges (default is DENY)')} help={t('When on, only peers inside the listed ranges are allowed.')} />
        <Row label={t('Status')}>
          <Typography variant="body2" sx={(th) => ({ color: status?.error ? th.vars.palette.error.main : th.vars.palette.text.secondary })}>
            {status?.error ?? (status ? `${t('{count} ranges loaded', { count: status.rules })}${status.loadedAt ? ` · ${dateTime(status.loadedAt)}` : ''}` : '')}
          </Typography>
        </Row>
      </Section>
      <Section title={t('Auto Loading')}>
        <Row label={t('IP filter file to autoload')} htmlFor="set-ipFilterSource">
          <Flex direction="row" spacing={2} alignItems="center">
            <PathKey k="ipFilterSource" file={FILTER_FILES} placeholder="C:\lists\ipfilter.dat · https://…" width={300} />
            {loadButton}
          </Flex>
        </Row>
        <Row label={t('IPv6 filter file to autoload')} htmlFor="set-ipFilterSourceV6">
          <Flex direction="row" spacing={2} alignItems="center">
            <PathKey k="ipFilterSourceV6" file={FILTER_FILES} width={300} />
            {loadButton}
          </Flex>
        </Row>
        <Row label={t('Auto reload period [days]')} htmlFor="set-ipFilterReloadDays">
          <NumberField k="ipFilterReloadDays" min={1} max={365} width={100} />
        </Row>
      </Section>
      <Section title={t('Ready-made lists')} description={t('Well-known public blocklists. Use one to put it in the field above and load it now; it is refreshed after the reload period.')}>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 3 }}>
          {IP_LISTS.map((l) => {
            const inUse = s.ipFilterSource.trim() === l.url;
            return (
              <Box key={l.url} sx={(th) => ({ border: `1px solid ${inUse ? th.vars.palette.brand.main : th.vars.palette.line.main}`, borderRadius: 2, p: 3, display: 'flex', flexDirection: 'column', gap: 1.5 })}>
                <Typography variant="subtitle2">{l.name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                  {t(l.desc)}
                </Typography>
                {inUse ? (
                  <Flex direction="row" spacing={1.5} alignItems="center" sx={(th) => ({ color: th.vars.palette.success.main })}>
                    <Check size={14} />
                    <Typography variant="body2">
                      {t('In use')}
                      {status?.rules ? ` · ${t('{count} ranges loaded', { count: status.rules })}` : ''}
                    </Typography>
                  </Flex>
                ) : (
                  <Button variant="outlined" size="small" startIcon={<Download size={14} />} disabled={loading} onClick={() => useList(l.url)} sx={{ alignSelf: 'flex-start' }}>
                    {t('Use this list')}
                  </Button>
                )}
              </Box>
            );
          })}
        </Box>
      </Section>
      <Section title={t('Manual ranges')} description={t('Your own ranges, one per line, added to the list above. Empty by default. Formats: a single address (203.0.113.7), a range with an optional name (Bad peers:10.0.0.0-10.0.0.255) or CIDR (192.168.5.0/24).')}>
        <TextKey k="ipFilterManual" multiline rows={5} mono width="100%" placeholder={t('One range per line…')} />
      </Section>
    </>
  );
}

export function TorrentQueueSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <Section title={t('Queueing')} description={t('Reorder queued torrents with the arrows on each download. Paused torrents do not count.')}>
      <Row label={t('Maximum active downloading torrents')} help={`${t('The rest wait in the queue and start in order. 0 = no limit.')} ${t('With one at a time, torrents download one after another in the order of the list.')}`} htmlFor="set-torrentMaxActiveDownloads">
        <Flex direction="row" spacing={2} alignItems="center">
          <NumberField k="torrentMaxActiveDownloads" min={0} max={200} width={110} />
          <Button variant={Number(s.torrentMaxActiveDownloads) === 1 ? 'contained' : 'outlined'} onClick={() => patchSettings({ torrentMaxActiveDownloads: 1 })}>
            {t('One at a time')}
          </Button>
        </Flex>
      </Row>
      <Row label={t('Maximum active seeding torrents')} help={t('0 = no limit.')} htmlFor="set-torrentMaxActiveSeeds">
        <NumberField k="torrentMaxActiveSeeds" min={0} max={500} width={110} />
      </Row>
    </Section>
  );
}

export function WatchFolderSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <Section title={t('Watch Folder')}>
      <Toggle k="watchFolderEnabled" label={t('Add .torrent files from a folder automatically')} help={t('Every .torrent file saved into the folder is added and renamed to .torrent.added.')} />
      <Row label={t('Folder')} disabled={!s.watchFolderEnabled} htmlFor="set-watchFolder">
        <PathKey k="watchFolder" />
      </Row>
      <Toggle k="torrentDeleteWatched" label={t('Delete .torrent files from the folder after adding')} help={t('Instead of renaming them to .torrent.added. A copy is kept by Segirt.')} />
    </Section>
  );
}
