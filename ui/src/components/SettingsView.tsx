import { useEffect, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  Card,
  IconButton,
  List,
  ListItemButton,
  MenuItem,
  Select,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography
} from '@mui/material';
import { Puzzle, FolderOpen, Globe, Info, Gauge, ListOrdered, Monitor, Plus, Trash2, FolderTree } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { Browser, Settings, SiteLimit } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { CATEGORIES } from '../lib/model';
import { patchSettings, run, toast, useApp } from '../lib/store';
import { powerLabel } from './StatusBar';
import { Flex } from './Flex';

export type SettingsSection = 'general' | 'downloads' | 'connections' | 'queue' | 'browser' | 'about';

const SECTIONS: { id: SettingsSection; label: string; icon: LucideIcon }[] = [
  { id: 'general', label: 'General', icon: Monitor },
  { id: 'downloads', label: 'Folders and categories', icon: FolderTree },
  { id: 'connections', label: 'Connections and speed', icon: Gauge },
  { id: 'queue', label: 'Queue and schedule', icon: ListOrdered },
  { id: 'browser', label: 'Browser', icon: Globe },
  { id: 'about', label: 'About', icon: Info }
];

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card component="section" sx={{ p: 6, mb: 6 }}>
      <Typography variant="h6" component="h2">
        {title}
      </Typography>
      {description && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 640 }}>
          {description}
        </Typography>
      )}
      <Box sx={{ mt: 3 }}>{children}</Box>
    </Card>
  );
}

/** One setting per row: label and explanation on the left, control on the right. */
function Row({ label, help, children, htmlFor }: { label: string; help?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <Flex
      direction="row"
      alignItems="center"
      spacing={6}
      sx={(t) => ({ py: 3, '& + &': { borderTop: `1px solid ${t.vars.palette.line.main}` } })}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" component="label" htmlFor={htmlFor}>
          {label}
        </Typography>
        {help && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {help}
          </Typography>
        )}
      </Box>
      <Box sx={{ flexShrink: 0, maxWidth: '55%' }}>{children}</Box>
    </Flex>
  );
}

function Toggle({ k, label, help }: { k: keyof Settings; label: string; help?: string }) {
  const value = useApp((s) => !!s.settings?.[k]);
  const id = `set-${String(k)}`;
  return (
    <Row label={label} help={help} htmlFor={id}>
      <Switch id={id} checked={value} onChange={(e) => patchSettings({ [k]: e.target.checked } as Partial<Settings>)} />
    </Row>
  );
}

function NumberField({ k, min, max, width = 120, suffix }: { k: keyof Settings; min: number; max: number; width?: number; suffix?: string }) {
  const value = useApp((s) => Number(s.settings?.[k] ?? 0));
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Math.min(max, Math.max(min, Math.round(Number(draft) || 0)));
    setDraft(String(n));
    if (n !== value) patchSettings({ [k]: n } as Partial<Settings>);
  };
  return (
    <TextField
      id={`set-${String(k)}`}
      value={draft}
      inputMode="numeric"
      sx={{ width }}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      slotProps={{ input: { endAdornment: suffix ? <Typography variant="body2" color="text.secondary" sx={{ pl: 1, whiteSpace: 'nowrap' }}>{suffix}</Typography> : undefined } }}
    />
  );
}

