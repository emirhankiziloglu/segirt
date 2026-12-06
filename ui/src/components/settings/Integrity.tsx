// Owner: settings-files agent. Section: integrity (SHA-256).
import { Typography } from '@mui/material';
import { t } from '../../lib/i18n';
import { Section, Toggle } from './kit';

export function IntegritySettings() {
  return (
    <Section title={t('Integrity (SHA-256)')}>
      <Toggle k="askSha256" label={t('Ask for a SHA-256 before every download')} help={t('The New Task dialog asks for the expected SHA-256 of each file (browser downloads open the dialog too). When the download finishes the file is hashed and compared automatically; a mismatch marks the download as failed.')} />
      <Toggle k="autoDetectSha256" label={t('Find checksums automatically')} help={t('Looks for "<file>.sha256", "SHA256SUMS" and similar files next to the download and fills the expected hash in for you.')} />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 3 }}>
        {t('Torrents are always verified piece by piece with the hashes in the torrent itself.')}
      </Typography>
    </Section>
  );
}
