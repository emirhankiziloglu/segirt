import { useEffect, useState } from 'react';
import { Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, Select, Tooltip, Typography } from '@mui/material';
import { ArrowDown, ArrowUp, Eye, Lock, Plug, Power, Signal, Zap } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, count, speed } from '../lib/format';
import { openSettings, patchSettings, run, setCaptchaPanel, useApp } from '../lib/store';
import type { Settings } from '../types';
import { Flex } from './Flex';
import { SlowModeButton } from './SlowMode';

export function powerLabel(a: string): string {
  switch (a) {
    case 'sleep':
      return t('Sleep');
    case 'shutdown':
      return t('Shut down the computer');
    case 'restart':
      return t('Restart the computer');
    case 'quit':
      return t('Quit Segirt');
    default:
      return t('Do nothing');
  }
}

/** Metered connection and the month's use against the limit; shown only when one of them applies. */
function DataUse({ capGb, used, metered }: { capGb: number; used: number; metered: boolean }) {
  const cap = capGb * 1e9;
  const share = cap > 0 ? used / cap : 0;
  const warn = metered || share >= 0.9;
  const label = cap > 0 ? `${bytes(used)} / ${capGb} GB` : t('Metered');
  const tip = [metered ? t('This connection is metered (mobile data or a phone hotspot)') : null, cap > 0 ? t('Downloaded this month, against your monthly limit') : null]
    .filter(Boolean)
    .join('. ');
  return (
    <Tooltip title={tip}>
      <ButtonBase
        onClick={() => openSettings('transfer')}
        aria-label={`${label}. ${tip}`}
        sx={(th) => ({
          gap: 1,
          px: 2,
          py: 0.5,
          borderRadius: 999,
          fontSize: 13,
          fontWeight: 600,
          color: warn ? th.vars.palette.status.pending.fg : th.vars.palette.text.secondary,
          bgcolor: warn ? th.vars.palette.status.pending.bg : 'transparent'
        })}
      >
        <Signal size={14} />
        <span className="tabular-nums">{label}</span>
      </ButtonBase>
    </Tooltip>
  );
}

