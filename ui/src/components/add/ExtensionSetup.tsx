import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, TextField, Typography } from '@mui/material';
import { Check, Copy, FolderOpen, Globe, Puzzle, X, Zap } from 'lucide-react';
import type { Browser } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, useApp } from '../../lib/store';
import { IconBox } from '../common';
import { Flex } from '../Flex';

interface AllResult {
  id: string;
  name: string;
  firefox: boolean;
  folder: string | null;
  error: string | null;
}

const mono = { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 } as const;

/** The browser family Segirt tells apart by user agent; Brave, Chromium and the like send Chrome's. */
function family(b: Browser): string {
  if (b.engine === 'firefox') return 'firefox';
  for (const f of ['edge', 'opera', 'vivaldi']) if (b.id.startsWith(f)) return f;
  return 'chrome';
}

/** The extension pings every 30 seconds while the browser runs. */
const SEEN_FRESH_MS = 75_000;

function isLive(seen: Record<string, number>, b: Browser, all: Browser[]): boolean {
  const f = family(b);
  const at = seen[f];
  // Two browsers of one family look the same to Segirt; say nothing rather than guess.
  return !!at && Date.now() - at < SEEN_FRESH_MS && all.filter((x) => family(x) === f).length === 1;
}

function Waiting() {
  return (
    <Flex direction="row" alignItems="center" spacing={2} sx={{ pt: 1 }}>
      <Box
        sx={(th) => ({
          width: 8,
          height: 8,
          borderRadius: '50%',
          bgcolor: th.vars.palette.status.pending.fg,
          '@keyframes segirt-wait': { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.25 } },
          animation: 'segirt-wait 1.2s ease-in-out infinite',
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
        })}
      />
      <Typography variant="body2" color="text.secondary">
        {t('Waiting for the extension to connect…')}
      </Typography>
    </Flex>
  );
}

function StepTitle({ n, children }: { n: number; children: string }) {
  return (
    <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
      {n} · {children}
    </Typography>
  );
}

