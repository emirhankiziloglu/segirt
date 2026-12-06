// Owner: settings-app agent. Sections: appearance, general (startup & shutdown, notifications).
import { MenuItem, Select, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Row, Section, Toggle, useSettings } from './kit';

export function AppearanceSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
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
  );
}

export function GeneralSettings() {
  return (
    <>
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
