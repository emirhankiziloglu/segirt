// Owner: settings-torrent-media agent. Section: components (what loads at startup, yt-dlp / FFmpeg / Deno updates).
// No app self-update here: Segirt does not update itself.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
import { Code, Disc, Download, Film, RefreshCw, type LucideIcon } from 'lucide-react';
import type { ComponentUpdate, ToolProgress, ToolStatus, UpdateReport } from '../../types';
import { api, errorText } from '../../lib/api';
import { bytes, dateTime, speed } from '../../lib/format';
import { t } from '../../lib/i18n';
import { toast, useApp } from '../../lib/store';
import type { StatusTone } from '../../theme';
import { Flex } from '../Flex';
import { IconBox, StatusBadge } from '../common';
import { Row, Section, Toggle, useSettings } from './kit';

type ToolId = 'ytdlp' | 'ffmpeg' | 'deno';

const TOOLS: { id: ToolId; name: string; icon: LucideIcon; desc: string; setting: 'ytdlpAutoUpdate' | 'ffmpegAutoUpdate' | 'denoAutoUpdate' }[] = [
  { id: 'ytdlp', name: 'yt-dlp', icon: Film, desc: 'Reads videos and music from YouTube and many other sites. Sites change often, so it needs frequent updates.', setting: 'ytdlpAutoUpdate' },
  { id: 'ffmpeg', name: 'FFmpeg', icon: Disc, desc: 'Joins video and audio into one file and converts media formats.', setting: 'ffmpegAutoUpdate' },
  { id: 'deno', name: 'Deno', icon: Code, desc: 'Runs the scripts some sites need before yt-dlp can read them, for example YouTube.', setting: 'denoAutoUpdate' }
];

function stateOf(c: ComponentUpdate): [StatusTone, string] {
  if (!c.installed && c.managed && c.error) return ['danger', t('Not working')];
  if (!c.installed) return ['neutral', t('Not installed')];
  if (!c.managed) return ['neutral', t('From your system')];
  if (c.error) return ['danger', t('Could not check')];
  if (c.updateAvailable) return ['pending', t('Update available')];
  return ['success', t('Up to date')];
}

function clock(ms: number | undefined) {
  return ms ? dateTime(ms) : '';
}

function ProgressLine({ p }: { p: ToolProgress }) {
  const pct = p.total ? Math.min(100, (p.downloaded / p.total) * 100) : null;
  return (
    <Box sx={{ mt: 3 }}>
      <Flex direction="row" justifyContent="space-between" sx={{ mb: 1 }}>
        <Typography variant="body2">{t('Downloading {name}', { name: p.tool })}</Typography>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {pct !== null ? `${Math.floor(pct)}%` : ''}
        </Typography>
      </Flex>
      <LinearProgress variant={pct === null ? 'indeterminate' : 'determinate'} value={pct ?? 0} color="brand" />
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
        {bytes(p.downloaded)}
        {p.total ? ` / ${bytes(p.total)}` : ''}
        {p.speed > 0 ? ` · ${speed(p.speed)}` : ''}
      </Typography>
    </Box>
  );
}

function StartupRow({ k, name, type, status }: { k: Parameters<typeof Toggle>[0]['k']; name: string; type: string; status: ReactNode }) {
  return <Toggle k={k} label={name} help={<>{type} · {status}</>} />;
}

