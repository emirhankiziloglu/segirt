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

/** Logo mark: an original Segirt glyph (a forward-leaning S made of two strokes). */
export function SegirtMark({ size = 28 }: { size?: number }) {
  return (
    <Box component="svg" viewBox="48 48 928 928" sx={{ width: size, height: size, flexShrink: 0 }} aria-hidden>
      <rect x="48" y="48" width="928" height="928" rx="232" fill="#18181B" />
      <path d="M676 300H446a126 126 0 0 0 0 252h132a126 126 0 0 1 0 252H330" fill="none" stroke="#FFFFFF" strokeWidth="104" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M640 228l92 72-92 72" fill="none" stroke="#2DD4BF" strokeWidth="72" strokeLinecap="round" strokeLinejoin="round" />
    </Box>
  );
}
