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

/**
 * Rounded icon tile. With `color` (a category's colour) the icon takes that colour on a light tint of it,
 * and when active the tile fills with the colour; without it the tile stays neutral.
 */
export function IconBox({ icon: Icon, size = 34, active = false, color }: { icon: LucideIcon; size?: number; active?: boolean; color?: string }) {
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
        transition: 'background-color 120ms, color 120ms',
        ...(color
          ? {
              color: active ? '#FFFFFF' : `color-mix(in srgb, ${color} 82%, black)`,
              bgcolor: active ? color : `color-mix(in srgb, ${color} 14%, transparent)`,
              ...t.applyStyles('dark', {
                color: active ? '#0C0C0E' : color,
                bgcolor: active ? color : `color-mix(in srgb, ${color} 18%, transparent)`
              })
            }
          : {
              color: active ? t.vars.palette.primary.contrastText : t.vars.palette.text.secondary,
              bgcolor: active ? t.vars.palette.primary.main : t.vars.palette.background.muted
            })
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

// The Segirt mark (branding/segirt-mark.svg): a lightning bolt that is also a running hare ("seğirtmek", to dash off).
const MARK_PATH =
  'M 309.5 828 C 309.8 824 310.9 817.5 315.2 810.5 L 428.7 625.7 C 439.2 608.8 439.1 607.9 425.3 599.4 L 327 538.4 C 309.8 527.8 305.9 524.9 302.1 519 C 291.1 502.6 294.9 485.8 313.4 470 L 514 291 L 420.9 327 C 400.6 335.8 386.5 341 367 341 C 344 341 320 332.5 303.6 319.4 C 292 310.1 276 293.4 265.7 277.4 C 387.9 236.4 510 209.7 632.2 195.7 C 645.5 194.2 658 194.3 672 195.9 C 691 198.1 706.6 206.8 714.1 221 C 720.8 233.7 720.4 241.2 715.4 255.7 C 706.6 282.1 678.7 310.1 635.9 335.7 C 629 339.8 623 344 620.8 347.8 C 671 339.5 732 328.2 774.5 325 C 776.4 330 770 336.6 765.5 340.1 C 693.9 395.3 622.2 445.7 550.6 492.1 C 541.9 497.5 541.3 501.5 548.8 505.8 L 631.3 555.1 C 644.2 564.7 645 582 633.1 592.5 L 322.8 823.9 C 318.3 827.2 313.3 827.3 309.5 828 Z M 664.5 246.2 A 15.7 15.7 0 1 0 633.1 246.2 A 15.7 15.7 0 1 0 664.5 246.2 Z';

/** Logo mark: the orange bolt on the black app tile; the eye is a cut-out. */
export function SegirtMark({ size = 28 }: { size?: number }) {
  return (
    <Box component="svg" viewBox="48 48 928 928" sx={{ width: size, height: size, flexShrink: 0 }} aria-hidden>
      <rect x="48" y="48" width="928" height="928" rx="232" fill="#0A0A0A" />
      <path fill="#F97316" fillRule="evenodd" d={MARK_PATH} />
    </Box>
  );
}
