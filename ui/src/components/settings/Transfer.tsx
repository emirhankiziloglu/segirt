// Owner: settings-network agent. Section: transfer (speed limit, away, battery, data use).
import { Button, Typography } from '@mui/material';
import { t } from '../../lib/i18n';
import { bytes } from '../../lib/format';
import { patchSettings, useApp } from '../../lib/store';
import { MoreOptions, NumberField, Row, Section, Toggle, useSettings } from './kit';
import { DayPicker, TimeField } from './Scheduler';

export function TransferSettings() {
  const s = useSettings();
  const month = useApp((x) => x.stats?.monthBytes ?? 0);
  if (!s) return null;
  return (
    <>
    <Section title={t('Speed')}>
      <Row
        label={t('Global download speed limit (KB/s)')}
        help={t('0 = unlimited (use the full line). Applies to direct and media downloads; torrents have their own limits.')}
        htmlFor="set-speedLimit"
      >
        <NumberField k="speedLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
      </Row>
      <Toggle
        k="smartShare"
        label={t('Share the line by itself')}
        help={t('While you are in a call (Discord, Teams, Zoom…), listening to music or watching a video, downloads leave just enough of the line for it and use the rest. When a full-screen game starts during a download, Segirt asks what to do, because online games lag on a busy line.')}
      />
      {s.smartShare && Object.keys(s.shareGameChoices ?? {}).length > 0 && (
        <Row
          label={t('Remembered games')}
          help={Object.entries(s.shareGameChoices)
            .map(([g, c]) => `${g}: ${c === 'pause' ? t('pause') : c === 'slow' ? t('slow down') : t('carry on')}`)
            .join(' · ')}
        >
          <Button size="small" onClick={() => void patchSettings({ shareGameChoices: {} })}>
            {t('Ask again')}
          </Button>
        </Row>
      )}
      <Toggle
        k="pauseOnBattery"
        label={t('Pause downloads on battery')}
        help={t('When a laptop is unplugged, running and queued downloads pause, and they continue by themselves when it is plugged in again.')}
      />
      <MoreOptions inside>
      <Toggle
        k="fullSpeedWhenAway"
        label={t('Full speed while you are away')}
        help={t(
          'When nobody has used the keyboard or mouse for a while, the global limit and slow mode are lifted, and they come back as soon as you return. Limits set on a single download or a site stay.'
        )}
      />
      {s.fullSpeedWhenAway && (
        <Row label={t('Away after (minutes)')} htmlFor="set-awayMinutes">
          <NumberField k="awayMinutes" min={1} max={240} width={120} />
        </Row>
      )}
      </MoreOptions>
    </Section>

    <MoreOptions>
    <Section
      title={t('Data use')}
      description={t('For mobile data, a phone hotspot or a line with a monthly quota. Downloads you resume yourself are not stopped again.')}
    >
      <Toggle
        k="pauseOnMetered"
        label={t('Pause downloads on a metered connection')}
        help={t('Windows marks mobile data and phone hotspots as metered (Settings → Network). Downloads pause when you switch to one and continue on a normal connection.')}
      />
      <Row
        label={t('Monthly download limit (GB)')}
        help={t('Downloads pause when this much was downloaded in a calendar month and continue in the next month. 0 = no limit. Counted by Segirt only, close but not byte exact.')}
        htmlFor="set-dataCapGb"
      >
        <NumberField k="dataCapGb" min={0} max={100_000} width={140} suffix="GB" />
      </Row>
      <Typography variant="caption" color="text.secondary" component="p" className="tabular-nums" sx={{ mt: 1 }}>
        {t('Downloaded this month: {size}', { size: bytes(month) })}
      </Typography>
    </Section>

    <Section
      title={t('Slow mode')}
      description={t('Slow mode keeps part of your line free for calls, games or video while downloads go on. Turn it on with one click on the speed button in the status bar, for a while or until you turn it off.')}
    >
      <Toggle k="altSpeedEnabled" label={t('Slow mode is on')} />
      <Row label={t('Download limit in slow mode (KB/s)')} help={t('0 = no limit.')} htmlFor="set-altDownloadLimit">
        <NumberField k="altDownloadLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
      </Row>
      <Row label={t('Upload limit in slow mode (KB/s)')} help={t('Torrents only.')} htmlFor="set-altUploadLimit">
        <NumberField k="altUploadLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
      </Row>
      <Toggle k="altScheduleEnabled" label={t('Turn slow mode on by itself at set hours')} help={t('For example during working hours. A range that ends earlier than it starts runs over midnight.')} />
      {s.altScheduleEnabled && (
        <>
          <Row label={t('From')}>
            <TimeField k="altScheduleFrom" label={t('From')} />
          </Row>
          <Row label={t('To')}>
            <TimeField k="altScheduleTo" label={t('To')} />
          </Row>
          <Row label={t('Days')}>
            <DayPicker k="altScheduleDays" />
          </Row>
        </>
      )}
    </Section>
    </MoreOptions>
    </>
  );
}
