// Owner: settings-app agent. Section: backup (export, import, automatic backups, reset all settings).
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, MenuItem, Select, Switch, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ask, save } from '@tauri-apps/plugin-dialog';
import { Archive, Download, FolderOpen, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import type { BackupFile, Settings } from '../../types';
import { api, errorText } from '../../lib/api';
import { bytes } from '../../lib/format';
import { locale, t } from '../../lib/i18n';
import { patchSettings, run, saveSettings, toast, useApp } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberInput, Row, Section, TextSetting, pickFile, pickFolder, useSettings } from './kit';

const PRESETS: { id: string; label: string; count: number; unit: Settings['autoBackupUnit'] }[] = [
  { id: 'week', label: 'Every week', count: 1, unit: 'week' },
  { id: 'month', label: 'Every month', count: 1, unit: 'month' },
  { id: 'month3', label: 'Every 3 months', count: 3, unit: 'month' },
  { id: 'month6', label: 'Every 6 months', count: 6, unit: 'month' }
];

const when = (ms: number) => new Date(ms).toLocaleString(locale());

export function BackupSettings() {
  const s = useSettings();
  const [secrets, setSecrets] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dir, setDir] = useState('');
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [backingUp, setBackingUp] = useState(false);
  const [customPeriod, setCustomPeriod] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, list] = await api.autoBackups();
      setDir(d);
      setFiles(list);
    } catch {
      setFiles([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!s) return null;

  async function exportBackup() {
    const path = await save({ defaultPath: `segirt-backup-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] }).catch(() => null);
    if (!path) return;
    setBusy(true);
    await run(() => api.backupExport(path, secrets), t('Backup saved'));
    setBusy(false);
  }

  async function importBackup() {
    const path = await pickFile([{ name: 'JSON', extensions: ['json'] }]);
    if (!path) return;
    const yes = await ask(t('Restore this backup? Your current settings are replaced by the ones in the file, and downloads from the file that are not in the list yet are added.'), {
      title: t('Restore backup'),
      kind: 'warning',
      okLabel: t('Restore'),
      cancelLabel: t('Cancel')
    }).catch(() => false);
    if (!yes) return;
    setBusy(true);
    try {
      const [added, restored] = await api.backupImport(path);
      await saveSettings(restored);
      toast('success', t('Backup restored. {count} downloads were added to the list.', { count: added }));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function resetAll() {
    const yes = await ask(
      t('Reset every setting to its default? Your downloads, download history and the connection to the browser extension stay, but site logins, rules, categories, feeds and keys are removed. Save a backup first if you may want them back.'),
      { title: t('Reset all settings'), kind: 'warning', okLabel: t('Reset'), cancelLabel: t('Cancel') }
    ).catch(() => false);
    if (!yes) return;
    try {
      const fresh = await api.resetSettings();
      await saveSettings(fresh);
      toast('success', t('All settings were reset'));
    } catch (e) {
      toast('error', errorText(e));
    }
  }

  async function backupNow() {
    setBackingUp(true);
    try {
      await api.autoBackupNow();
      toast('success', t('Backup saved'));
      await load();
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBackingUp(false);
    }
  }

  async function browseDir() {
    const picked = await pickFolder(s!.autoBackupDir || dir || undefined);
    if (picked) patchSettings({ autoBackupDir: picked });
  }

  const preset = PRESETS.find((p) => p.count === s.autoBackupCount && p.unit === s.autoBackupUnit)?.id ?? 'custom';
  const showCustom = preset === 'custom' || customPeriod;
  const off = !s.autoBackup;

  return (
    <>
      <Section title={t('Backup & restore')} description={t('Save your settings, categories, rules, site logins, the download list and the download history into one file, and restore them later or on another computer.')}>
        <Row label={t('Create a backup')} help={t('Saves everything into a .json file.')}>
          <Button variant="contained" startIcon={<Download size={16} />} disabled={busy} onClick={exportBackup}>
            {t('Save backup…')}
          </Button>
        </Row>
        <Box sx={{ pb: 3 }}>
          <FormControlLabel
            control={<Checkbox checked={secrets} onChange={(e) => setSecrets(e.target.checked)} />}
            label={
              <Box>
                <Typography variant="body2">{t('Include passwords and keys')}</Typography>
                <Typography variant="body2" sx={{ color: 'warning.main' }}>
                  {t('They are written into the file as plain text, so keep the file safe. Without this, saved passwords stay only on this computer.')}
                </Typography>
              </Box>
            }
            sx={{ alignItems: 'flex-start', m: 0, '& .MuiCheckbox-root': { pt: 0.5 } }}
          />
        </Box>
        <Row label={t('Restore a backup')} help={t('Replaces the settings and adds the downloads that are missing from the list.')}>
          <Button variant="outlined" startIcon={<Upload size={16} />} disabled={busy} onClick={importBackup}>
            {t('Open backup…')}
          </Button>
        </Row>
        <Row label={t('Reset all settings')} help={t('Puts every setting back to its default. Downloads, history and the browser extension connection stay.')}>
          <Button variant="outlined" color="error" startIcon={<RotateCcw size={16} />} onClick={resetAll}>
            {t('Reset…')}
          </Button>
        </Row>
      </Section>

      <Section title={t('Automatic backup')} description={t('Off by default. Saves a backup by itself on a schedule, without passwords and keys.')} action={<AutoBackupSwitch />}>
        <Row label={t('Schedule')} disabled={off}>
          <ToggleButtonGroup
            exclusive
            size="small"
            disabled={off}
            aria-label={t('Schedule')}
            value={showCustom ? 'custom' : preset}
            onChange={(_, v: string | null) => {
              if (!v) return;
              if (v === 'custom') return setCustomPeriod(true);
              const p = PRESETS.find((x) => x.id === v)!;
              setCustomPeriod(false);
              patchSettings({ autoBackupCount: p.count, autoBackupUnit: p.unit });
            }}
          >
            {PRESETS.map((p) => (
              <ToggleButton key={p.id} value={p.id} sx={{ px: 3 }}>
                {t(p.label)}
              </ToggleButton>
            ))}
            <ToggleButton value="custom" sx={{ px: 3 }}>
              {t('Custom')}
            </ToggleButton>
          </ToggleButtonGroup>
        </Row>
        {showCustom && (
          <Row label={t('Every')} disabled={off}>
            <Flex direction="row" alignItems="center" spacing={2}>
              <NumberInput value={s.autoBackupCount} min={1} max={120} width={84} disabled={off} ariaLabel={t('Every')} onCommit={(n) => patchSettings({ autoBackupCount: n })} />
              <Select value={s.autoBackupUnit} disabled={off} onChange={(e) => patchSettings({ autoBackupUnit: e.target.value as Settings['autoBackupUnit'] })} sx={{ width: 130 }}>
                <MenuItem value="day">{t('days')}</MenuItem>
                <MenuItem value="week">{t('weeks')}</MenuItem>
                <MenuItem value="month">{t('months')}</MenuItem>
                <MenuItem value="year">{t('years')}</MenuItem>
              </Select>
            </Flex>
          </Row>
        )}
        <Row label={t('Keep the last')} help={t('Older backups are deleted.')} disabled={off}>
          <NumberInput value={s.autoBackupKeep} min={1} max={100} width={110} disabled={off} suffix={t('backups')} ariaLabel={t('Keep the last')} onCommit={(n) => patchSettings({ autoBackupKeep: n })} />
        </Row>
        <Row label={t('Backup folder')} disabled={off}>
          <Flex direction="row" spacing={2}>
            <TextSetting value={s.autoBackupDir} placeholder={dir} width={280} disabled={off} ariaLabel={t('Backup folder')} onCommit={(v) => patchSettings({ autoBackupDir: v })} />
            <Button variant="outlined" disabled={off} startIcon={<FolderOpen size={16} />} onClick={browseDir}>
              {t('Browse')}
            </Button>
          </Flex>
        </Row>
        <Row label={t('Back up now')} help={files.length ? t('Last backup: {date}', { date: when(files[0].created) }) : t('No backups yet.')}>
          <Flex direction="row" spacing={2}>
            <Button variant="outlined" disabled={backingUp} startIcon={backingUp ? <RefreshCw size={16} /> : <Download size={16} />} onClick={backupNow}>
              {t('Back up now')}
            </Button>
            {dir && (
              <Button variant="text" startIcon={<FolderOpen size={16} />} onClick={() => api.openPath(dir).catch(() => toast('info', t('No backups yet.')))}>
                {t('Open folder')}
              </Button>
            )}
          </Flex>
        </Row>
        {files.length > 0 && (
          <Box sx={{ pb: 1 }}>
            <Box sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}`, borderRadius: 2.5, maxHeight: 200, overflowY: 'auto' })}>
              {files.map((b) => (
                <Flex
                  key={b.path}
                  direction="row"
                  alignItems="center"
                  spacing={3}
                  title={b.path}
                  sx={(th) => ({ px: 3, height: 38, '& + &': { borderTop: `1px solid ${th.vars.palette.line.main}` } })}
                >
                  <Archive size={15} />
                  <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
                    {when(b.created)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" className="tabular-nums">
                    {bytes(b.size)}
                  </Typography>
                </Flex>
              ))}
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
              {t('Restore one with Open backup… above.')}
            </Typography>
          </Box>
        )}
      </Section>
    </>
  );
}

function AutoBackupSwitch() {
  const on = useApp((x) => !!x.settings?.autoBackup);
  return <Switch checked={on} slotProps={{ input: { 'aria-label': t('Automatic backup') } }} onChange={(e) => void patchSettings({ autoBackup: e.target.checked })} />;
}
