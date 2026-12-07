// Owner: settings-torrent-media agent. Section: media (yt-dlp download options).
import { Button, Typography } from '@mui/material';
import { Puzzle } from 'lucide-react';
import { t } from '../../lib/i18n';
import { openSettings } from '../../lib/store';
import { MoreOptions, Row, SelectKey, Section, Toggle, useSettings } from './kit';

const QUALITIES = [
  { id: 'best', label: 'Best' },
  { id: '6480', label: '6480p (12K)' },
  { id: '4320', label: '4320p (8K)' },
  { id: '2880', label: '2880p (5K)' },
  { id: '2160', label: '2160p (4K)' },
  { id: '1440', label: '1440p (2K)' },
  { id: '1080', label: '1080p' },
  { id: '720', label: '720p' },
  { id: '480', label: '480p' },
  { id: '360', label: '360p' },
  { id: '240', label: '240p' },
  { id: '144', label: '144p' },
  { id: 'audio-mp3', label: 'Audio only (MP3)' },
  { id: 'audio-m4a', label: 'Audio only (M4A)' },
  { id: 'audio-aac', label: 'Audio only (AAC)' },
  { id: 'audio-opus', label: 'Audio only (Opus)' },
  { id: 'audio-vorbis', label: 'Audio only (OGG Vorbis)' },
  { id: 'audio-flac', label: 'Audio only (FLAC)' },
  { id: 'audio-wav', label: 'Audio only (WAV)' },
  { id: 'audio-alac', label: 'Audio only (ALAC)' }
];

const CONTAINERS = [
  { id: 'mp4', label: 'MP4' },
  { id: 'mp4-h264', label: 'MP4 (H.264, plays everywhere)' },
  { id: 'mkv', label: 'MKV' },
  { id: 'webm', label: 'WebM' },
  { id: 'mov', label: 'MOV' },
  { id: 'avi', label: 'AVI' },
  { id: 'flv', label: 'FLV' }
];

const BROWSERS = ['', 'chrome', 'firefox', 'edge', 'brave', 'opera', 'vivaldi', 'chromium', 'safari'];

export function MediaSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section
        title={t('Media (yt-dlp)')}
        description={t('yt-dlp and FFmpeg are kept up to date automatically. Segirt checks for new versions when it starts and every few hours, and updates them while no video is downloading.')}
        action={
          <Button variant="outlined" startIcon={<Puzzle size={16} />} onClick={() => openSettings('components')}>
            {t('Components')}
          </Button>
        }
      >
        <Toggle k="mediaEnabled" label={t('Media downloader (yt-dlp)')} help={t('Unchecked components are not loaded at startup.')} />
        <Row label={t('Default quality')} htmlFor="set-mediaQuality">
          <SelectKey k="mediaQuality" width={240} options={QUALITIES.map((q) => ({ value: q.id, label: t(q.label) }))} />
        </Row>
        <MoreOptions inside>
        <Toggle k="mediaAvailableQualities" label={t('Show only the qualities the video has')} help={t('On by default. The quality list in the new download window and in the browser extension goes up to the highest quality of the video, and Best shows which one that is. A default quality the video does not have becomes Best.')} />
        <Toggle k="mediaPreloadSizes" label={t('Load video sizes in advance')} help={t('On by default. The browser extension finds out the size of each quality as soon as its download button appears on a video page, so the quality menu opens right away with the sizes already there instead of showing Checking sizes. Turn it off to look the sizes up only when you open the menu.')} />
        <Toggle k="mediaReuseInfo" label={t('Start video downloads faster')} help={t('On by default. When you pick a quality right after the sizes were looked up, the download reuses what was found then instead of asking the site again, so it starts a few seconds sooner. If that information has expired, the video is looked up again by itself.')} />
        <Row label={t('Video container')} htmlFor="set-mediaContainer">
          <SelectKey k="mediaContainer" width={240} options={CONTAINERS.map((c) => ({ value: c.id, label: c.label }))} />
        </Row>
        <Row label={t('Use cookies from browser')} help={t('For private, age-restricted or login-only media (Instagram, private Reddit…). The extension already sends the page cookies; this is a fallback for links added by hand.')} htmlFor="set-cookiesFromBrowser">
          <SelectKey k="cookiesFromBrowser" width={240} options={BROWSERS.map((b) => ({ value: b, label: b || t('None') }))} />
        </Row>
        <Toggle k="embedMetadata" label={t('Embed metadata')} />
        <Toggle k="embedThumbnail" label={t('Embed thumbnail')} />
        </MoreOptions>
      </Section>
      <Typography variant="body2" color="text.secondary" sx={{ px: 1 }}>
        {t('FFmpeg is needed for 1080p and above and for MP3. Install and update it under Components.')}
      </Typography>
    </>
  );
}
