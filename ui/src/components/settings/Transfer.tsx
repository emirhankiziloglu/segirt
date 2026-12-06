// Owner: settings-network agent. Section: transfer (speed limit, away, battery).
import { t } from '../../lib/i18n';
import { NumberField, Row, Section, Toggle, useSettings } from './kit';

export function TransferSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <Section title={t('Speed')} description={t('Slower limits for certain hours are in Speed Scheduler.')}>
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
          'When nobody has used the keyboard or mouse for a while, the global and the alternative download limits are lifted, and they come back as soon as you return. Limits set on a single download or a site stay.'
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
  );
}
