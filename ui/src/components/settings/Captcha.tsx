// Owner: settings-network agent. Section: captcha (what happens when a site asks for a CAPTCHA).
import { useEffect, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { Lock, ShieldCheck, X } from 'lucide-react';
import type { CaptchaRequest } from '../../types';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { IconBox } from '../common';
import { Flex } from '../Flex';
import { NumberField, Row, Section, Toggle, useSettings } from './kit';

export function CaptchaSettings() {
  const s = useSettings();
  const [waiting, setWaiting] = useState<CaptchaRequest[]>([]);
  useEffect(() => {
    const load = () => api.captchaList().then(setWaiting).catch(() => {});
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);
  if (!s) return null;
  const dismiss = async (id: number) => {
    await api.captchaDismiss(id).catch(() => {});
    setWaiting((w) => w.filter((c) => c.id !== id));
  };
  return (
    <>
      <Section title={t('You solve CAPTCHAs, everything else is automatic')}>
        <Flex direction="row" alignItems="flex-start" spacing={3}>
          <IconBox icon={ShieldCheck} />
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640 }}>
            {t(
              'Some sites show a CAPTCHA before they give the file. Segirt recognizes it, opens the page for you, lets you know and tries the download again by itself once you have solved it. It never solves CAPTCHAs by itself and never sends them to solving services.'
            )}
          </Typography>
        </Flex>
      </Section>

      <Section title={t('When a site asks for a CAPTCHA')}>
        <Toggle
          k="captchaOpenBrowser"
          label={t('Open the page in my browser automatically')}
          help={t('On by default. The page opens in your default browser right away. Solve it there; the browser extension then hands the download over.')}
        />
        <Toggle k="captchaSound" label={t('Play a sound')} help={t('On by default. A short chime plays when a new CAPTCHA is waiting.')} />
        <Toggle k="captchaNotice" label={t('Show a notice')} help={t('On by default. A notice appears in the corner of the screen, even when the window is in the background.')} />
      </Section>

      <Section title={t('After solving')}>
        <Toggle
          k="captchaAutoRetry"
          label={t('Try the download again automatically')}
          help={t('On by default. While the CAPTCHA is waiting, the download is retried at the interval below, so it continues by itself once the site lets it through.')}
        />
        <Row label={t('Retry every (seconds)')} disabled={!s.captchaAutoRetry} htmlFor="set-captchaRetrySecs">
          <NumberField k="captchaRetrySecs" min={10} max={600} width={120} disabled={!s.captchaAutoRetry} />
        </Row>
        <Row label={t('Give up after (seconds)')} help={t('A CAPTCHA that was not solved by then leaves the waiting list.')} htmlFor="set-captchaTimeoutSecs">
          <NumberField k="captchaTimeoutSecs" min={30} max={3600} width={120} />
        </Row>
      </Section>

      {waiting.length > 0 && (
        <Section title={t('Waiting now')}>
          {waiting.map((c) => (
            <Flex
              key={c.id}
              direction="row"
              alignItems="center"
              spacing={3}
              sx={(th) => ({ py: 2.5, '& + &': { borderTop: `1px solid ${th.vars.palette.line.main}` } })}
            >
              <Box sx={{ color: 'warning.main', display: 'grid' }}>
                <Lock size={16} />
              </Box>
              <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                <Box component="span" sx={{ fontWeight: 600 }}>
                  {c.site}
                </Box>
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  {' · '}
                  {c.kind}
                </Box>
              </Typography>
              <Button variant="outlined" size="small" onClick={() => api.captchaOpen(c.id).catch(() => {})}>
                {t('Open in browser')}
              </Button>
              <IconButton size="small" aria-label={t('Dismiss')} onClick={() => dismiss(c.id)}>
                <X size={16} />
              </IconButton>
            </Flex>
          ))}
        </Section>
      )}
    </>
  );
}
