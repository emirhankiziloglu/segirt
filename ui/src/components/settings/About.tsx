// Owner: settings-app agent. Sections: about.
import { Typography } from '@mui/material';
import { t } from '../../lib/i18n';
import { useApp } from '../../lib/store';
import { Section } from './kit';

export function AboutSettings() {
  const version = useApp((s) => s.version);
  return (
    <Section title="Segirt" description={t('Version {v}', { v: version })}>
      <Typography variant="body2" sx={{ mb: 2 }}>
        {t('Segirt is free software under the GNU General Public License, version 3 or later. It is based on Multron Download Manager by the Multron Community.')}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {t('Segirt is not made by or affiliated with the Multron Community. The license, the UnRAR exception and third-party notices are in the installation folder.')}
      </Typography>
    </Section>
  );
}
