import { useEffect, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, Select, Tooltip, Typography } from '@mui/material';
import { ArrowDown, Plug, Power } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { count, speed } from '../lib/format';
import { patchSettings, run, useApp } from '../lib/store';
import type { Settings } from '../types';
import { Flex } from './Flex';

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

export function StatusBar() {
  const stats = useApp((s) => s.stats);
  const bridge = useApp((s) => s.bridge);
  const whenDone = useApp((s) => s.settings?.whenDone ?? 'nothing');
  const power = useApp((s) => s.power);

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
      <Typography variant="body2" color="text.secondary" className="tabular-nums" noWrap>
        {t('{a} active · {q} queued', { a: count(stats?.active ?? 0), q: count(stats?.queued ?? 0) })}
      </Typography>
      <Tooltip title={bridge?.running ? t('Browser extensions can reach Segirt on 127.0.0.1:{port}', { port: bridge.port }) : bridge?.error ?? t('The browser bridge is off')}>
        <Flex direction="row" spacing={1.5} alignItems="center" sx={{ color: bridge?.running ? 'text.secondary' : 'warning.main' }}>
          <Plug size={15} />
          <Typography variant="body2" noWrap>
            {bridge?.running ? t('Browser bridge on') : t('Browser bridge off')}
          </Typography>
        </Flex>
      </Tooltip>
      <Box sx={{ flex: 1 }} />
      <Flex direction="row" spacing={2} alignItems="center">
        <Power size={15} />
        <Typography variant="body2" color="text.secondary" component="label" htmlFor="when-done" noWrap>
          {t('When the queue finishes')}
        </Typography>
        <Select
          id="when-done"
          value={whenDone}
          onChange={(e) => patchSettings({ whenDone: e.target.value as Settings['whenDone'] })}
          variant="outlined"
          sx={{ minWidth: 200, '& .MuiSelect-select': { py: 1.1 } }}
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
