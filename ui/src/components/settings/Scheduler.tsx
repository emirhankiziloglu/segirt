// Owner: settings-network agent. Sections: scheduler (queue, schedule, alternative speed limits).
import { Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import type { Settings } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberField, Row, Section, SelectKey, Toggle, useSettings } from './kit';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** HH:MM input that commits when a full valid time has been chosen. */
function TimeField({ k, disabled, label }: { k: 'schedulerStart' | 'schedulerStop' | 'altScheduleFrom' | 'altScheduleTo'; disabled?: boolean; label: string }) {
  const s = useSettings();
  if (!s) return null;
  return (
    <TextField
      type="time"
      value={s[k]}
      disabled={disabled}
      sx={{ width: 130 }}
      onChange={(e) => e.target.value && patchSettings({ [k]: e.target.value } as Partial<Settings>)}
      slotProps={{ htmlInput: { 'aria-label': label } }}
    />
  );
}

function DayPicker({ k, disabled }: { k: 'schedulerDays' | 'altScheduleDays'; disabled?: boolean }) {
  const s = useSettings();
  if (!s) return null;
  return (
    <ToggleButtonGroup
      size="small"
      disabled={disabled}
      value={s[k]}
      onChange={(_, v: number[]) => patchSettings({ [k]: [...v].sort() } as Partial<Settings>)}
      aria-label={t('Days')}
    >
      {DAYS.map((d, i) => (
        <ToggleButton key={d} value={i} sx={{ px: 2 }}>
          {t(d)}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

export function SchedulerSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section title={t('Queue')}>
        <Toggle
          k="sequential"
          label={t('Sequential download (one at a time)')}
          help={t('Direct and media downloads start one after another in queue order. Reorder them with the arrows on queued downloads. Same as the “One at a time” button at the top.')}
        />
        <Row
          label={t('Simultaneous downloads')}
          help={t('How many direct/media downloads run at once; the rest wait in the queue. Torrents are not limited.')}
          htmlFor="set-maxConcurrent"
        >
          <NumberField k="maxConcurrent" min={1} max={32} width={100} />
        </Row>
        <Toggle
          k="quickSmallFiles"
          label={t('Don’t make small files wait')}
          help={t('On by default. Files under 10 MB start at once even when all download slots are busy. Up to 4 such files can run on top of the limit above.')}
        />
        <Row
          label={t('Try failed downloads again automatically')}
          help={t(
            'Failed downloads are started again after the waiting time, as often as set. Downloads that failed for a reason a retry cannot fix (not found, login, CAPTCHA, SHA-256, threat) are left alone. 0 minutes = off.'
          )}
          htmlFor="set-autoRetryMinutes"
        >
          <Flex direction="row" spacing={2} alignItems="center">
            <NumberField k="autoRetryMinutes" min={0} max={1440} width={120} suffix={t('min')} />
            <NumberField k="autoRetryMax" min={1} max={50} width={120} suffix={t('times')} disabled={!s.autoRetryMinutes} />
          </Flex>
        </Row>
        <Toggle k="resumeOnStartup" label={t('Continue unfinished downloads when Segirt starts')} />
      </Section>

      <Section
        title={t('Download scheduler')}
        description={t(
          'Off by default. At the start time the queue starts by itself, for example at night when the line is free. With “Download later” in the new download window you put downloads into this queue without starting them.'
        )}
      >
        <Toggle k="schedulerEnabled" label={t('Start and stop downloads on a schedule')} />
        <Row label={t('Start at')} disabled={!s.schedulerEnabled}>
          <TimeField k="schedulerStart" label={t('Start at')} disabled={!s.schedulerEnabled} />
        </Row>
        <Row label={t('Stop at')} disabled={!s.schedulerEnabled}>
          <Flex direction="row" spacing={2} alignItems="center">
            <Switch
              checked={s.schedulerStopEnabled}
              disabled={!s.schedulerEnabled}
              onChange={(e) => patchSettings({ schedulerStopEnabled: e.target.checked })}
              slotProps={{ input: { 'aria-label': t('Stop at') } }}
            />
            <TimeField k="schedulerStop" label={t('Stop at')} disabled={!s.schedulerEnabled || !s.schedulerStopEnabled} />
          </Flex>
        </Row>
        <Row label={t('Days')} disabled={!s.schedulerEnabled}>
          <DayPicker k="schedulerDays" disabled={!s.schedulerEnabled} />
        </Row>
        <Row label={t('Which downloads')} disabled={!s.schedulerEnabled} htmlFor="set-schedulerScope">
          <SelectKey
            k="schedulerScope"
            width={320}
            disabled={!s.schedulerEnabled}
            options={[
              { value: 'later', label: t('Only downloads added with “Download later”') },
              { value: 'all', label: t('Every paused download') }
            ]}
          />
        </Row>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 2 }}>
          {t('The queue keeps its order and runs as many downloads at once as Connection → simultaneous downloads allows. “When downloads finish” can shut down or put the computer to sleep afterwards.')}
        </Typography>
      </Section>

      <Section title={t('Speed limits')} description={t('Apply to every download and torrent while active. 0 = unlimited.')}>
        <Toggle k="altSpeedEnabled" label={t('Use alternative speed limits now')} help={t('Same as the turtle button in the status bar.')} />
        <Row label={t('Alternative download limit (KB/s)')} htmlFor="set-altDownloadLimit">
          <NumberField k="altDownloadLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
        </Row>
        <Row label={t('Alternative upload limit (KB/s)')} htmlFor="set-altUploadLimit">
          <NumberField k="altUploadLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
        </Row>
      </Section>

      <Section title={t('Schedule')} description={t('A range that ends earlier than it starts runs over midnight.')}>
        <Toggle k="altScheduleEnabled" label={t('Switch to alternative limits automatically')} help={t('For example during working hours or at night.')} />
        <Row label={t('From')} disabled={!s.altScheduleEnabled}>
          <TimeField k="altScheduleFrom" label={t('From')} disabled={!s.altScheduleEnabled} />
        </Row>
        <Row label={t('To')} disabled={!s.altScheduleEnabled}>
          <TimeField k="altScheduleTo" label={t('To')} disabled={!s.altScheduleEnabled} />
        </Row>
        <Row label={t('Days')} disabled={!s.altScheduleEnabled}>
          <DayPicker k="altScheduleDays" disabled={!s.altScheduleEnabled} />
        </Row>
      </Section>
    </>
  );
}