/** First-run browser extension assistant. Chrome and Edge load the folder unpacked, Firefox as a temporary add-on. */
export function ExtensionSetupDialog({
  open,
  initialBrowser = null,
  initialAll = false,
  onClose
}: {
  open: boolean;
  initialBrowser?: string | null;
  initialAll?: boolean;
  onClose: () => void;
}) {
  const settings = useApp((s) => s.settings);
  const [browsers, setBrowsers] = useState<Browser[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedFolder, setCopiedFolder] = useState<string | null>(null);
  const [allResults, setAllResults] = useState<AllResult[] | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  const baseline = useRef(0);
  const [trusted, setTrusted] = useState(0);
  const [seen, setSeen] = useState<Record<string, number>>({});

  const browser = browsers?.find((b) => b.id === picked) ?? null;
  const firefox = browser?.engine === 'firefox';
  const live = (b: Browser) => isLive(seen, b, browsers ?? []);
  // A new extension asked to be trusted, or the picked browser's extension is talking to Segirt.
  const connected = trusted > baseline.current || (!!browser && live(browser));
  // Another browser that still has no connected extension, offered after one connects.
  const next = browsers?.find((b) => b.id !== picked && !live(b)) ?? null;
  const pastePath = folder ? (firefox ? `${folder}\\manifest.json` : folder) : '';

  useEffect(() => {
    if (!open) return;
    baseline.current = settings?.trustedExtensions.length ?? 0;
    setTrusted(baseline.current);
    setFolder(null);
    setError(null);
    setAllResults(null);
    let alive = true;
    Promise.all([api.browserList(), api.extensionSeen().catch(() => ({}) as Record<string, number>)])
      .then(([list, s]) => {
        if (!alive) return;
        setSeen(s);
        setBrowsers(list);
        const missing = list.filter((b) => !isLive(s, b, list));
        setPicked((cur) =>
          initialBrowser && list.some((b) => b.id === initialBrowser) ? initialBrowser : cur ?? missing[0]?.id ?? list[0]?.id ?? null
        );
        // Browsers whose extension already talks to Segirt need nothing.
        if (initialAll && missing.length) setupAll(missing);
      })
      .catch(() => alive && setBrowsers([]));
    return () => {
      alive = false;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The extension asks for approval in the pair dialog; watch the saved list so this view notices.
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      api
        .getSettings()
        .then((s) => setTrusted(s.trustedExtensions.length))
        .catch(() => {});
      api
        .extensionSeen()
        .then(setSeen)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    setTrusted((n) => Math.max(n, settings?.trustedExtensions.length ?? 0));
  }, [settings?.trustedExtensions.length]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  async function copyFolder(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      setCopiedFolder(path);
      setTimeout(() => setCopiedFolder(null), 1500);
    } catch {
      setCopiedFolder(null);
    }
  }

  async function start() {
    if (!browser) return;
    setBusy(true);
    setError(null);
    try {
      const f = await api.setupExtension(browser.id, false);
      setFolder(f);
      await copy(browser.engine === 'firefox' ? `${f}\\manifest.json` : f);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function setupAll(list: Browser[] | null = browsers) {
    if (!list?.length || allBusy) return;
    setAllBusy(true);
    const results: AllResult[] = list.map((b) => ({ id: b.id, name: b.name, firefox: b.engine === 'firefox', folder: null, error: null }));
    setAllResults([...results]);
    for (const r of results) {
      try {
        r.folder = await api.setupExtension(r.id, false);
      } catch (e) {
        r.error = errorText(e);
      }
      setAllResults([...results]);
    }
    setAllBusy(false);
  }

  async function showFolder() {
    try {
      const f = folder ?? (await api.extensionDir(firefox));
      await api.openPath(f);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function close() {
    onClose();
    if (settings && !settings.extensionSetupDone) await patchSettings({ extensionSetupDone: true });
  }

  const rowLive = (id: string) => {
    const b = browsers?.find((x) => x.id === id);
    return !!b && live(b);
  };

  const pathRow = (value: string, isCopied: boolean, onCopy: () => void, withFolderButton = false) => (
    <Flex direction="row" spacing={2} alignItems="center">
      <TextField fullWidth value={value} onFocus={(e) => e.target.select()} slotProps={{ input: { readOnly: true, sx: mono } }} />
      <Button variant="outlined" startIcon={isCopied ? <Check size={15} /> : <Copy size={15} />} onClick={onCopy} sx={{ flexShrink: 0 }}>
        {isCopied ? t('Copied') : t('Copy')}
      </Button>
      {withFolderButton && (
        <Button variant="outlined" startIcon={<FolderOpen size={15} />} onClick={showFolder} sx={{ flexShrink: 0, minWidth: 'max-content' }}>
          {t('Show folder')}
        </Button>
      )}
    </Flex>
  );

  return (
    <Dialog open={open} onClose={close} maxWidth="sm" fullWidth aria-labelledby="ext-title">
      <DialogTitle id="ext-title" component="div">
        <Flex direction="row" alignItems="flex-start" spacing={3}>
          <IconBox icon={Puzzle} size={38} active />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              {t('Set up the browser extension')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400 }}>
              {t('Sends browser downloads, videos and magnet links to Segirt. Segirt prepares everything; you only confirm two clicks in the browser.')}
            </Typography>
          </Box>
          <IconButton size="small" aria-label={t('Close')} onClick={close}>
            <X size={16} />
          </IconButton>
        </Flex>
      </DialogTitle>

      <DialogContent>
        {connected ? (
          <Alert severity="success" icon={<Check size={18} />} sx={{ mt: 1 }}>
            <Typography variant="subtitle2">{t('The extension is connected')}</Typography>
            <Typography variant="body2">{t('Downloads from your browser now go to Segirt. Look for the Segirt button next to videos.')}</Typography>
          </Alert>
        ) : allResults ? (
          <Flex spacing={3} sx={{ pt: 1 }}>
            <Typography variant="subtitle2">{t('All browsers')}</Typography>
            <Typography variant="body2" color="text.secondary">
              {t('Segirt opened every browser at the right page. Finish in each one; the extension connects by itself after you press “Allow”.')}
            </Typography>
            {allResults.map((r) => (
              <Box key={r.id} sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '12px', p: 3 })}>
                <Flex direction="row" alignItems="center" spacing={2}>
                  <Globe size={15} />
                  <Typography variant="subtitle2" noWrap sx={{ flex: 1 }}>
                    {r.name}
                  </Typography>
                  <Typography variant="caption" sx={(th) => ({ color: r.error ? th.vars.palette.status.danger.fg : r.folder ? th.vars.palette.status.success.fg : th.vars.palette.text.secondary })}>
                    {r.error ? t('Could not open') : rowLive(r.id) ? t('Connected') : !r.folder ? (allBusy ? t('Preparing…') : t('Waiting')) : t('Opened')}
                  </Typography>
                </Flex>
                {r.error ? (
                  <Typography variant="caption" color="error" sx={{ overflowWrap: 'anywhere' }}>
                    {r.error}
                  </Typography>
                ) : r.folder && r.firefox ? (
                  <Flex spacing={2} sx={{ mt: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      {t('Click “Load Temporary Add-on…”.')}
                    </Typography>
                    {pathRow(`${r.folder}\\manifest.json`, copiedFolder === r.folder, () => copyFolder(`${r.folder}\\manifest.json`))}
                  </Flex>
                ) : r.folder ? (
                  <Flex spacing={2} sx={{ mt: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      {t('Turn on “Developer mode”, click “Load unpacked” and paste this folder:')}
                    </Typography>
                    {pathRow(r.folder, copiedFolder === r.folder, () => copyFolder(r.folder ?? ''))}
                  </Flex>
                ) : null}
              </Box>
            ))}
            <Waiting />
          </Flex>
        ) : (
          <Flex spacing={4} sx={{ pt: 1 }}>
            {browsers && browsers.length > 1 && (
              <Button variant="outlined" startIcon={<Puzzle size={15} />} disabled={allBusy} onClick={() => setupAll()}>
                {t('Set up in all {count} browsers at once', { count: browsers.length })}
              </Button>
            )}

            <Box>
              <StepTitle n={1}>{t('Choose your browser')}</StepTitle>
              {browsers === null ? (
                <Typography variant="body2" color="text.secondary">
                  {t('Looking for browsers…')}
                </Typography>
              ) : browsers.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {t('No supported browser was found. Open the extension folder and load it from your browser’s extensions page.')}
                </Typography>
              ) : (
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
                  {browsers.map((b) => {
                    const on = picked === b.id;
                    return (
                      <Box
                        key={b.id}
                        component="button"
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setPicked(b.id);
                          setFolder(null);
                          setError(null);
                        }}
                        sx={(th) => ({
                          all: 'unset',
                          boxSizing: 'border-box',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 2.5,
                          minHeight: 48,
                          px: 3,
                          borderRadius: '12px',
                          cursor: 'pointer',
                          border: `1px solid ${on ? th.vars.palette.brand.main : th.vars.palette.line.main}`,
                          bgcolor: on ? th.vars.palette.background.muted : 'transparent',
                          '&:hover': { bgcolor: th.vars.palette.background.muted },
                          '&:focus-visible': { outline: `2px solid ${th.vars.palette.brand.main}`, outlineOffset: 2 }
                        })}
                      >
                        <Globe size={16} />
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography variant="subtitle2" noWrap>
                            {b.name}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {b.engine === 'firefox' ? 'Firefox' : 'Chromium'}
                          </Typography>
                        </Box>
                        {live(b) && (
                          <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.status.success.fg, display: 'inline-flex', alignItems: 'center', gap: 0.5 })}>
                            <Check size={12} />
                            {t('Connected')}
                          </Typography>
                        )}
                      </Box>
                    );
                  })}
                </Box>
              )}
            </Box>

            {browser && (
              <>
                <Box>
                  <StepTitle n={2}>{t('Open the extensions page')}</StepTitle>
                  <Button variant="contained" fullWidth startIcon={<Zap size={15} />} disabled={busy} onClick={start}>
                    {busy ? t('Preparing…') : folder ? t('Open {name} again', { name: browser.name }) : t('Prepare and open {name}', { name: browser.name })}
                  </Button>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
                    {t('Opens {page} and copies the extension folder’s path for you. The folder comes with Segirt and is updated with it.', { page: browser.extensionsPage })}
                  </Typography>
                </Box>

                {folder && (
                  <Box>
                    <StepTitle n={3}>{t('In {name}', { name: browser.name })}</StepTitle>
                    <Box component="ol" sx={{ m: 0, pl: 5, display: 'flex', flexDirection: 'column', gap: 1.5, typography: 'body1' }}>
                      {firefox ? (
                        <>
                          <li>{t('Click “Load Temporary Add-on…”.')}</li>
                          <li>{t('Press {mod}+V in the file name box and Enter. This picks manifest.json from the copied path.', { mod: 'Ctrl' })}</li>
                        </>
                      ) : (
                        <>
                          <li>{t('Turn on “Developer mode” (top right; in Edge it is in the left menu).')}</li>
                          <li>
                            {t('Click “Load unpacked”, press {mod}+V in the folder box and choose “Select Folder”.', { mod: 'Ctrl' })}{' '}
                            <Typography component="span" variant="body2" color="text.secondary">
                              {t('Or drag the folder onto the extensions page.')}
                            </Typography>
                          </li>
                        </>
                      )}
                      <li>{t('Press “Allow” when Segirt asks. The extension connects by itself.')}</li>
                    </Box>
                    <Box sx={{ mt: 3 }}>{pathRow(pastePath, copied, () => copy(pastePath), true)}</Box>
                    {firefox && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
                        {t('Firefox removes temporary add-ons when it closes. Run this assistant again after restarting Firefox.')}
                      </Typography>
                    )}
                    <Box sx={{ mt: 2 }}>
                      <Waiting />
                    </Box>
                  </Box>
                )}
              </>
            )}

            {error && (
              <Typography variant="body2" color="error" sx={{ overflowWrap: 'anywhere' }}>
                {error}
              </Typography>
            )}
          </Flex>
        )}
      </DialogContent>

      <DialogActions sx={{ justifyContent: connected || allResults ? 'flex-end' : 'space-between' }}>
        {connected ? (
          <>
            {next && (
              <Button
                onClick={() => {
                  baseline.current = trusted;
                  setAllResults(null);
                  setFolder(null);
                  setPicked(next.id);
                }}
              >
                {t('Also set up {name}', { name: next.name })}
              </Button>
            )}
            <Button variant="contained" onClick={close}>
              {t('Done')}
            </Button>
          </>
        ) : allResults ? (
          <>
            <Button onClick={() => setAllResults(null)}>{t('One browser at a time')}</Button>
            <Button onClick={close}>{t('Close')}</Button>
          </>
        ) : (
          <>
            <Button startIcon={<FolderOpen size={15} />} onClick={showFolder}>
              {t('Open extension folder')}
            </Button>
            <Button onClick={close}>{t('Later')}</Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