export function StatusBar() {
  const stats = useApp((s) => s.stats);
  const bridge = useApp((s) => s.bridge);
  const whenDone = useApp((s) => s.settings?.whenDone ?? 'nothing');
  const power = useApp((s) => s.power);
  const tor = useApp((s) => !!s.settings?.torEnabled);
  const captchas = useApp((s) => s.captchas.length);
  const captchaPanel = useApp((s) => s.captchaPanel);
  const capGb = useApp((s) => s.settings?.dataCapGb ?? 0);

  return (
    <Flex
      direction="row"
      alignItems="center"
      spacing={5}
      sx={(t) => ({ px: 5, py: 2, minHeight: 48, borderTop: `1px solid ${t.vars.palette.line.main}`, flexShrink: 0 })}
      component="footer"
    >
      <Flex direction="row" spacing={1.5} alignItems="center" aria-live="off">
        <ArrowDown size={16} />
        <Typography variant="subtitle2" className="tabular-nums">
          {speed(stats?.downloadSpeed ?? 0)}
        </Typography>
      </Flex>
      {(stats?.uploadSpeed ?? 0) > 0 && (
        <Flex direction="row" spacing={1.5} alignItems="center" sx={{ color: 'text.secondary' }}>
          <ArrowUp size={16} />
          <Typography variant="subtitle2" className="tabular-nums" sx={{ color: 'inherit' }}>
            {speed(stats?.uploadSpeed ?? 0)}
          </Typography>
        </Flex>
      )}
      <Typography variant="body2" color="text.secondary" className="tabular-nums" noWrap>
        {t('{a} active · {q} queued', { a: count(stats?.active ?? 0), q: count(stats?.queued ?? 0) })}
      </Typography>
      {!bridge?.running && (
        <Tooltip title={bridge?.error ?? t('The browser bridge is off')}>
          <Flex direction="row" spacing={1.5} alignItems="center" sx={{ color: 'warning.main' }}>
            <Plug size={15} />
            <Typography variant="body2" noWrap sx={{ color: 'inherit' }}>
              {t('Browser bridge off')}
            </Typography>
          </Flex>
        </Tooltip>
      )}
      <Box sx={{ flex: 1 }} />
      {stats?.away && (
        <Tooltip title={t('Nobody is using the computer, so the speed limits are lifted until you return')}>
          <Flex direction="row" spacing={1} alignItems="center" sx={{ color: 'success.main' }}>
            <Zap size={14} />
            <Typography variant="body2" sx={{ color: 'inherit' }} noWrap>
              {t('Full speed')}
            </Typography>
          </Flex>
        </Tooltip>
      )}
      {tor && (
        <Tooltip title={t('Downloads go through Tor')}>
          <ButtonBase onClick={() => openSettings('privacy')} sx={{ gap: 1, px: 1.5, py: 0.5, borderRadius: 999, color: 'secondary.main', fontSize: 13, fontWeight: 600 }}>
            <Eye size={14} />
            Tor
          </ButtonBase>
        </Tooltip>
      )}
      {captchas > 0 && (
        <Tooltip title={t('Sites that wait for you to solve a CAPTCHA')}>
          <ButtonBase
            onClick={() => setCaptchaPanel(!captchaPanel)}
            sx={(th) => ({ gap: 1, px: 2, py: 0.5, borderRadius: 999, fontSize: 13, fontWeight: 600, color: th.vars.palette.status.pending.fg, bgcolor: th.vars.palette.status.pending.bg })}
          >
            <Lock size={13} />
            {captchas === 1 ? t('1 CAPTCHA waiting') : t('{count} CAPTCHAs waiting', { count: captchas })}
          </ButtonBase>
        </Tooltip>
      )}
      {(stats?.metered || capGb > 0) && <DataUse capGb={capGb} used={stats?.monthBytes ?? 0} metered={!!stats?.metered} />}
      <SlowModeButton />
      <Flex direction="row" spacing={2} alignItems="center">
        <Tooltip title={t('When the queue finishes')}>
          <Box component="span" sx={{ display: 'inline-flex', color: whenDone !== 'nothing' ? 'warning.main' : 'text.secondary' }}>
            <Power size={15} />
          </Box>
        </Tooltip>
        <Select
          id="when-done"
          value={whenDone}
          onChange={(e) => patchSettings({ whenDone: e.target.value as Settings['whenDone'] })}
          variant="standard"
          disableUnderline
          inputProps={{ 'aria-label': t('When the queue finishes') }}
          sx={{ fontSize: 14, color: whenDone !== 'nothing' ? 'warning.main' : 'text.secondary', '& .MuiSelect-select': { py: 0.5 } }}
          color={whenDone !== 'nothing' ? 'warning' : undefined}
        >
          {['nothing', 'sleep', 'shutdown', 'restart', 'quit'].map((a) => (
            <MenuItem key={a} value={a}>
              {powerLabel(a)}
            </MenuItem>
          ))}
        </Select>
      </Flex>
      <PowerDialog power={power} />
    </Flex>
  );
}

function PowerDialog({ power }: { power: ReturnType<typeof useApp<import('../types').PowerCountdown | null>> }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!power) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [power]);
  if (!power) return null;
  const left = Math.max(0, Math.ceil((power.deadlineMs - now) / 1000));
  const p = Math.min(100, ((power.seconds - left) / power.seconds) * 100);
  return (
    <Dialog open maxWidth="xs" fullWidth aria-labelledby="power-title" aria-describedby="power-body">
      <DialogTitle id="power-title">{powerLabel(power.action)}</DialogTitle>
      <DialogContent>
        <Typography id="power-body" variant="body1" sx={{ mb: 4 }}>
          {t('The queue finished. Segirt will do this in {n} seconds. Open programs are asked to close normally and can stop it.', { n: left })}
        </Typography>
        <Typography variant="h4" className="tabular-nums" aria-live="polite" sx={{ mb: 2 }}>
          {left}
        </Typography>
        <LinearProgress variant="determinate" value={p} color="warning" aria-hidden />
        {power.dryRun && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>
            {t('Test mode: the command is only written to power-dryrun.log.')}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="contained" autoFocus onClick={() => run(() => api.powerCancel(), t('The power action was cancelled'))}>
          {t('Cancel')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
