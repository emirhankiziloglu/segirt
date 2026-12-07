// Slow mode: one click in the status bar limits downloads so the line stays usable for other
// things (a video call, a game), for a while or until turned off. Settings → Transfer holds the
// upload limit and the automatic schedule.
import { useEffect, useState } from 'react';
import { Box, ButtonBase, Divider, ListItemText, ListSubheader, Menu, MenuItem, Typography } from '@mui/material';
import { Check, Gamepad2, Gauge, Turtle, Users } from 'lucide-react';
import { t } from '../lib/i18n';
import { duration, speed } from '../lib/format';
import { openSettings, patchSettings, useApp } from '../lib/store';
import type { ShareActivity, ShareView } from '../types';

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

/** "Discord call", "Spotify", "YouTube 1080p". */
function activityLabel(a: ShareActivity): string {
  if (a.kind === 'call') return t('{app} call', { app: a.app });
  if (a.kind === 'video' && a.app === 'Browser') return t('Video in the browser');
  return a.app;
}

/** Status bar text while something needs the line, or null when nothing does. Says plainly whether
 * downloads are held back right now or still run at full speed. */
function shareLabel(share: ShareView | undefined): string | null {
  if (!share) return null;
  if (share.game?.[1] === 'pause') return t('Paused for {game}', { game: share.game[0] });
  if (share.game?.[1] === 'slow') return t('Slower for {game}', { game: share.game[0] });
  if (!share.activities.length) return null;
  const names = share.activities.map(activityLabel);
  const what = names.slice(0, 2).join(', ') + (names.length > 2 ? '…' : '');
  return share.limit !== null || share.upLimit !== null ? t('Slower for {what}', { what }) : t('{what} · full speed', { what });
}

export function SlowModeButton() {
  const s = useApp((x) => x.settings);
  const engineSlow = useApp((x) => !!x.stats?.altSpeed);
  const share = useApp((x) => x.stats?.share);
  const smart = s?.smartShare !== false;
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

  // Slow mode set by the user wins; otherwise sharing explains why downloads are slower.
  const sharing = !active && smart ? shareLabel(share) : null;
  const gaming = !!share?.game?.[1] && share.game[1] !== 'keep';
  const label = active ? (limit ? t('Slow · {speed}', { speed: rate(limit) }) : t('Slow mode')) : (sharing ?? t('Full speed'));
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
          color: active ? th.vars.palette.status.pending.fg : sharing ? th.vars.palette.status.info.fg : th.vars.palette.text.secondary,
          bgcolor: active ? th.vars.palette.status.pending.bg : sharing ? th.vars.palette.status.info.bg : 'transparent',
          '&:hover': { bgcolor: active ? th.vars.palette.status.pending.bg : sharing ? th.vars.palette.status.info.bg : th.vars.palette.background.muted }
        })}
      >
        {active ? <Turtle size={15} /> : gaming && sharing ? <Gamepad2 size={15} /> : sharing ? <Users size={15} /> : <Gauge size={15} />}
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
        {sharing && share && (
          <Box sx={{ px: 2, pt: 1, pb: 1.5, maxWidth: 300 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
              {share.activities.map(activityLabel).join(', ') || share.game?.[0]}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {t('Downloads are held back only when they make the line slow for it.')}
            </Typography>
            {share.nowMs !== null && share.baseMs !== null && (
              <Typography variant="body2" color="text.secondary" className="tabular-nums">
                {t('Latency: {now} ms (normally {base} ms)', { now: share.nowMs, base: share.baseMs })}
              </Typography>
            )}
            {share.limit !== null ? (
              <Typography variant="body2" color="text.secondary" className="tabular-nums">
                {t('Downloads: up to {speed}', { speed: speed(share.limit) })}
              </Typography>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t('Downloads: full speed')}
              </Typography>
            )}
            {share.upLimit !== null && (
              <Typography variant="body2" color="text.secondary" className="tabular-nums">
                {t('Uploads: up to {speed}', { speed: speed(share.upLimit) })}
              </Typography>
            )}
          </Box>
        )}
        {!sharing && (
          <Box sx={{ px: 2, pt: 1, pb: 1.5, maxWidth: 280 }}>
            <Typography variant="body2" color="text.secondary">
              {t('Slow mode leaves room on your line for calls, games or video while downloads go on.')}
            </Typography>
          </Box>
        )}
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
        <MenuItem onClick={() => void patchSettings({ smartShare: !smart })}>
          <ListItemText
            primary={t('Share the line by itself')}
            secondary={t('Leaves just enough for calls, music and videos')}
            slotProps={{ secondary: { variant: 'caption' } }}
          />
          {smart && <Check size={16} />}
        </MenuItem>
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
