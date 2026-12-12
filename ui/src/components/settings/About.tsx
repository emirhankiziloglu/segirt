// Owner: settings-app agent. Sections: about, updates.
import { useEffect, useState } from 'react';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
import { Code, Download, RefreshCw, Scale, ScrollText, SquareArrowOutUpRight } from 'lucide-react';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { toast, useApp } from '../../lib/store';
import type { UpdateView } from '../../types';
import { Flex } from '../Flex';
import { SegirtMark } from '../common';
import { Section, Toggle } from './kit';

/** Updates from Segirt's GitHub releases: check, download, install and restart. */
function Updates() {
  const [u, setU] = useState<UpdateView | null>(null);
  const busy = u?.status === 'checking' || u?.status === 'downloading' || u?.status === 'installing';

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .updateStatus()
        .then((v) => alive && setU(v))
        .catch(() => {});
    load();
    const timer = setInterval(load, busy ? 500 : 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [busy]);

  if (!u) return null;

  async function check() {
    try {
      setU(await api.updateCheck());
    } catch (e) {
      toast('error', errorText(e));
      setU(await api.updateStatus());
    }
  }
  async function install() {
    try {
      // On success Segirt closes here and the new version starts by itself.
      await api.updateInstall();
    } catch (e) {
      toast('error', errorText(e));
      setU(await api.updateStatus());
    }
  }

  if (u.how === 'store') {
    return (
      <Section title={t('Updates')}>
        <Typography variant="body2" color="text.secondary">
          {t('This copy comes from the Microsoft Store, which keeps it up to date.')}
        </Typography>
      </Section>
    );
  }

  const canInstall = u.how === 'setup' || u.how === 'portable';
  const when = u.checkedAt ? new Date(u.checkedAt).toLocaleString() : null;
  const pct = u.progress != null ? Math.round(u.progress * 100) : null;

  return (
    <Section title={t('Updates')} description={t('New versions come from Segirt\'s GitHub releases and are checked against their published SHA-256 before anything changes.')}>
      <Box sx={{ mb: 3 }}>
        {u.status === 'downloading' ? (
          <>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {t('Downloading Segirt {v}… {p}%', { v: u.latest ?? '', p: pct ?? 0 })}
            </Typography>
            <LinearProgress variant={pct == null ? 'indeterminate' : 'determinate'} value={pct ?? 0} />
          </>
        ) : u.status === 'installing' ? (
          <Typography variant="body2">{t('Installing. Segirt closes and starts again in a moment.')}</Typography>
        ) : u.status === 'checking' ? (
          <Typography variant="body2" color="text.secondary">
            {t('Checking for updates…')}
          </Typography>
        ) : u.status === 'error' ? (
          <Typography variant="body2" sx={(th) => ({ color: th.vars.palette.error.main })}>
            {u.error}
          </Typography>
        ) : u.latest ? (
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {t('Segirt {v} is available.', { v: u.latest })}
          </Typography>
        ) : when ? (
          <Typography variant="body2" color="text.secondary">
            {t('Segirt is up to date (checked {when}).', { when })}
          </Typography>
        ) : null}
      </Box>
      <Flex direction="row" spacing={2} alignItems="center" sx={{ mb: 2, flexWrap: 'wrap' }}>
        {u.latest && canInstall && (
          <Button variant="contained" startIcon={<Download size={16} />} disabled={busy} onClick={install}>
            {t('Update to {v}', { v: u.latest })}
          </Button>
        )}
        <Button variant="outlined" startIcon={<RefreshCw size={16} />} disabled={busy} onClick={check}>
          {t('Check for updates')}
        </Button>
        {u.latest && u.page && (
          <Button variant="outlined" startIcon={<SquareArrowOutUpRight size={16} />} onClick={() => api.openUrl(u.page!)}>
            {t("What's new")}
          </Button>
        )}
      </Flex>
      {u.latest && canInstall && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('Running downloads stop while Segirt restarts and continue on their own afterwards.')}
        </Typography>
      )}
      {!canInstall && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('This copy cannot replace itself; download the new version from the release page.')}
        </Typography>
      )}
      <Toggle k="checkUpdatesOnStartup" label={t('Check for updates automatically')} help={t('A little after Segirt starts, and once a day.')} />
    </Section>
  );
}

const REPO = 'https://github.com/emirhankiziloglu/segirt';

export function AboutSettings() {
  const version = useApp((s) => s.version);
  return (
    <>
      <Section title="Segirt">
        <Flex direction="row" spacing={3} alignItems="center" sx={{ mb: 3 }}>
          <SegirtMark size={48} />
          <Box>
            <Typography variant="h6" component="p" sx={{ fontWeight: 750, lineHeight: 1.2 }}>
              {t('Version {v}', { v: version })}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('A fast download manager written in Rust.')}
            </Typography>
          </Box>
        </Flex>
        <Flex direction="row" spacing={2} sx={{ mb: 3, flexWrap: 'wrap', rowGap: 2 }}>
          <Button variant="outlined" startIcon={<Code size={16} />} onClick={() => api.openUrl(REPO)}>
            {t('Source code')}
          </Button>
          <Button variant="outlined" startIcon={<ScrollText size={16} />} onClick={() => api.openUrl(`${REPO}/releases`)}>
            {t('Release notes')}
          </Button>
          <Button variant="outlined" startIcon={<Scale size={16} />} onClick={() => api.openUrl(`${REPO}/blob/main/LICENSE`)}>
            {t('License')}
          </Button>
        </Flex>
        <Typography variant="body2" color="text.secondary">
          {t('Copyright © 2026 Segirt contributors. Segirt is free software under the GNU General Public License, version 3 or later, and comes with no warranty. The license, copyright and third-party notices are in the installation folder and in the source code.')}
        </Typography>
      </Section>
      <Updates />
    </>
  );
}
