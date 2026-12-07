// Settings shell: the section list and search. Each section lives in components/settings/.
import { useMemo, useState, type ComponentType } from 'react';
import { Box, Divider, FormControlLabel, InputAdornment, List, ListItemButton, Switch, TextField, Typography } from '@mui/material';
import {
  Archive,
  Bell,
  Bot,
  Clock,
  Code,
  Eye,
  FileCheck2,
  Film,
  Filter,
  FolderInput,
  FolderTree,
  Gauge,
  Globe,
  Hash,
  Info,
  KeyRound,
  ListOrdered,
  Lock,
  Magnet,
  Network,
  Palette,
  PencilRuler,
  Power,
  Puzzle,
  Rss,
  Search,
  ShieldCheck,
  Smartphone,
  Upload,
  Link2,
  ArrowDownUp,
  PackageOpen,
  EyeOff
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { t } from '../lib/i18n';
import { useApp } from '../lib/store';
import { Flex } from './Flex';
import { AppearanceSettings, GeneralSettings } from './settings/General';
import { NoticesSettings } from './settings/Startup';
import { PrivacySettings } from './settings/Privacy';
import { BackupSettings } from './settings/Backup';
import { AboutSettings } from './settings/About';
import { FilesSettings } from './settings/Files';
import { RulesSettings } from './settings/Rules';
import { ExtractSettings } from './settings/Extract';
import { IntegritySettings } from './settings/Integrity';
import { SecuritySettings } from './settings/Security';
import { VirusTotalSettings } from './settings/VirusTotal';
import { AutomationSettings } from './settings/Automation';
import { ConnectionSettings, SiteLimitsSettings } from './settings/Connection';
import { NetworkSettings } from './settings/Network';
import { TransferSettings } from './settings/Transfer';
import { SchedulerSettings } from './settings/Scheduler';
import { QueuesSettings } from './settings/Queues';
import { SiteRulesSettings } from './settings/Sites';
import { LoginsSettings } from './settings/Logins';
import { CaptchaSettings } from './settings/Captcha';
import { BrowserSettings } from './settings/Browser';
import {
  IpFilterSettings,
  SeedingSettings,
  TorrentPrivacySettings,
  TorrentQueueSettings,
  TorrentSettings,
  TrackersSettings,
  WatchFolderSettings
} from './settings/Torrent';
import { RssSettings } from './settings/Rss';
import { RemoteSettings } from './settings/Remote';
import { MediaSettings } from './settings/Media';
import { ComponentsSettings } from './settings/Components';
import { AllOptionsContext } from './settings/kit';

export type SettingsSection = string;

interface SectionDef {
  id: string;
  label: string;
  icon: LucideIcon;
  group: string;
  /** Child of another section: indented in the list. */
  parent?: string;
  /** Extra English/Turkish words for the settings search. */
  keywords: string;
  render: ComponentType;
}

// Labels are the English source strings; t() turns them into Turkish.
const SECTIONS: SectionDef[] = [
  { id: 'appearance', group: 'App', label: 'Appearance', icon: Palette, render: AppearanceSettings, keywords: 'theme dark light language dil tema renk accent transparency mica sidebar görünüm' },
  { id: 'general', group: 'App', label: 'Startup & Shutdown', icon: Power, render: GeneralSettings, keywords: 'start minimized tray close windows başlangıç tepsi kapat' },
  { id: 'notices', group: 'App', label: 'Notifications', icon: Bell, render: NoticesSettings, keywords: 'notification sound toast bildirim ses pencere clipboard pano shortcuts kısayol' },
  { id: 'privacy', group: 'App', label: 'Privacy', icon: EyeOff, render: PrivacySettings, keywords: 'privacy tor referrer cookies history gizlilik çerez geçmiş' },
  { id: 'backup', group: 'App', label: 'Backup & restore', icon: Archive, render: BackupSettings, keywords: 'backup restore export import yedek geri yükle sıfırla reset' },

  { id: 'files', group: 'Files', label: 'Files', icon: FolderTree, render: FilesSettings, keywords: 'download folder category klasör kategori uzantı disk' },
  { id: 'rules', group: 'Files', label: 'Rename & move rules', icon: PencilRuler, render: RulesSettings, keywords: 'rules rename move kural yeniden adlandır taşı' },
  { id: 'extract', group: 'Files', label: 'Archives', icon: PackageOpen, render: ExtractSettings, keywords: 'extract unzip rar 7z password arşiv çıkar şifre' },
  { id: 'integrity', group: 'Files', label: 'Integrity (SHA-256)', icon: Hash, render: IntegritySettings, keywords: 'sha256 hash checksum doğrula' },
  { id: 'security', group: 'Files', label: 'Security', icon: ShieldCheck, render: SecuritySettings, keywords: 'security https tls signature program güvenlik imza' },
  { id: 'virustotal', group: 'Files', label: 'VirusTotal', icon: FileCheck2, render: VirusTotalSettings, keywords: 'virustotal virus antivirus api key' },
  { id: 'automation', group: 'Files', label: 'When Downloads Finish', icon: Bot, render: AutomationSettings, keywords: 'shutdown restart sleep command kapat yeniden başlat uyku komut bitince' },

  { id: 'connection', group: 'Network', label: 'Connection', icon: Link2, render: ConnectionSettings, keywords: 'threads connections retries bağlantı deneme' },
  { id: 'network', group: 'Network', parent: 'connection', label: 'Proxy & DNS', icon: Network, render: NetworkSettings, keywords: 'proxy socks dns adapter vekil ağ' },
  { id: 'transfer', group: 'Network', label: 'Transfer', icon: ArrowDownUp, render: TransferSettings, keywords: 'speed limit bandwidth battery hız sınır pil' },
  { id: 'scheduler', group: 'Network', label: 'Queue and schedule', icon: ListOrdered, render: SchedulerSettings, keywords: 'queue scheduler time days kuyruk zamanlayıcı saat gün' },
  { id: 'queues', group: 'Network', parent: 'scheduler', label: 'Queues', icon: ListOrdered, render: QueuesSettings, keywords: 'queue queues named idm schedule kuyruk kuyruklar adlı zamanlama' },
  { id: 'sitelimits', group: 'Network', label: 'Per-site limits', icon: Gauge, render: SiteLimitsSettings, keywords: 'site host limit sunucu' },
  { id: 'siterules', group: 'Network', label: 'Site rules', icon: Code, render: SiteRulesSettings, keywords: 'site rules regex pattern kural' },
  { id: 'logins', group: 'Network', label: 'Site logins', icon: KeyRound, render: LoginsSettings, keywords: 'login password token giriş şifre' },
  { id: 'captcha', group: 'Network', label: 'CAPTCHAs', icon: Lock, render: CaptchaSettings, keywords: 'captcha recaptcha doğrulama' },
  { id: 'browser', group: 'Network', label: 'Browser Integration', icon: Globe, render: BrowserSettings, keywords: 'extension chrome edge firefox uzantı tarayıcı' },

  { id: 'media', group: 'Media', label: 'Media (yt-dlp)', icon: Film, render: MediaSettings, keywords: 'youtube yt-dlp ffmpeg video quality kalite' },
  { id: 'torrent', group: 'Media', label: 'Torrent', icon: Magnet, render: TorrentSettings, keywords: 'torrent port dht upnp' },
  { id: 'trackers', group: 'Media', parent: 'torrent', label: 'Trackers', icon: ListOrdered, render: TrackersSettings, keywords: 'tracker announce izleyici' },
  { id: 'seeding', group: 'Media', parent: 'torrent', label: 'Seeding & Limits', icon: Upload, render: SeedingSettings, keywords: 'seed ratio upload paylaşım oran' },
  { id: 'torrentprivacy', group: 'Media', parent: 'torrent', label: 'Torrent privacy', icon: Eye, render: TorrentPrivacySettings, keywords: 'proxy vpn interface ipv4 gizlilik' },
  { id: 'ipfilters', group: 'Media', parent: 'torrent', label: 'IP Filters', icon: Filter, render: IpFilterSettings, keywords: 'ip filter blocklist engel' },
  { id: 'torrentqueue', group: 'Media', parent: 'torrent', label: 'Queueing', icon: Clock, render: TorrentQueueSettings, keywords: 'queue active seeds kuyruk' },
  { id: 'watch', group: 'Media', parent: 'torrent', label: 'Watch Folder', icon: FolderInput, render: WatchFolderSettings, keywords: 'watch folder izlenen klasör' },
  { id: 'rss', group: 'Media', label: 'RSS Feeds', icon: Rss, render: RssSettings, keywords: 'rss feed atom podcast besleme' },
  { id: 'remote', group: 'Media', label: 'Remote control', icon: Smartphone, render: RemoteSettings, keywords: 'remote phone qr web uzaktan telefon' },
  { id: 'components', group: 'Media', label: 'Components', icon: Puzzle, render: ComponentsSettings, keywords: 'components ffmpeg deno yt-dlp bileşen' },

  { id: 'about', group: 'About', label: 'About', icon: Info, render: AboutSettings, keywords: 'version license about sürüm lisans hakkında' }
];

const GROUPS: { id: string; label: string }[] = [
  { id: 'App', label: 'App' },
  { id: 'Files', label: 'Files and safety' },
  { id: 'Network', label: 'Network' },
  { id: 'Media', label: 'Media and torrent' },
  { id: 'About', label: '' }
];

/** What a normal user needs; everything else shows when "Show advanced settings" is on. */
const BASIC = new Set(['appearance', 'general', 'notices', 'files', 'transfer', 'scheduler', 'browser', 'media', 'about']);

const ADVANCED_KEY = 'segirt.settings.advanced';
const readAdvanced = () => {
  try {
    return localStorage.getItem(ADVANCED_KEY) === '1';
  } catch {
    return false;
  }
};

export function SettingsView({ section, onSection }: { section: SettingsSection; onSection: (s: SettingsSection) => void }) {
  const ready = useApp((x) => !!x.settings);
  const [query, setQuery] = useState('');
  const [advancedPref, setAdvancedPref] = useState(readAdvanced);
  const current = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];
  // Opening an advanced section (a link from elsewhere, or a search hit) shows the advanced list too.
  const advanced = advancedPref || !BASIC.has(current.id);
  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    // Search always covers every section.
    if (q) return SECTIONS.filter((x) => `${x.label} ${t(x.label)} ${x.keywords}`.toLocaleLowerCase('tr').includes(q));
    return advanced ? SECTIONS : SECTIONS.filter((x) => BASIC.has(x.id));
  }, [query, advanced]);
  if (!ready) return null;

  function toggleAdvanced(on: boolean) {
    setAdvancedPref(on);
    try {
      localStorage.setItem(ADVANCED_KEY, on ? '1' : '0');
    } catch {
      /* storage can be blocked */
    }
    if (!on && !BASIC.has(current.id)) onSection('appearance');
  }
  const Body = current.render;
  return (
    <Flex direction="row" sx={{ height: '100%', minHeight: 0 }}>
      <Box component="nav" aria-label={t('Settings')} sx={{ width: 248, flexShrink: 0, display: 'flex', flexDirection: 'column', p: 4, pt: 5, pr: 2 }}>
        <TextField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Search settings')}
          aria-label={t('Search settings')}
          size="small"
          sx={{ mb: 3 }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('');
            if (e.key === 'Enter' && matches[0]) onSection(matches[0].id);
          }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={15} /></InputAdornment> } }}
        />
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1, px: 1 }}>
          {GROUPS.map((g) => {
            const items = matches.filter((x) => x.group === g.id);
            if (!items.length) return null;
            return (
              <Box key={g.id} sx={{ mb: 2 }}>
                {g.label && (
                  <Typography variant="caption" color="text.secondary" component="h2" sx={{ display: 'block', px: 2, mb: 1 }}>
                    {t(g.label)}
                  </Typography>
                )}
                <List disablePadding>
                  {items.map((x) => (
                    <ListItemButton
                      key={x.id}
                      selected={current.id === x.id}
                      onClick={() => onSection(x.id)}
                      sx={{ gap: 2.5, py: 1.1, mb: 0.25, pl: x.parent && !query ? 5 : 2 }}
                      aria-current={current.id === x.id ? 'page' : undefined}
                    >
                      <x.icon size={16} />
                      <Typography variant="body2" sx={{ fontWeight: current.id === x.id ? 650 : 500 }} noWrap>
                        {t(x.label)}
                      </Typography>
                    </ListItemButton>
                  ))}
                </List>
              </Box>
            );
          })}
          {!matches.length && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 2 }}>
              {t('No setting matches')}
            </Typography>
          )}
        </Box>
        <Divider sx={{ mt: 2, mb: 1 }} />
        <FormControlLabel
          sx={{ mx: 0, py: 0.5, px: 1, justifyContent: 'space-between', flexDirection: 'row-reverse', '& .MuiFormControlLabel-label': { fontSize: 13 } }}
          control={<Switch size="small" checked={advanced} onChange={(e) => toggleAdvanced(e.target.checked)} />}
          label={t('Show advanced settings')}
        />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, overflowY: 'auto', p: 6, pl: 2 }}>
        <Box sx={{ maxWidth: 900 }}>
          <Typography variant="h5" component="h2" sx={{ mb: 4 }}>
            {t(current.label)}
          </Typography>
          <AllOptionsContext.Provider value={advanced || !!query.trim()}>
            <Body />
          </AllOptionsContext.Provider>
        </Box>
      </Box>
    </Flex>
  );
}
