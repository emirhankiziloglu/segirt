import { useEffect, useSyncExternalStore } from 'react';
import { Box, Typography } from '@mui/material';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { GlobalStats } from '../types';
import { t } from '../lib/i18n';
import { speed } from '../lib/format';
import { Flex } from './Flex';

/* ---- Shared speed history: one listener for the whole app, last `MAX_POINTS` samples ---- */

const MAX_POINTS = 120;

interface History {
  down: number[];
  up: number[];
}

let history: History = { down: [], up: [] };
const subscribers = new Set<() => void>();
let stop: UnlistenFn | null = null;
let starting = false;

function ensureListener() {
  if (stop || starting) return;
  starting = true;
  listen<GlobalStats>('stats://global', (e) => {
    history = {
      down: [...history.down.slice(-(MAX_POINTS - 1)), e.payload.downloadSpeed],
      up: [...history.up.slice(-(MAX_POINTS - 1)), e.payload.uploadSpeed]
    };
    subscribers.forEach((s) => s());
  })
    .then((un) => {
      stop = un;
    })
    .catch(() => {})
    .finally(() => {
      starting = false;
    });
}

/** Recent download and upload speed (bytes/s), newest last. Safe to call from several components. */
export function useSpeedHistory(): History {
  useEffect(() => {
    ensureListener();
  }, []);
  return useSyncExternalStore(
    (l) => {
      subscribers.add(l);
      return () => subscribers.delete(l);
    },
    () => history
  );
}

function path(data: number[], max: number, width: number, height: number, points: number, close: boolean): string {
  if (data.length < 2) return '';
  const step = width / (points - 1);
  const offset = (points - data.length) * step;
  let d = '';
  data.forEach((v, i) => {
    const x = offset + i * step;
    const y = height - (v / max) * (height - 2) - 1;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  });
  if (close) d += `L${width},${height}L${offset},${height}Z`;
  return d;
}

export interface SpeedGraphProps {
  /** Download speed samples, bytes per second, newest last. */
  values: number[];
  /** Optional upload samples, drawn as a dashed line. */
  secondary?: number[];
  width?: number;
  height?: number;
  /** Number of samples that fill the full width. */
  points?: number;
  /** Prints the peak value next to the graph so the scale is readable. Default true. */
  showScale?: boolean;
}

/** Small live speed graph. Scale: 0 at the bottom, the peak of the visible samples at the top (printed as text). */
export function SpeedGraph({ values, secondary = [], width = 120, height = 28, points = MAX_POINTS, showScale = true }: SpeedGraphProps) {
  const max = Math.max(1, ...values, ...secondary);
  const peak = Math.max(0, ...values, ...secondary);
  const hasUpload = secondary.some((v) => v > 0);
  return (
    <Flex direction="row" alignItems="flex-end" spacing={2}>
      <Box
        component="svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t('Recent transfer speed, peak {speed}', { speed: speed(peak) })}
        sx={(th) => ({
          overflow: 'visible',
          flexShrink: 0,
          '& .base': { stroke: th.vars.palette.line.main, strokeWidth: 1 },
          '& .down-area': { fill: th.vars.palette.brand.main, fillOpacity: 0.14 },
          '& .down': { fill: 'none', stroke: th.vars.palette.brand.main, strokeWidth: 1.5 },
          '& .up': { fill: 'none', stroke: th.vars.palette.text.secondary, strokeWidth: 1.2, strokeDasharray: '3 2' }
        })}
      >
        <line className="base" x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} />
        <path className="down-area" d={path(values, max, width, height, points, true)} />
        <path className="down" d={path(values, max, width, height, points, false)} />
        {hasUpload && <path className="up" d={path(secondary, max, width, height, points, false)} />}
      </Box>
      {showScale && (
        <Typography variant="caption" color="text.secondary" className="tabular-nums" noWrap sx={{ lineHeight: 1.2 }}>
          {t('Peak {speed}', { speed: speed(peak) })}
        </Typography>
      )}
    </Flex>
  );
}
