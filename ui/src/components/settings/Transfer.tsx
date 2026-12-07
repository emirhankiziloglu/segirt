// Owner: settings-network agent. Section: transfer (speed limit, away, battery).
import { t } from '../../lib/i18n';
import { NumberField, Row, Section, Toggle, useSettings } from './kit';
import { DayPicker, TimeField } from './Scheduler';

export function TransferSettings() {
  const s = useSettings();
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
      <Toggle
        k="pauseOnBattery"
        label={t('Pause downloads on battery')}
        help={t('When a laptop is unplugged, running and queued downloads pause, and they continue by themselves when it is plugged in again.')}
      />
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
    </>
  );
}