export function ComponentsSettings() {
  const s = useSettings();
  const stats = useApp((x) => x.stats);
  const bridge = useApp((x) => x.bridge);
  const [tools, setTools] = useState<ToolStatus | null>(null);
  const [updates, setUpdates] = useState<UpdateReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingOne, setCheckingOne] = useState<ToolId | null>(null);
  const [checked, setChecked] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<ToolId | null>(null);
  const [progress, setProgress] = useState<ToolProgress | null>(null);

  const refreshTools = useCallback(() => api.toolsStatus().then(setTools).catch(() => setTools(null)), []);

  const checkAll = useCallback(async () => {
    setChecking(true);
    try {
      const r = await api.checkUpdates();
      setUpdates(r);
      setChecked(Object.fromEntries(['ytdlp', 'ffmpeg', 'deno'].map((k) => [k, r.checkedAt])));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refreshTools();
    checkAll();
    let off: (() => void) | undefined;
    let gone = false;
    listen<ToolProgress>('tools://progress', (e) => {
      if (e.payload.tool.startsWith('Segirt')) return;
      setProgress(e.payload.done ? null : e.payload);
    }).then((u) => (gone ? u() : (off = u)));
    return () => {
      gone = true;
      off?.();
    };
  }, [refreshTools, checkAll]);

  if (!s) return null;

  async function checkOne(id: ToolId) {
    if (!updates) return checkAll();
    setCheckingOne(id);
    try {
      const info = await api.checkComponent(id);
      setUpdates({ ...updates, components: updates.components.map((x) => (x.id === id ? info : x)) });
      setChecked((c) => ({ ...c, [id]: Date.now() }));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setCheckingOne(null);
    }
  }

  async function runTool(id: ToolId) {
    setBusy(id);
    try {
      if (id === 'ytdlp') await api.updateYtdlp();
      else if (id === 'deno') await api.installDeno();
      else await api.installFfmpeg();
      toast('success', id === 'ytdlp' ? t('yt-dlp is up to date') : id === 'deno' ? t('Deno installed') : t('FFmpeg installed'));
      await refreshTools();
      await checkAll();
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const pending = updates ? updates.components.filter((c) => c.updateAvailable).length : 0;
  const torrentStatus = stats?.torrent ? t('Running') : t('Idle');
  const onOff = (v: boolean) => (v ? t('On') : t('Off'));

  return (
    <>
      <Section title={t('Load at startup')} description={t('Built-in components and external tools. Unchecked components are not loaded at startup.')}>
        <StartupRow k="torrentEnabled" name={t('BitTorrent engine (librqbit)')} type={t('Built in')} status={torrentStatus} />
        <StartupRow k="mediaEnabled" name={t('Media downloader (yt-dlp)')} type={t('External')} status={tools?.ytdlpInstalled ? `${t('Installed')}${tools.ytdlpVersion ? ` ${tools.ytdlpVersion}` : ''}` : t('On demand')} />
        <StartupRow k="bridgeEnabled" name={t('Browser extension bridge')} type={t('Built in')} status={bridge?.running ? t('Listening') : t('Off')} />
        <StartupRow k="torrentScrape" name={t('Tracker scraper')} type={t('Built in')} status={onOff(s.torrentScrape)} />
        <StartupRow k="torrentUpnp" name={t('Universal Plug and Play (UPnP)')} type={t('Built in')} status={onOff(s.torrentUpnp)} />
        <StartupRow k="torrentUtp" name={t('uTP transport')} type={t('Built in')} status={onOff(s.torrentUtp)} />
        <StartupRow k="torrentDht" name={t('Mainline DHT')} type={t('Built in')} status={stats?.torrent?.dhtNodes != null ? t('{count} DHT nodes', { count: stats.torrent.dhtNodes }) : onOff(s.torrentDht)} />
        <StartupRow k="torrentLsd" name={t('Local Service Discovery')} type={t('Built in')} status={onOff(s.torrentLsd)} />
        <StartupRow k="ipFilterEnabled" name={t('IP filter')} type={t('Built in')} status={onOff(s.ipFilterEnabled)} />
      </Section>

      <Section
        title={t('Updates')}
        description={
          checking
            ? t('Checking for updates…')
            : updates
              ? `${pending === 1 ? t('1 update available') : pending ? t('{count} updates available', { count: pending }) : t('Everything is up to date')} · ${t('Last checked {time}', { time: dateTime(updates.checkedAt) })}`
              : t('Not checked yet')
        }
        action={
          <Button variant="contained" startIcon={<RefreshCw size={16} />} disabled={checking} onClick={checkAll}>
            {t('Check now')}
          </Button>
        }
      >
        {TOOLS.map((c) => {
          const info = updates?.components.find((x) => x.id === c.id);
          const auto = s[c.setting];
          const [tone, label] = info ? stateOf(info) : ([null, ''] as const);
          const toolProgress = progress && progress.tool.startsWith(c.name) ? progress : null;
          return (
            <Box key={c.id} sx={(th) => ({ py: 4, '& + &': { borderTop: `1px solid ${th.vars.palette.line.main}` } })}>
              <Flex direction="row" spacing={3} alignItems="flex-start">
                <IconBox icon={c.icon} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Flex direction="row" spacing={2} alignItems="center" useFlexGap sx={{ flexWrap: 'wrap' }}>
                    <Typography variant="subtitle2">{c.name}</Typography>
                    {tone && <StatusBadge tone={tone} label={label} />}
                  </Flex>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {t(c.desc)}
                  </Typography>
                  {info && (info.installed || info.latest) && (
                    <Typography variant="caption" color="text.secondary" component="div" title={info.path ?? ''} sx={{ mt: 1, fontFamily: 'ui-monospace, Consolas, monospace' }}>
                      {info.installed ? `${t('Installed')} ${info.installed}` : t('Not installed')}
                      {info.latest ? ` · ${c.id === 'ffmpeg' ? t('Newest build') : t('Newest')} ${info.latest}` : ''}
                      {checked[c.id] ? ` · ${t('Checked at {time}', { time: clock(checked[c.id]) })}` : ''}
                    </Typography>
                  )}
                  {info?.error && (
                    <Typography variant="body2" sx={(th) => ({ color: th.vars.palette.error.main, mt: 1 })}>
                      {info.error}
                    </Typography>
                  )}
                </Box>
                <Flex direction="row" spacing={2} alignItems="center" sx={{ flexShrink: 0 }}>
                  <Button variant="outlined" startIcon={<RefreshCw size={16} />} disabled={checking || checkingOne !== null} onClick={() => checkOne(c.id)}>
                    {t('Check')}
                  </Button>
                  {info && (info.updateAvailable || !info.installed) && (
                    <Button variant="outlined" startIcon={<Download size={16} />} disabled={busy !== null} onClick={() => runTool(c.id)}>
                      {busy === c.id ? t('Downloading…') : info.updateAvailable ? t('Update now') : t('Install')}
                    </Button>
                  )}
                  {tools && c.id !== 'ytdlp' && (c.id === 'ffmpeg' ? tools.ffmpegManaged : tools.denoManaged) && info?.installed && !info.updateAvailable && (
                    <Button variant="text" disabled={busy !== null} onClick={() => runTool(c.id)}>
                      {t('Reinstall')}
                    </Button>
                  )}
                </Flex>
              </Flex>
              {toolProgress ? (
                <ProgressLine p={toolProgress} />
              ) : (
                busy === c.id && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>
                    {t('Starting the download…')}
                  </Typography>
                )
              )}
              {info && !info.managed && info.installed ? (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                  {t('This copy comes from your system, so your package manager updates it.')}
                </Typography>
              ) : (
                <Toggle k={c.setting} label={t('Update automatically')} help={auto ? t('Updated in the background when nothing is downloading with it.') : t('Only updated when you press Update now.')} />
              )}
            </Box>
          );
        })}
        <Row label={t('Browser extension')} help={t('Updated together with Segirt: when the app is newer, the extension reloads itself from the updated folder.')} />
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 3 }}>
          {t('Turning automatic updates off does not stop the checks: available updates are still shown here and can be installed with Update now.')}
        </Typography>
      </Section>
    </>
  );
}
