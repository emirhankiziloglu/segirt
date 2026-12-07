import { type ReactNode } from 'react';
import { Box, FormControl, FormHelperText, FormLabel, Typography } from '@mui/material';
import type { LucideIcon } from 'lucide-react';
import type { StatusTone } from '../theme';
import { Flex } from './Flex';

/** Dot + label badge from the one semantic status set. The label carries the meaning. */
export function StatusBadge({ tone, label }: { tone: StatusTone; label: string }) {
  return (
    <Box
      component="span"
      sx={(t) => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 1.5,
        height: 22,
        px: 2,
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: 'nowrap',
        color: t.vars.palette.status[tone].fg,
        bgcolor: t.vars.palette.status[tone].bg
      })}
    >
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor', flexShrink: 0 }} />
      {label}
    </Box>
  );
}

export function IconBox({ icon: Icon, size = 34, active = false }: { icon: LucideIcon; size?: number; active?: boolean }) {
  return (
    <Box
      aria-hidden
      sx={(t) => ({
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '10px',
        display: 'grid',
        placeItems: 'center',
        color: active ? t.vars.palette.primary.contrastText : t.vars.palette.text.secondary,
        bgcolor: active ? t.vars.palette.primary.main : t.vars.palette.background.muted,
        transition: 'background-color 120ms, color 120ms'
      })}
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.9} />
    </Box>
  );
}

/** Static label above the control, helper text below; no floating labels. */
export function Field({
  label,
  help,
  error,
  children,
  htmlFor
}: {
  label: string;
  help?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <FormControl fullWidth error={!!error}>
      <FormLabel htmlFor={htmlFor} sx={{ mb: 1.5 }}>
        {label}
      </FormLabel>
      {children}
      {(error || help) && <FormHelperText>{error || help}</FormHelperText>}
    </FormControl>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body: string; action?: ReactNode }) {
  return (
    <Flex alignItems="center" justifyContent="center" spacing={2} sx={{ py: 16, px: 6, textAlign: 'center' }}>
      <Box sx={(t) => ({ color: t.vars.palette.text.secondary, mb: 1 })}>
        <Icon size={28} strokeWidth={1.6} />
      </Box>
      <Typography variant="subtitle1">{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 380 }}>
        {body}
      </Typography>
      {action && <Box sx={{ pt: 2 }}>{action}</Box>}
    </Flex>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <Box
      component="kbd"
      sx={(t) => ({
        fontFamily: 'inherit',
        fontSize: 11,
        fontWeight: 600,
        px: 1.25,
        py: 0.25,
        borderRadius: '6px',
        border: `1px solid ${t.vars.palette.line.main}`,
        color: t.vars.palette.text.secondary,
        bgcolor: t.vars.palette.background.paper
      })}
    >
      {children}
    </Box>
  );
}

// Drawn by Emirhan Kızıloğlu: two strokes dashing forward ("seğirtmek", to dash off). Same as branding/segirt-mark.svg.
const MARK_PATH =
  'M64.9 358.3C-1.8 358.1 2.8 358.3 -0.0 356.2C-4.2 353.1 -1.4 346.8 5.1 344.6C9.2 343.2 16.6 343.2 42.0 344.3C87.9 346.5 112.9 343.7 144.4 333.2C164.2 326.6 176.1 321.5 191.4 313.2C232.4 291.2 261.2 262.1 292.6 210.7C296.9 203.6 302.7 194.4 306.0 189.6C313.1 178.9 326.7 156.9 334.3 143.5C367.0 86.2 407.5 45.6 457.0 20.9C478.7 10.0 504.5 2.9 532.4 -0.1C543.5 -1.2 994.5 -0.7 998.2 0.5C1002.5 1.8 1003.3 5.8 999.9 8.4C997.2 10.4 994.5 11.0 983.2 11.8C935.1 15.5 881.5 27.1 844.5 41.9C789.1 64.0 755.7 90.6 728.6 134.4C727.1 136.9 724.1 141.6 722.0 144.9C717.1 152.6 716.0 154.4 710.7 163.6C708.3 167.7 705.6 172.3 704.7 173.7C703.8 175.1 701.2 179.6 698.9 183.6C677.4 221.3 657.9 244.3 629.8 265.4C599.4 288.2 565.9 300.3 521.1 304.8C514.2 305.5 421.1 305.9 413.0 305.3C404.5 304.6 401.5 302.5 402.8 298.0C404.3 293.1 410.7 289.9 423.4 287.6C460.1 281.2 488.6 270.3 511.8 253.9C536.1 236.8 554.3 217.9 575.5 187.8C586.4 172.4 590.3 166.2 611.0 131.6C616.9 122.0 619.3 118.1 626.9 106.4C643.2 81.1 658.5 64.0 677.7 49.6C696.0 35.8 689.3 32.9 653.0 38.6C602.4 46.6 562.6 63.2 528.9 90.4C496.0 117.0 474.0 145.6 431.5 217.2C415.8 243.6 397.5 269.5 383.0 285.9C346.3 327.3 288.5 352.5 217.7 357.9C209.0 358.5 172.3 358.7 64.9 358.3Z';

/** Logo mark: the teal app tile with the two dashing strokes; the root viewBox crops their tails at the tile edge. */
export function SegirtMark({ size = 28 }: { size?: number }) {
  return (
    <Box component="svg" viewBox="48 48 928 928" sx={{ width: size, height: size, flexShrink: 0, borderRadius: '25%' }} aria-hidden>
      <rect x="48" y="48" width="928" height="928" rx="232" fill="#2DD4BF" />
      <path transform="translate(-60.0 311.3) scale(1.120)" fill="#0F1514" d={MARK_PATH} />
    </Box>
  );
}
