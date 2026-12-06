// Owner: settings-app agent. Section: notifications (upstream "Shutdown" group: notifications, sounds, notices).
// The clipboard monitor and the browser download progress window live in Files and Browser, where upstream groups them.
import { Button, Switch } from '@mui/material';
import { Play } from 'lucide-react';
import { t } from '../../lib/i18n';
import { Flex } from '../Flex';
import type { Settings } from '../../types';
import { patchSettings, useApp } from '../../lib/store';
import { Row, Section, Toggle, useSettings } from './kit';

/** The short chime played when a download finishes (or a lower tone when it fails). */
export function doneSound(failed = false) {
  try {
    const ctx = new AudioContext();
    const notes = failed ? [523.25, 392] : [659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = failed ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      const at = ctx.currentTime + i * 0.13;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + (i === notes.length - 1 ? 0.6 : 0.25));
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.65);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1500);
  } catch {
    // no audio device
  }
}

function TestButton({ failed }: { failed?: boolean }) {
  return (
    <Button size="small" variant="outlined" startIcon={<Play size={13} />} onClick={() => doneSound(failed)}>
      {t('Test')}
    </Button>
  );
}

export function NoticesSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section title={t('Notifications')}>
        <Toggle k="notifications" label={t('Show notifications')} help={t('When downloads finish, fail or a SHA-256 check completes.')} />
      </Section>
      <Section title={t('Sounds')}>
        <Row label={t('Play a sound when a download finishes')} help={t('On by default. A short chime plays when a download is complete.')} htmlFor="set-soundOnComplete">
          <Flex direction="row" alignItems="center" spacing={3}>
            <TestButton />
            <SwitchKey k="soundOnComplete" />
          </Flex>
        </Row>
        <Row label={t('Play a sound when a download fails')} help={t('A lower tone plays when a download fails.')} htmlFor="set-soundOnFail">
          <Flex direction="row" alignItems="center" spacing={3}>
            <TestButton failed />
            <SwitchKey k="soundOnFail" />
          </Flex>
        </Row>
      </Section>
      <Section title={t('Notices')}>
        <Toggle
          k="downloadNotices"
          label={t('Show a notice when a download starts or ends')}
          help={t('A card in the corner of the screen when a download starts, finishes or fails, also when Segirt is in the background or minimized.')}
        />
        <Toggle
          k="inAppNotices"
          label={t('Also show notices inside the window')}
          help={t('Off by default. While the window is in front, the cards appear inside it instead of the corner of the screen.')}
        />
      </Section>
    </>
  );
}

function SwitchKey({ k }: { k: keyof Settings }) {
  const on = useApp((s) => !!s.settings?.[k]);
  return <Switch id={`set-${String(k)}`} checked={on} onChange={(e) => patchSettings({ [k]: e.target.checked } as Partial<Settings>)} />;
}
