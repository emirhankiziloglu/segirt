// Owner: settings-files agent. Section: virustotal (API key and button).
import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { Globe, Lock } from 'lucide-react';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { Section, TextSetting, Toggle, useSettings } from './kit';

function Mode({ icon, title, body, active }: { icon: React.ReactNode; title: string; body: string; active: boolean }) {
  return (
    <Box sx={(th) => ({ p: 3, borderRadius: '10px', border: `1px solid ${active ? th.vars.palette.primary.main : th.vars.palette.line.main}`, bgcolor: active ? th.vars.palette.background.muted : 'transparent' })}>
      <Typography variant="subtitle2" sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        {icon}
        {title}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {body}
      </Typography>
    </Box>
  );
}

export function VirusTotalSettings() {
  const s = useSettings();
  const [show, setShow] = useState(false);
  if (!s) return null;
  const hasKey = !!s.virustotalKey?.trim();
  return (
    <Section title={t('VirusTotal')} description={t('Check a finished download with more than 70 antivirus engines on VirusTotal. Only the file’s SHA-256 fingerprint is sent first. If VirusTotal does not know the file yet, you are asked before it is uploaded. Get a free API key on virustotal.com (your profile → API key); it allows 4 checks a minute and 500 a day.')}>
      <Flex direction="row" spacing={2} sx={{ maxWidth: 620 }}>
        <Box sx={{ flex: 1 }}>
          <TextSetting value={s.virustotalKey ?? ''} width="100%" mono password={!show} placeholder={t('VirusTotal API key')} ariaLabel={t('VirusTotal API key')} onCommit={(v) => patchSettings({ virustotalKey: v.trim() })} />
        </Box>
        <Button variant="outlined" onClick={() => setShow(!show)}>
          {show ? t('Hide') : t('Show')}
        </Button>
      </Flex>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2, maxWidth: 680, mt: 3, mb: 2 }}>
        <Mode active={!hasKey} icon={<Globe size={14} />} title={t('Without a key')} body={t('The button opens the file’s page on virustotal.com in your browser. Only its fingerprint is sent; if VirusTotal knows the file, the results show right away.')} />
        <Mode active={hasKey} icon={<Lock size={14} />} title={t('With a key')} body={t('The results show inside Segirt, and a file VirusTotal does not know yet can be uploaded after you agree.')} />
      </Box>
      <Toggle k="virustotalButton" label={t('Show the VirusTotal button')} help={t('On by default. Finished downloads get a VirusTotal button, with or without a key.')} />
    </Section>
  );
}
