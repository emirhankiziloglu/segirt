// Owner: settings-files agent. Small radio-card grid used by Files (shred passes) and Extract (after extracting).
import type { ReactNode } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';

export interface Choice<V extends string | number> {
  value: V;
  title: string;
  desc: string;
  icon?: ReactNode;
}

export function ChoiceGrid<V extends string | number>({ value, options, onChange, disabled, label }: { value: V; options: Choice<V>[]; onChange: (v: V) => void; disabled?: boolean; label: string }) {
  return (
    <Box role="radiogroup" aria-label={label} sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2, maxWidth: 620, mt: 2, opacity: disabled ? 0.55 : 1 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <ButtonBase
            key={String(o.value)}
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            sx={(t) => ({
              display: 'block',
              textAlign: 'start',
              px: 3,
              py: 2.5,
              borderRadius: '10px',
              border: `1px solid ${on ? t.vars.palette.primary.main : t.vars.palette.line.main}`,
              bgcolor: on ? t.vars.palette.background.muted : 'transparent',
              '&:hover': { bgcolor: t.vars.palette.background.muted },
              '&.Mui-focusVisible': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: 2 }
            })}
          >
            <Typography variant="subtitle2" component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              {o.icon}
              {o.title}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="span" sx={{ display: 'block', mt: 0.5 }}>
              {o.desc}
            </Typography>
          </ButtonBase>
        );
      })}
    </Box>
  );
}
