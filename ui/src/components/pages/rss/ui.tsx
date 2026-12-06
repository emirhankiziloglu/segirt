import { type ReactNode } from 'react';
import { Box } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import { RefreshCw } from 'lucide-react';
import { shadow } from '../../../theme';

const spin = keyframes`from { transform: rotate(0deg); } to { transform: rotate(360deg); }`;

/** Refresh icon that turns while `spinning`. */
export function SpinIcon({ spinning, size = 16 }: { spinning: boolean; size?: number }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', animation: spinning ? `${spin} 1s linear infinite` : 'none' }}>
      <RefreshCw size={size} />
    </Box>
  );
}

/** Soft white card with a hairline, used for sections inside page panes. */
export function Panel({ children, sx }: { children: ReactNode; sx?: object }) {
  return (
    <Box
      sx={(th) => ({
        borderRadius: '12px',
        bgcolor: th.vars.palette.background.paper,
        border: `1px solid ${th.vars.palette.line.main}`,
        boxShadow: shadow.card,
        ...sx
      })}
    >
      {children}
    </Box>
  );
}

/** The page body: one rounded card that holds the panes, same inset as the downloads table. */
export function PageCard({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ flex: 1, minHeight: 0, mx: 6, mb: 4 }}>
      <Box
        sx={(t) => ({
          height: '100%',
          display: 'flex',
          minWidth: 0,
          borderRadius: '16px',
          bgcolor: t.vars.palette.background.paper,
          boxShadow: shadow.card,
          overflow: 'hidden',
          ...t.applyStyles('dark', { boxShadow: 'none', outline: `1px solid ${t.vars.palette.line.main}` })
        })}
      >
        {children}
      </Box>
    </Box>
  );
}

export const hueOf = (s: string) => [...s].reduce((a, c) => a * 7 + c.charCodeAt(0), 0) % 360;
