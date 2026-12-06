import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  Radio,
  TextField,
  Typography
} from '@mui/material';
import { Archive, FolderOpen, Globe, Play } from 'lucide-react';
import { api, errorText } from '../../lib/api';
import { t, tc } from '../../lib/i18n';
import { bytes, hostOf } from '../../lib/format';
import { run, toast, useApp } from '../../lib/store';
import { Field, StatusBadge } from '../common';
import { Flex } from '../Flex';
import {
  PROGRAM_FILE_FULL,
  choosePlaybackFile,
  dialogs,
  isDisguised,
  selection,
  signatureView,
  stopWatching
} from './lib';

/* ---------- remove one or many downloads ---------- */

function RemoveDialog() {
  const targets = dialogs.use((s) => s.removeTargets);
  const deleteDefault = useApp((s) => !!s.settings?.deleteFilesByDefault);
  const shredDefault = useApp((s) => !!s.settings?.shredDownloads);
  const [withFile, setWithFile] = useState(false);
  const [shred, setShred] = useState(false);
  const open = targets.length > 0;
  const allDone = targets.every((d) => d.status === 'completed');

  useEffect(() => {
    if (!open) return;
    setWithFile(deleteDefault && allDone);
    setShred(shredDefault);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => dialogs.set({ removeTargets: [] });
  const confirm = () => {
    const ids = targets.map((d) => d.id);
    const files = withFile;
    const sh = withFile && shred;
    close();
    selection.set({ checked: selection.get().checked.filter((id) => !ids.includes(id)) });
    if (ids.length === 1) run(() => api.remove(ids[0], files, sh), files ? t('Removed and deleted') : t('Removed from the list'));
    else run(() => api.removeMany(ids, files, sh), files ? t('Removed and deleted') : t('Removed from the list'));
  };

  return (
    <Dialog open={open} onClose={close} maxWidth="xs" fullWidth aria-labelledby="remove-title">
      <DialogTitle id="remove-title">{targets.length > 1 ? t('Remove {count} downloads', { count: targets.length }) : t('Remove the download?')}</DialogTitle>
      <DialogContent>
        <Box component="ul" sx={{ m: 0, mb: 3, p: 0, listStyle: 'none', maxHeight: 140, overflowY: 'auto' }}>
          {targets.slice(0, 6).map((d) => (
            <Typography key={d.id} component="li" variant="body2" noWrap title={d.name} sx={{ py: 0.25 }}>
              {d.name}
            </Typography>
          ))}
          {targets.length > 6 && (
            <Typography component="li" variant="body2" color="text.secondary" sx={{ py: 0.25 }}>
              {t('and {count} more', { count: targets.length - 6 })}
            </Typography>
          )}
        </Box>
        <FormControlLabel
          control={<Checkbox checked={withFile} onChange={(e) => setWithFile(e.target.checked)} />}
          label={allDone ? t('Also delete the file from the disk') : t('Also delete the partly downloaded file')}
        />
        <Box sx={{ pl: 6.5, mt: -0.5, opacity: withFile ? 1 : 0.45 }}>
          <FormControlLabel
            control={<Checkbox size="small" checked={shred} disabled={!withFile} onChange={(e) => setShred(e.target.checked)} />}
            label={
              <Box>
                <Typography variant="body2">{t('Shred them so they cannot be recovered')}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('Overwrites the files before deleting them. Slower, and they do not go to the Recycle Bin.')}
                </Typography>
              </Box>
            }
            sx={{ alignItems: 'flex-start' }}
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button autoFocus onClick={close}>
          {t('Cancel')}
        </Button>
        <Button variant="contained" color={withFile ? 'error' : 'primary'} onClick={confirm}>
          {withFile && shred ? t('Remove and shred') : withFile ? t('Remove and delete') : t('Remove')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* ---------- "start this program / open this file?" ---------- */

function ConfirmOpenDialog() {
  const d = dialogs.use((s) => s.confirmOpen);
  const settings = useApp((s) => s.settings);
  const close = () => dialogs.set({ confirmOpen: null });
  if (!d) return null;
  const disguised = isDisguised(d, settings);
  const program = PROGRAM_FILE_FULL.test(d.name) || disguised;
  const sig = signatureView(d.signature);
  const danger = d.scanState === 'threat';
  return (
    <Dialog open onClose={close} maxWidth="xs" fullWidth aria-labelledby="open-title">
      <DialogTitle id="open-title">{program ? t('Start this program?') : t('Open this file?')}</DialogTitle>
      <DialogContent>
        <Typography variant="body1" sx={{ mb: 1, overflowWrap: 'anywhere', fontWeight: 600 }}>
          {d.name}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 2 }}>
          {[bytes(d.total), hostOf(d.url)].filter((x) => x && x !== '—').join(' · ')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {program
            ? t('{name} was downloaded from the internet. Start it only if you trust where it came from.', { name: d.name })
            : t('{name} was downloaded from the internet. Open it only if you trust where it came from.', { name: d.name })}
        </Typography>
        <Flex spacing={2}>
          {disguised && (
            <Alert severity="error" icon={false}>
              {t('The name of this file hides that it is a program, for example “invoice.pdf.exe”. This is a common trick of malware.')}
            </Alert>
          )}
          {sig && (
            <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
              <Typography variant="body2">{t('Digital signature')}</Typography>
              <StatusBadge tone={sig.valid ? 'success' : sig.tone === 'bad' ? 'danger' : 'pending'} label={sig.valid ? sig.text : t(sig.text)} />
            </Flex>
          )}
          {d.scanState === 'threat' && (
            <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
              <Typography variant="body2">{t('Antivirus')}</Typography>
              <StatusBadge tone="danger" label={t('Blocked by your antivirus')} />
            </Flex>
          )}
          {d.scanState === 'marked' && (
            <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
              <Typography variant="body2">SmartScreen</Typography>
              <StatusBadge tone="success" label={t('Checks the file when it starts')} />
            </Flex>
          )}
        </Flex>
      </DialogContent>
      <DialogActions>
        <Button autoFocus variant={danger ? 'outlined' : 'text'} onClick={close}>
          {t('Cancel')}
        </Button>
        <Button
          variant={danger ? 'text' : 'contained'}
          color={danger ? 'error' : 'primary'}
          onClick={() => {
            close();
            run(() => api.openFile(d.id, true));
          }}
        >
          {danger ? (program ? t('Start anyway') : t('Open anyway')) : program ? tc('button', 'Start') : t('Open')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* ---------- "this site needs a login" (401) ---------- */

function LoginDialog() {
  const d = dialogs.use((s) => s.loginFor);
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [remember, setRemember] = useState(true);
  useEffect(() => {
    if (d) {
      setUser(d.loginUser ?? '');
      setPass('');
      setRemember(true);
    }
  }, [d?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => dialogs.set({ loginFor: null });
  if (!d) return null;
  const submit = async () => {
    const ok = await run(() => api.setDownloadLogin(d.id, user.trim(), pass, remember).then(() => true));
    if (ok) close();
  };
  return (
    <Dialog open onClose={close} maxWidth="xs" fullWidth aria-labelledby="login-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <DialogTitle id="login-title">{t('This site needs a login')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }} noWrap title={d.url}>
            {hostOf(d.url)}
          </Typography>
          <Flex spacing={3}>
            <Field label={t('User name')}>
              <TextField autoFocus value={user} onChange={(e) => setUser(e.target.value)} slotProps={{ htmlInput: { autoComplete: 'username' } }} />
            </Field>
            <Field label={t('Password')}>
              <TextField type="password" value={pass} onChange={(e) => setPass(e.target.value)} slotProps={{ htmlInput: { autoComplete: 'current-password' } }} />
            </Field>
            <FormControlLabel
              control={<Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />}
              label={t('Remember for this site, so its other downloads log in by themselves')}
            />
            <Typography variant="caption" color="text.secondary">
              {t('The login is only sent over HTTPS. Saved passwords are encrypted with your Windows account.')}
            </Typography>
          </Flex>
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!user.trim()}>
            {t('Log in and retry')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/* ---------- choose an archive password (several are saved) ---------- */

function PasswordDialog() {
  const d = dialogs.use((s) => s.passwordFor);
  const saved = useApp((s) => (s.settings?.extractPasswords ?? []).map((p) => p.trim()).filter(Boolean));
  const [choice, setChoice] = useState<number | 'all' | 'other'>(0);
  const [other, setOther] = useState('');
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (d) {
      setChoice(0);
      setOther('');
      setShow(false);
    }
  }, [d?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => dialogs.set({ passwordFor: null });
  if (!d) return null;
  const submit = async () => {
    const password = choice === 'all' ? null : choice === 'other' ? other.trim() : saved[choice];
    if (choice === 'other' && !password) return;
    close();
    await api.extractWithPassword(d.id, password ?? null).catch((e) => toast('error', errorText(e)));
  };
  return (
    <Dialog open onClose={close} maxWidth="xs" fullWidth aria-labelledby="pw-title">
      <DialogTitle id="pw-title">{t('Choose a password')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" noWrap title={d.name} sx={{ mb: 2 }}>
          {d.name}
        </Typography>
        <Flex direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {t('Saved passwords')}
          </Typography>
          <Button size="small" onClick={() => setShow(!show)}>
            {show ? t('Hide') : t('Show')}
          </Button>
        </Flex>
        <List dense disablePadding sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '10px', maxHeight: 240, overflowY: 'auto' })}>
          {saved.map((p, i) => (
            <ListItemButton key={i} selected={choice === i} onClick={() => setChoice(i)}>
              <Radio size="small" checked={choice === i} tabIndex={-1} />
              <ListItemText primary={show ? p : '•'.repeat(Math.min(12, Math.max(6, p.length)))} slotProps={{ primary: { sx: { fontFamily: 'ui-monospace, Consolas, monospace' } } }} />
            </ListItemButton>
          ))}
          <ListItemButton selected={choice === 'all'} onClick={() => setChoice('all')}>
            <Radio size="small" checked={choice === 'all'} tabIndex={-1} />
            <ListItemText primary={t('Try all saved passwords')} />
          </ListItemButton>
          <ListItemButton selected={choice === 'other'} onClick={() => setChoice('other')}>
            <Radio size="small" checked={choice === 'other'} tabIndex={-1} />
            <TextField
              size="small"
              fullWidth
              type={show ? 'text' : 'password'}
              placeholder={t('Another password…')}
              value={other}
              onFocus={() => setChoice('other')}
              onChange={(e) => setOther(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              slotProps={{ htmlInput: { autoComplete: 'off' } }}
            />
          </ListItemButton>
        </List>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2 }}>
          {t('A new password you type here is saved for next time.')}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{t('Cancel')}</Button>
        <Button variant="contained" startIcon={<Archive size={16} />} disabled={choice === 'other' && !other.trim()} onClick={submit}>
          {t('Extract')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* ---------- VirusTotal result ---------- */

function VirusTotalDialog() {
  const r = dialogs.use((s) => s.vtResult);
  const close = () => dialogs.set({ vtResult: null });
  if (!r) return null;
  const bad = r.malicious > 0;
  const warn = !bad && r.suspicious > 0;
  const title =
    r.state === 'queued'
      ? t('Uploaded, the analysis is still running')
      : bad
        ? t('{count} security vendors flagged this file', { count: r.malicious })
        : warn
          ? t('{count} security vendors find this file suspicious', { count: r.suspicious })
          : t('No security vendor flagged this file');
  return (
    <Dialog open onClose={close} maxWidth="xs" fullWidth aria-label="VirusTotal">
      <DialogTitle>
        <Typography variant="caption" color="text.secondary" component="div">
          VirusTotal
        </Typography>
        {title}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" noWrap title={r.name} sx={{ mb: 2 }}>
          {r.name}
        </Typography>
        {r.state === 'found' && (
          <Flex spacing={1.5} sx={{ mb: 2 }}>
            <Flex direction="row" justifyContent="space-between" alignItems="baseline">
              <Typography variant="body2" color="text.secondary">
                {t('Detections')}
              </Typography>
              <Typography variant="h6" className="tabular-nums" color={bad ? 'error' : warn ? 'warning.main' : 'success.main'}>
                {r.malicious + r.suspicious} / {r.engines}
              </Typography>
            </Flex>
            <LinearProgress variant="determinate" value={r.engines ? ((r.malicious + r.suspicious) / r.engines) * 100 : 0} color={bad ? 'error' : warn ? 'warning' : 'success'} />
            {r.label && (
              <Typography variant="body2">
                <Box component="span" color="text.secondary">
                  {t('Threat name')}:{' '}
                </Box>
                <Box component="span" sx={{ fontFamily: 'ui-monospace, Consolas, monospace' }} color="error.main">
                  {r.label}
                </Box>
              </Typography>
            )}
          </Flex>
        )}
        <Typography variant="caption" color="text.secondary" className="selectable" sx={{ fontFamily: 'ui-monospace, Consolas, monospace', overflowWrap: 'anywhere' }} component="div">
          SHA-256 {r.sha256}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button startIcon={<Globe size={16} />} onClick={() => api.openUrl(r.link).catch(() => {})}>
          {t('Open on VirusTotal')}
        </Button>
        <Button variant="contained" onClick={close}>
          {t('Close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* ---------- play while downloading ---------- */

function PlaybackDialog() {
  const p = dialogs.use((s) => s.playback);
  useEffect(() => {
    if (!p) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && stopWatching();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [!!p]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const busy = p.state === 'resolving' || p.state === 'adding';
  const step =
    p.state === 'resolving'
      ? t('Getting the torrent’s file list…')
      : p.state === 'adding'
        ? t('Preparing the file for playback…')
        : p.state === 'choose'
          ? t('This torrent has several videos. Choose one:')
          : p.state === 'ready'
            ? p.opened
              ? t('Opened in your media player.')
              : t('No app is set to open .m3u playlists. Show the playlist and open it with your player, for example VLC.')
            : p.state === 'cancelled'
              ? t('Cancelled.')
              : (p.error ?? '');
  const act = (fn: () => Promise<unknown>) => run(fn);
  return (
    <Dialog open onClose={() => stopWatching()} maxWidth="xs" fullWidth aria-labelledby="play-title">
      <DialogTitle id="play-title">
        {t('Watch in system player')}
        <Typography variant="body2" color="text.secondary" noWrap title={p.title} component="div">
          {p.title || t('Torrent')}
        </Typography>
      </DialogTitle>
      <DialogContent>
        {busy && <LinearProgress sx={{ mb: 2 }} />}
        <Typography variant="body2" color={p.state === 'failed' ? 'error' : 'text.primary'} sx={{ overflowWrap: 'anywhere' }}>
          {step}
        </Typography>
        {p.state === 'choose' && (
          <List dense disablePadding sx={(th) => ({ mt: 2, border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '10px', maxHeight: 260, overflowY: 'auto' })}>
            {p.files.map((f) => (
              <ListItemButton key={f.index} onClick={() => choosePlaybackFile(f.index)}>
                <ListItemText primary={f.name} secondary={bytes(f.size)} slotProps={{ primary: { noWrap: true, title: f.name } }} />
              </ListItemButton>
            ))}
          </List>
        )}
        {(p.state === 'ready' || busy) && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2 }}>
            {t('The file downloads while it plays, so keep Segirt running. Your player decodes the video itself; if it cannot play the format, try another player.')}{' '}
            {p.reused && t('This torrent was already in your downloads, so that download is used.')}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        {p.state === 'ready' ? (
          <>
            <Button startIcon={<FolderOpen size={16} />} onClick={() => act(() => api.playbackReveal(p.id))}>
              {t('Show playlist')}
            </Button>
            <Button variant="contained" startIcon={<Play size={16} />} onClick={() => act(() => api.playbackOpen(p.id))}>
              {t('Open again')}
            </Button>
          </>
        ) : busy || p.state === 'choose' ? (
          <Button onClick={() => stopWatching()}>{t('Cancel')}</Button>
        ) : (
          <Button onClick={() => stopWatching()}>{t('Close')}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** Mount once in App. Hosts every dialog that acts on downloads: remove, open confirmation, login, archive password, VirusTotal and playback. */
export function DownloadDialogs() {
  return (
    <>
      <RemoveDialog />
      <ConfirmOpenDialog />
      <LoginDialog />
      <PasswordDialog />
      <VirusTotalDialog />
      <PlaybackDialog />
    </>
  );
}
