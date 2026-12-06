// Owner: settings-files agent. Sections: automation (when downloads finish).
import type { Settings } from '../../types';
import { t } from '../../lib/i18n';
import { powerLabel } from '../StatusBar';
import { Row, Section, SelectKey, Toggle } from './kit';

export function AutomationSettings() {
  return (
    <Section title={t('When the queue finishes')} description={t('Off by default. Segirt waits 60 seconds and shows a countdown you can cancel. A failed or paused download cancels it. Programs are never forced to close.')}>
      <Row label={t('Action')} htmlFor="set-whenDone">
        <SelectKey<Settings['whenDone']> k="whenDone" options={(['nothing', 'sleep', 'shutdown', 'restart', 'quit'] as const).map((a) => ({ value: a, label: powerLabel(a) }))} />
      </Row>
      <Toggle k="preventSleep" label={t('Keep the computer awake while downloading')} />
    </Section>
  );
}
