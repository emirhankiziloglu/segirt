import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline, ThemeProvider, useColorScheme } from '@mui/material';
import '@fontsource-variable/inter';
import { theme } from './theme';
import { useApp } from './lib/store';
import { api } from './lib/api';
import { applyAppearance, applyWallpaper, builtinBackground, tintOf, type Scheme } from './appearance';

window.addEventListener('contextmenu', (e) => {
  if (e.defaultPrevented) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('input, textarea, [contenteditable="true"]')) return;
  if (window.getSelection()?.toString().trim()) return;
  e.preventDefault();
});

const mocked =
  import.meta.env.DEV && !('__TAURI_INTERNALS__' in window) ? import('./dev/mock').then((m) => m.installMock()) : Promise.resolve();

const hash = location.hash;
const Root = lazy(() =>
  hash === '#notice'
    ? import('./windows/NoticeWindow').then((m) => ({ default: m.NoticeWindow }))
    : hash.startsWith('#ask=')
      ? import('./windows/AskWindow').then((m) => ({ default: m.AskWindow }))
      : hash.startsWith('#confirm=')
        ? import('./windows/ConfirmWindow').then((m) => ({ default: m.ConfirmWindow }))
        : import('./App').then((m) => ({ default: m.App }))
);

const isMainWindow = !(hash === '#notice' || hash.startsWith('#ask=') || hash.startsWith('#confirm='));

/**
 * Follows Settings > Appearance: theme (system / light / dark), accent and custom colours,
 * brightness, rounded corners, motion, the window material (Mica, Acrylic) and the
 * background image. The CSS part lives in appearance.ts.
 */
function ThemeSync() {
  const settings = useApp((s) => s.settings);
  const { mode, setMode, colorScheme } = useColorScheme();
  const [effectActive, setEffectActive] = useState(false);
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  const pref = settings?.theme;
  const scheme: Scheme = colorScheme === 'dark' ? 'dark' : 'light';

  useEffect(() => {
    if (pref && pref !== mode) setMode(pref);
  }, [pref, mode, setMode]);

  // Native window effect (Mica, Acrylic ...) and the window's own light/dark chrome.
  const tint = settings ? tintOf(settings, scheme).join(',') : '';
  useEffect(() => {
    if (!settings || !isMainWindow) return;
    let live = true;
    api
      .applyAppearance(settings.theme, settings.transparency, settings.backdropMaterial, tintOf(settings, scheme))
      .then((on) => live && setEffectActive(on))
      .catch(() => live && setEffectActive(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.theme, settings?.transparency, settings?.backdropMaterial, tint]);

  // Background image: a built-in photo or a stored file.
  const bg = settings?.backgroundImage ?? '';
  useEffect(() => {
    if (!isMainWindow) return;
    let live = true;
    const builtin = builtinBackground(bg);
    if (!bg) setWallpaper(null);
    else if (builtin) setWallpaper(builtin.image);
    else
      api
        .backgroundData(bg)
        .then((u) => live && setWallpaper(u))
        .catch(() => live && setWallpaper(null));
    return () => {
      live = false;
    };
  }, [bg]);

  const blur = settings?.backgroundBlurOn === false ? 0 : (settings?.backgroundBlur ?? 14);
  useEffect(() => {
    if (isMainWindow) applyWallpaper(wallpaper, blur);
  }, [wallpaper, blur]);

  useEffect(() => {
    if (settings) applyAppearance(settings, scheme, { effectActive: isMainWindow && effectActive, wallpaper: !!wallpaper });
  }, [settings, scheme, effectActive, wallpaper]);

  return null;
}

mocked.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme} defaultMode="system" noSsr>
      <CssBaseline enableColorScheme />
      <ThemeSync />
      <Suspense fallback={null}>
        <Root />
      </Suspense>
    </ThemeProvider>
  </StrictMode>
));
