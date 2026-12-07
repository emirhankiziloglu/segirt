// The main window has no Windows title bar (decorations: false): this strip takes its place, so the
// window looks like one piece. Its empty area drags the window (double-click maximises, dragging to a
// screen edge snaps); the caption buttons on the right use Windows' own icon font so they look native.
import { useEffect, useState } from 'react';
import { Box } from '@mui/material';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { t } from '../lib/i18n';

export const TITLE_BAR_HEIGHT = 40;

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
// Segoe Fluent Icons (Windows 11) / Segoe MDL2 Assets (Windows 10) caption glyphs.
const GLYPH = { minimize: '', maximize: '', restore: '', close: '' };

function CaptionButton({ glyph, label, onClick, close = false }: { glyph: string; label: string; onClick: () => void; close?: boolean }) {
  return (
    <Box
      component="button"
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      sx={(th) => ({
        width: 46,
        height: TITLE_BAR_HEIGHT,
        m: 0,
        p: 0,
        border: 0,
        display: 'grid',
        placeItems: 'center',
        bgcolor: 'transparent',
        color: th.vars.palette.text.primary,
        fontFamily: '"Segoe Fluent Icons", "Segoe MDL2 Assets", sans-serif',
        fontSize: 10,
        lineHeight: 1,
        cursor: 'default',
        transition: 'background-color 100ms, color 100ms',
        '&:hover': close ? { bgcolor: '#C42B1C', color: '#FFFFFF' } : { bgcolor: 'rgb(128 128 128 / .16)' },
        '&:active': close ? { bgcolor: 'rgb(196 43 28 / .85)', color: '#FFFFFF' } : { bgcolor: 'rgb(128 128 128 / .24)' },
        '&:focus-visible': { outline: `2px solid ${th.vars.palette.brand.main}`, outlineOffset: -2 }
      })}
    >
      {glyph}
    </Box>
  );
}

/** Drag strip across the top of the window plus the minimise / maximise / close buttons. */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    const sync = () => {
      win
        .isMaximized()
        .then(setMaximized)
        .catch(() => {});
    };
    sync();
    let stop: (() => void) | undefined;
    let gone = false;
    win
      .onResized(sync)
      .then((f) => (gone ? f() : (stop = f)))
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  const win = () => getCurrentWindow();
  return (
    <>
      {/* Covers only the window's top band, which has nothing clickable (the sidebar logo row is draggable too). */}
      <Box data-tauri-drag-region aria-hidden sx={{ position: 'fixed', top: 0, left: 0, right: 0, height: TITLE_BAR_HEIGHT, zIndex: 0 }} />
      {/* Above drawers (1200), below dialogs (1300), so the window can be closed while a side panel is open. */}
      <Box role="group" aria-label={t('Window')} sx={{ position: 'fixed', top: 0, right: 0, display: 'flex', zIndex: 1250 }}>
        <CaptionButton glyph={GLYPH.minimize} label={t('Minimize')} onClick={() => win().minimize()} />
        <CaptionButton
          glyph={maximized ? GLYPH.restore : GLYPH.maximize}
          label={maximized ? t('Restore down') : t('Maximize')}
          onClick={() => win().toggleMaximize()}
        />
        <CaptionButton glyph={GLYPH.close} label={t('Close')} onClick={() => win().close()} close />
      </Box>
    </>
  );
}
