// Owner: settings-network agent. Sections: scheduler (queue and schedule).
import { MenuItem, Select, Switch, ToggleButton, ToggleButtonGroup } from '@mui/material';
import type { Settings } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberField, Row, Section, TextSetting, Toggle, useSettings } from './kit';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function SchedulerSettings() {
  const s = useSettings();
  if (!s) return null;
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
          <ToggleButtonGroup size="small" value={s.schedulerDays} onChange={(_, v: number[]) => patchSettings({ schedulerDays: [...v].sort() })} aria-label={t('Days')}>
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
    </>
  );
}
