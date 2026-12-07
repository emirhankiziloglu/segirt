// Title bar and skin for the frameless download windows. The window takes the look of the browser
// the download came from (or Windows' default browser), unless Settings asks for Segirt's own look.
import { useEffect, useState, type ReactNode } from 'react';
import { Box, IconButton, Typography, useColorScheme } from '@mui/material';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { X } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { useApp } from '../lib/store';
import { SegirtMark } from '../components/common';
import { applySkin, skinOf, type Skin } from './skins';

let defaultBrowser: Promise<string | null> | null = null;

/** Picks and applies the skin for this window; `browser` is the download's browser if known. */
export function useWindowSkin(browser: string | null | undefined): Skin {
  const style = useApp((s) => s.settings?.windowStyle);
  const { colorScheme } = useColorScheme();
  const [fallback, setFallback] = useState<string | null>(null);
  useEffect(() => {
    if (browser) return;
    defaultBrowser ??= api.defaultBrowser().catch(() => null);
    let live = true;
    defaultBrowser.then((b) => live && setFallback(b));
    return () => {
      live = false;
    };
  }, [browser]);
  const skin = skinOf(browser ?? fallback, style);
  const dark = colorScheme === 'dark';
  useEffect(() => applySkin(skin, dark), [skin, dark]);
  return skin;
}

/** Window body with a draggable title bar in the browser's style. */
export function WindowFrame({ skin, title, children, onClose }: { skin: Skin; title?: string; children: ReactNode; onClose: () => void }) {
  const gx = skin.id === 'operagx';
  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.paper', color: 'text.primary', overflow: 'hidden' }}>
      <Box
        data-tauri-drag-region
        onDoubleClick={(e) => e.preventDefault()}
        sx={{
          height: 40,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          pl: 3,
          pr: 1,
          bgcolor: 'var(--skin-header)',
          borderBottom: (th) => `1px solid ${gx ? th.vars.palette.primary.main : th.vars.palette.line.main}`,
          userSelect: 'none'
        }}
      >
        <Box data-tauri-drag-region sx={{ display: 'flex', pointerEvents: 'none' }}>
          <SegirtMark size={16} />
        </Box>
        <Typography data-tauri-drag-region variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0, letterSpacing: gx ? '.06em' : undefined, textTransform: gx ? 'uppercase' : undefined }} noWrap>
          {title ?? 'Segirt'}
        </Typography>
        <IconButton size="small" aria-label={t('Close')} onClick={onClose} sx={{ borderRadius: 'var(--skin-button)', color: 'text.secondary' }}>
          <X size={16} />
        </IconButton>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>{children}</Box>
    </Box>
  );
}

/** Closes this window (falls back to destroy when close is refused). */
export function closeWindow() {
  const w = getCurrentWindow();
  w.close().catch(() => w.destroy());
}
