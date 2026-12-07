// Slow mode: one click in the status bar limits downloads so the line stays usable for other
// things (a video call, a game), for a while or until turned off. Settings → Transfer holds the
// upload limit and the automatic schedule.
import { useEffect, useState } from 'react';
import { Box, ButtonBase, Divider, ListItemText, ListSubheader, Menu, MenuItem, Typography } from '@mui/material';
import { Check, Gauge, Turtle } from 'lucide-react';
import { t } from '../lib/i18n';
import { duration, speed } from '../lib/format';
import { openSettings, patchSettings, useApp } from '../lib/store';

/** Download limits offered in the menu, KB/s. */
export const SLOW_PRESETS = [256, 512, 1024, 2048, 5120];
/** How long slow mode lasts, minutes; 0 = until turned off. */
const DURATIONS = [0, 30, 60, 180];

/** "1 MB/s" rather than "1.0 MB/s" for the round preset values. */
function rate(kib: number): string {
  return speed(kib * 1024).replace(/[.,]0(?=\s)/, '');
}

function durationLabel(min: number): string {
  if (!min) return t('Until I turn it off');
  return min < 60 ? t('{n} minutes', { n: min }) : t('{n} hours', { n: min / 60 });
}

/** Seconds left of a timed slow mode, ticking; null when it has no end. */
function useLeft(until: number): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.max(0, Math.round((until - now) / 1000)) : null;
}

export function SlowModeButton() {
  const s = useApp((x) => x.settings);
  const engineSlow = useApp((x) => !!x.stats?.altSpeed);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const until = s?.altSpeedEnabled ? (s?.altSpeedUntil ?? 0) : 0;
  const left = useLeft(until);
  // Turned on by hand and not run out; the engine's own state also covers the schedule.
  const manual = !!s?.altSpeedEnabled && (left === null || left > 0);
  const active = manual || engineSlow;
  const limit = s?.altDownloadLimit ?? 1024;
  const scheduled = active && !manual;
  const close = () => setAnchor(null);

  const turnOn = (kib: number, minutes?: number) =>
    patchSettings({
      altSpeedEnabled: true,
      altDownloadLimit: kib,
      altSpeedUntil: minutes === undefined ? (manual ? until : 0) : minutes ? Date.now() + minutes * 60_000 : 0
    });

  const label = active ? (limit ? t('Slow · {speed}', { speed: rate(limit) }) : t('Slow mode')) : t('Full speed');
  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="menu"
        aria-label={t('Download speed: {mode}', { mode: label })}
        sx={(th) => ({
          gap: 1,
          px: 2,
          py: 0.5,
          borderRadius: 999,
          fontSize: 13,
          fontWeight: 600,
          color: active ? th.vars.palette.status.pending.fg : th.vars.palette.text.secondary,
          bgcolor: active ? th.vars.palette.status.pending.bg : 'transparent',
          '&:hover': { bgcolor: active ? th.vars.palette.status.pending.bg : th.vars.palette.background.muted }
        })}
      >
        {active ? <Turtle size={15} /> : <Gauge size={15} />}
        <span className="tabular-nums">
          {label}
          {left !== null && ` · ${duration(left)}`}
          {scheduled && ` · ${t('scheduled')}`}
        </span>
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 260 } } }}
      >
        <Box sx={{ px: 2, pt: 1, pb: 1.5, maxWidth: 280 }}>
          <Typography variant="body2" color="text.secondary">
            {t('Slow mode leaves room on your line for calls, games or video while downloads go on.')}
          </Typography>
        </Box>
        <ListSubheader sx={{ lineHeight: '32px' }}>{t('Download speed')}</ListSubheader>
        <MenuItem
          selected={!manual}
          onClick={() => {
            close();
            void patchSettings({ altSpeedEnabled: false, altSpeedUntil: 0 });
          }}
        >
          <ListItemText>{t('Full speed')}</ListItemText>
          {!manual && <Check size={16} />}
        </MenuItem>
        {SLOW_PRESETS.map((kib) => (
          <MenuItem
            key={kib}
            selected={manual && limit === kib}
            onClick={() => {
              close();
              void turnOn(kib);
            }}
          >
            <ListItemText>{t('Slow: {speed}', { speed: rate(kib) })}</ListItemText>
            {manual && limit === kib && <Check size={16} />}
          </MenuItem>
        ))}
        {manual && [
          <Divider key="d1" />,
          <ListSubheader key="h" sx={{ lineHeight: '32px' }}>
            {t('For how long')}
          </ListSubheader>,
          ...DURATIONS.map((m) => {
            const on = m === 0 ? until === 0 : false;
            return (
              <MenuItem
                key={m}
                selected={on}
                onClick={() => {
                  close();
                  void turnOn(limit, m);
                }}
              >
                <ListItemText>{durationLabel(m)}</ListItemText>
                {on && <Check size={16} />}
              </MenuItem>
            );
          })
        ]}
        <Divider />
        <MenuItem
          onClick={() => {
            close();
            openSettings('transfer');
          }}
        >
          <ListItemText slotProps={{ primary: { color: 'text.secondary', variant: 'body2' } }}>{t('Upload limit and schedule…')}</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