function TextSetting({ value, onCommit, placeholder, width = 320, mono }: { value: string; onCommit: (v: string) => void; placeholder?: string; width?: number | string; mono?: boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <TextField
      value={draft}
      placeholder={placeholder}
      sx={{ width }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      slotProps={{ htmlInput: { spellCheck: false, style: mono ? { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } : undefined } }}
    />
  );
}

function General({ s }: { s: Settings }) {
  return (
    <>
      <Section title={t('Language and appearance')}>
        <Row label={t('Language')} help={t('Screens, notifications, the tray menu and folder names.')} htmlFor="set-language">
          <Select id="set-language" value={s.language === 'en' ? 'en' : 'tr'} onChange={(e) => patchSettings({ language: e.target.value })} sx={{ width: 180 }}>
            <MenuItem value="tr">Türkçe</MenuItem>
            <MenuItem value="en">English</MenuItem>
          </Select>
        </Row>
        <Row label={t('Theme')}>
          <ToggleButtonGroup exclusive size="small" value={s.theme} onChange={(_, v) => v && patchSettings({ theme: v })} aria-label={t('Theme')}>
            <ToggleButton value="system">{t('System')}</ToggleButton>
            <ToggleButton value="light">{t('Light')}</ToggleButton>
            <ToggleButton value="dark">{t('Dark')}</ToggleButton>
          </ToggleButtonGroup>
        </Row>
      </Section>
      <Section title={t('Window and tray')}>
        <Toggle k="closeToTray" label={t('Keep downloading in the tray when the window closes')} help={t('Use “Quit Segirt” in the tray menu to stop the app.')} />
        <Toggle k="launchAtStartup" label={t('Start with Windows')} />
        <Toggle k="startMinimized" label={t('Start in the tray')} />
      </Section>
      <Section title={t('Notifications')}>
        <Toggle k="notifications" label={t('Show notifications')} />
        <Toggle k="downloadNotices" label={t('Notify when a download starts or finishes')} />
        <Toggle k="soundOnComplete" label={t('Play a sound when a download finishes')} />
      </Section>
    </>
  );
}

function Folders({ s }: { s: Settings }) {
  async function pick(current: string, apply: (dir: string) => void) {
    const picked = await openDialog({ directory: true, defaultPath: current || undefined }).catch(() => null);
    if (typeof picked === 'string') apply(picked);
  }
  const setFolder = (key: string, value: string) => patchSettings({ categoryFolders: { ...s.categoryFolders, [key]: value.trim() } });
  const setExts = (key: string, value: string) => {
    const list = value
      .split(/[\s,;]+/)
      .map((x) => x.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean);
    const next = { ...(s.categoryExtensions ?? {}) };
    if (list.length) next[key] = list;
    else delete next[key];
    patchSettings({ categoryExtensions: next });
  };
  return (
    <>
      <Section title={t('Download folder')}>
        <Row label={t('Main folder')} help={t('Category folders are created inside it.')}>
          <Flex direction="row" spacing={2}>
            <TextSetting value={s.downloadDir} onCommit={(v) => patchSettings({ downloadDir: v })} width={300} />
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => pick(s.downloadDir, (d) => patchSettings({ downloadDir: d }))}>
              {t('Choose…')}
            </Button>
          </Flex>
        </Row>
        <Toggle k="organizeByCategory" label={t('Sort downloads into category folders')} help={t('Turn off to save everything in the main folder.')} />
        <Row label={t('Same file name')} help={t('Segirt never overwrites a file. A new download gets a free name such as “report (1).pdf”.')}>
          <span />
        </Row>
      </Section>
      <Section title={t('Categories')} description={t('Leave a folder empty to use the default under the main folder. Extensions replace the default list of that category; empty keeps the default.')}>
        <Table size="small" sx={{ tableLayout: 'fixed' }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 150 }}>{t('Category')}</TableCell>
              <TableCell>{t('Folder')}</TableCell>
              <TableCell>{t('Extensions')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {CATEGORIES.map((c) => (
              <TableRow key={c.key}>
                <TableCell>
                  <Flex direction="row" spacing={2} alignItems="center">
                    <c.icon size={16} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {t(c.label)}
                    </Typography>
                  </Flex>
                </TableCell>
                <TableCell>
                  <Flex direction="row" spacing={1} alignItems="center">
                    <TextSetting value={s.categoryFolders?.[c.key] ?? ''} placeholder={t('Default')} width="100%" onCommit={(v) => setFolder(c.key, v)} />
                    <Tooltip title={t('Choose…')}>
                      <IconButton size="small" aria-label={t('Choose a folder for {c}', { c: t(c.label) })} onClick={() => pick(s.categoryFolders?.[c.key] ?? s.downloadDir, (d) => setFolder(c.key, d))}>
                        <FolderOpen size={16} />
                      </IconButton>
                    </Tooltip>
                  </Flex>
                </TableCell>
                <TableCell>
                  {c.key === 'other' ? (
                    <Typography variant="body2" color="text.secondary">
                      {t('Everything else')}
                    </Typography>
                  ) : (
                    <TextSetting value={(s.categoryExtensions?.[c.key] ?? []).join(' ')} placeholder={c.defaults.join(' ')} width="100%" mono onCommit={(v) => setExts(c.key, v)} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </>
  );
}

function SiteLimits({ s }: { s: Settings }) {
  const list = s.siteLimits ?? [];
  const save = (next: SiteLimit[]) => patchSettings({ siteLimits: next });
  const update = (i: number, patch: Partial<SiteLimit>) => save(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Section title={t('Limits per server')} description={t('Some servers block or slow down many parallel connections. A row caps connections and speed for that host and its subdomains.')}>
      {list.length > 0 && (
        <Table size="small" sx={{ tableLayout: 'fixed', mb: 3 }}>
          <TableHead>
            <TableRow>
              <TableCell>{t('Server')}</TableCell>
              <TableCell sx={{ width: 150 }}>{t('Connections')}</TableCell>
              <TableCell sx={{ width: 170 }}>{t('Speed (KB/s)')}</TableCell>
              <TableCell sx={{ width: 90 }}>{t('On')}</TableCell>
              <TableCell sx={{ width: 56 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {list.map((r, i) => (
              <TableRow key={i}>
                <TableCell>
                  <TextSetting value={r.host} placeholder="files.example.com" width="100%" onCommit={(v) => update(i, { host: v.trim().toLowerCase() })} />
                </TableCell>
                <TableCell>
                  <TextSetting value={String(r.maxConnections || '')} placeholder={t('No cap')} width={110} onCommit={(v) => update(i, { maxConnections: Number(v) || 0 })} />
                </TableCell>
                <TableCell>
                  <TextSetting value={String(r.speedKb || '')} placeholder={t('No limit')} width={130} onCommit={(v) => update(i, { speedKb: Number(v) || 0 })} />
                </TableCell>
                <TableCell>
                  <Switch checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('On') } }} />
                </TableCell>
                <TableCell>
                  <IconButton size="small" aria-label={t('Remove')} onClick={() => save(list.filter((_, j) => j !== i))}>
                    <Trash2 size={16} />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => save([...list, { host: '', maxConnections: 4, speedKb: 0, enabled: true }])}>
        {t('Add server')}
      </Button>
    </Section>
  );
}

function Connections({ s }: { s: Settings }) {
  return (
    <>
      <Section title={t('Connections')}>
        <Row label={t('Connection cap per file')} help={t('Segirt uses fewer when the file is small or the server refuses ranges.')} htmlFor="set-threads">
          <Select id="set-threads" value={[1, 2, 4, 8, 16, 32].includes(s.threads) ? s.threads : 8} onChange={(e) => patchSettings({ threads: Number(e.target.value) })} sx={{ width: 120 }}>
            {[1, 2, 4, 8, 16, 32].map((n) => (
              <MenuItem key={n} value={n}>
                {n}
              </MenuItem>
            ))}
          </Select>
        </Row>
        <Toggle k="autoConnections" label={t('Add connections while it helps')} help={t('Measures the speed and only keeps extra connections that make the download faster.')} />
        <Toggle k="fastStartBigFiles" label={t('Start big files with more connections')} />
        <Toggle k="replaceSlowConnections" label={t('Replace slow connections')} />
        <Row label={t('Retries per connection')} htmlFor="set-retries">
          <NumberField k="retries" min={0} max={50} />
        </Row>
      </Section>
      <Section title={t('Speed')}>
        <Row label={t('Overall speed limit')} help={t('0 = no limit.')} htmlFor="set-speedLimit">
          <NumberField k="speedLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
        </Row>
      </Section>
      <SiteLimits s={s} />
    </>
  );
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Queue({ s }: { s: Settings }) {
  return (
    <>
      <Section title={t('Queue')}>
        <Row label={t('Downloads at the same time')} htmlFor="set-maxConcurrent">
          <NumberField k="maxConcurrent" min={1} max={32} width={100} />
        </Row>
        <Toggle k="sequential" label={t('One download at a time')} />
        <Toggle k="quickSmallFiles" label={t('Let small files skip the queue')} help={t('Files up to 10 MB get extra slots.')} />
        <Row label={t('Retry failed downloads automatically')} help={t('Minutes between tries; 0 = off.')} htmlFor="set-autoRetryMinutes">
          <Flex direction="row" spacing={2} alignItems="center">
            <NumberField k="autoRetryMinutes" min={0} max={1440} width={110} suffix={t('min')} />
            <NumberField k="autoRetryMax" min={1} max={100} width={110} suffix={t('times')} />
          </Flex>
        </Row>
        <Toggle k="resumeOnStartup" label={t('Continue unfinished downloads when Segirt starts')} />
      </Section>
      <Section title={t('Scheduler')} description={t('Starts downloads added with “With the scheduler” (or all paused ones) at a set time.')}>
        <Toggle k="schedulerEnabled" label={t('Use the scheduler')} />
        <Row label={t('Start at')}>
          <TextSetting value={s.schedulerStart} width={110} onCommit={(v) => patchSettings({ schedulerStart: v })} />
        </Row>
        <Row label={t('Stop at')}>
          <Flex direction="row" spacing={2} alignItems="center">
            <Switch checked={s.schedulerStopEnabled} onChange={(e) => patchSettings({ schedulerStopEnabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Stop at') } }} />
            <TextSetting value={s.schedulerStop} width={110} onCommit={(v) => patchSettings({ schedulerStop: v })} />
          </Flex>
        </Row>
        <Row label={t('Days')}>
          <ToggleButtonGroup
            size="small"
            value={s.schedulerDays}
            onChange={(_, v: number[]) => patchSettings({ schedulerDays: [...v].sort() })}
            aria-label={t('Days')}
          >
            {DAYS.map((d, i) => (
              <ToggleButton key={d} value={i} sx={{ px: 2 }}>
                {t(d)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Row>
        <Row label={t('Which downloads')}>
          <Select value={s.schedulerScope} onChange={(e) => patchSettings({ schedulerScope: e.target.value as Settings['schedulerScope'] })} sx={{ width: 240 }}>
            <MenuItem value="later">{t('Only scheduled ones')}</MenuItem>
            <MenuItem value="all">{t('All paused downloads')}</MenuItem>
          </Select>
        </Row>
      </Section>
      <Section title={t('When the queue finishes')} description={t('Off by default. Segirt waits 60 seconds and shows a countdown you can cancel. A failed or paused download cancels it. Programs are never forced to close.')}>
        <Row label={t('Action')} htmlFor="set-whenDone">
          <Select id="set-whenDone" value={s.whenDone} onChange={(e) => patchSettings({ whenDone: e.target.value as Settings['whenDone'] })} sx={{ width: 240 }}>
            {['nothing', 'sleep', 'shutdown', 'restart', 'quit'].map((a) => (
              <MenuItem key={a} value={a}>
                {powerLabel(a)}
              </MenuItem>
            ))}
          </Select>
        </Row>
        <Toggle k="preventSleep" label={t('Keep the computer awake while downloading')} />
      </Section>
    </>
  );
}

function BrowserSection({ s }: { s: Settings }) {
  const bridge = useApp((x) => x.bridge);
  const [browsers, setBrowsers] = useState<Browser[]>([]);
  useEffect(() => {
    api.browserList().then(setBrowsers).catch(() => setBrowsers([]));
    if (!s.extensionSetupDone) patchSettings({ extensionSetupDone: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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

function About() {
  const version = useApp((s) => s.version);
  return (
    <Section title="Segirt" description={t('Version {v}', { v: version })}>
      <Typography variant="body2" sx={{ mb: 2 }}>
        {t('Segirt is free software under the GNU General Public License, version 3 or later. It is based on Multron Download Manager by the Multron Community.')}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {t('Segirt is not made by or affiliated with the Multron Community. The license, the UnRAR exception and third-party notices are in the installation folder.')}
      </Typography>
    </Section>
  );
}

export function SettingsView({ section, onSection }: { section: SettingsSection; onSection: (s: SettingsSection) => void }) {
  const s = useApp((x) => x.settings);
  if (!s) return null;
  return (
    <Flex direction="row" sx={{ height: '100%', minHeight: 0 }}>
      <Box component="nav" aria-label={t('Settings')} sx={{ width: 232, flexShrink: 0, p: 4, pt: 6 }}>
        <List disablePadding>
          {SECTIONS.map((x) => (
            <ListItemButton key={x.id} selected={section === x.id} onClick={() => onSection(x.id)} sx={{ gap: 2.5, py: 1.5, mb: 0.5 }} aria-current={section === x.id ? 'page' : undefined}>
              <x.icon size={17} />
              <Typography variant="body1" sx={{ fontWeight: section === x.id ? 650 : 500 }}>
                {t(x.label)}
              </Typography>
            </ListItemButton>
          ))}
        </List>
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, overflowY: 'auto', p: 6, pl: 2 }}>
        <Box sx={{ maxWidth: 900 }}>
          {section === 'general' && <General s={s} />}
          {section === 'downloads' && <Folders s={s} />}
          {section === 'connections' && <Connections s={s} />}
          {section === 'queue' && <Queue s={s} />}
          {section === 'browser' && <BrowserSection s={s} />}
          {section === 'about' && <About />}
        </Box>
      </Box>
    </Flex>
  );
}
