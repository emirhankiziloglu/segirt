import { StrictMode, Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline, ThemeProvider, useColorScheme } from '@mui/material';
import '@fontsource-variable/inter';
import { theme } from './theme';
import { useApp } from './lib/store';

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

/** Follows Settings → Theme (system / light / dark). */
function ThemeSync() {
  const pref = useApp((s) => s.settings?.theme);
  const { setMode } = useColorScheme();
  useEffect(() => {
    if (pref) setMode(pref);
  }, [pref, setMode]);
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
