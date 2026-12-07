// Owner: settings-files agent. Sections: automation (when downloads finish).
import type { Settings } from '../../types';
import { t } from '../../lib/i18n';
import { powerLabel } from '../StatusBar';
import { NumberField, Row, Section, SelectKey, TextKey, Toggle } from './kit';

export function AutomationSettings() {
  return (
    <>
      <Section title={t('When the queue finishes')} description={t('Off by default. Segirt waits 60 seconds and shows a countdown you can cancel. A failed or paused download cancels it. Programs are never forced to close.')}>
        <Row label={t('Action')} htmlFor="set-whenDone">
          <SelectKey<Settings['whenDone']> k="whenDone" options={(['nothing', 'sleep', 'shutdown', 'restart', 'quit'] as const).map((a) => ({ value: a, label: powerLabel(a) }))} />
        </Row>
        <Toggle k="preventSleep" label={t('Keep the computer awake while downloading')} />
      </Section>
      <Section title={t('When a download finishes')}>
        <Toggle k="openFolderWhenDone" label={t('Open the folder when a download finishes')} help={t('Shows the finished file in its folder. When many downloads finish together, each folder opens only once a minute.')} />
        <Row label={t('Remove finished downloads from the list after (days)')} help={t('1 day by default. The list is for what is downloading: finished downloads stay in the Library and their files stay where they are. Seeding torrents are kept. 0 = never.')} htmlFor="set-autoClearDays">
          <NumberField k="autoClearDays" min={0} max={3650} width={110} />
        </Row>
        <Row label={t('Run a program when a download finishes')} help={t('Placeholders: {file}, {dir}, {name}, {url}. Example: an antivirus scan or a script that moves the file.')} htmlFor="set-onCompleteCommand">
          <TextKey k="onCompleteCommand" width={380} mono placeholder={'"C:\\Tools\\scan.exe" {file}'} />
        </Row>
      </Section>
    </>
  );
}
