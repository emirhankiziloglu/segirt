import { useMemo, useState } from 'react';
import { Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Select, TextField, Typography } from '@mui/material';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { FolderOpen, X } from 'lucide-react';
import { t } from '../../../lib/i18n';
import { toast, useApp } from '../../../lib/store';
import { Flex } from '../../Flex';
import { linksFromText } from './links';
import { analyse, setAddOpen, setPrefs, useGrabber, type LinkOptions, type Priority } from './store';

/** "Analyse and add links": paste text or page addresses, set package options, then scan. */
export function AddLinksDialog({ dir, onDir }: { dir: string; onDir: (dir: string) => void }) {
  const open = useGrabber((s) => s.addOpen);
  const scanPages = useGrabber((s) => s.prefs.scanPages);
  const settings = useApp((s) => s.settings);

  const [text, setText] = useState('');
  const [addDir, setAddDir] = useState('');
  const [pkgName, setPkgName] = useState('');
  const [note, setNote] = useState('');
  const [extractPassword, setExtractPassword] = useState('');
  const [autoExtract, setAutoExtract] = useState(true);
  const [loginUser, setLoginUser] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [priority, setPriority] = useState<Priority>('normal');
  const [analysing, setAnalysing] = useState(false);

  const pasted = useMemo(() => linksFromText(text), [text]);

  function reset() {
    setText('');
    setPkgName('');
    setNote('');
    setExtractPassword('');
    setLoginUser('');
    setLoginPassword('');
    setPriority('normal');
  }

  function close() {
    setAddOpen(false);
    reset();
  }

  // Seed the folder and auto-extract defaults each time the dialog opens.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAddDir(dir || settings?.downloadDir || '');
      setAutoExtract(settings?.autoExtract ?? true);
    }
  }

  async function browse() {
    const res = await openDialog({ directory: true, defaultPath: addDir || undefined }).catch(() => null);
    if (typeof res === 'string') setAddDir(res);
  }

  async function submit() {
    if (!pasted.length || analysing) return;
    setAnalysing(true);
    const opts: LinkOptions = { note: note.trim(), extractPassword: extractPassword.trim(), autoExtract, loginUser: loginUser.trim(), loginPassword, priority };
    const urls = pasted;
    const pkg = pkgName.trim();
    if (addDir) onDir(addDir);
    close();
    const n = await analyse(urls, opts, pkg);
    setAnalysing(false);
    toast(n ? 'success' : 'info', n ? t('{count} links found', { count: n }) : t('No new links were found.'));
  }


  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', pr: 3 }}>
        <Box sx={{ flex: 1 }}>{t('Analyse and add links')}</Box>
        <IconButton aria-label={t('Close')} onClick={close} size="small">
          <X size={16} />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Flex spacing={3} sx={{ pt: 1 }}>
          <TextField
            multiline
            minRows={6}
            maxRows={10}
            fullWidth
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('Enter links, web page addresses or any text that contains links…')}
            slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 } } }}
            autoFocus
          />
          <Flex direction="row" alignItems="center" justifyContent="space-between">
            <Typography variant="caption" color="text.secondary">
              {pasted.length ? t('{count} links recognised', { count: pasted.length }) : t('A number range like file[01-20].zip adds every number.')}
            </Typography>
            <FormControlLabel
              control={<Checkbox size="small" checked={scanPages} onChange={() => setPrefs({ scanPages: !scanPages })} />}
              label={<Typography variant="body2">{t('Scan web pages for links')}</Typography>}
              sx={{ mr: 0 }}
            />
          </Flex>

          <Flex direction="row" spacing={2} alignItems="center">
            <TextField fullWidth value={addDir} onChange={(e) => setAddDir(e.target.value)} placeholder={t('Save to')} />
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={browse} sx={{ flexShrink: 0 }}>
              {t('Browse')}
            </Button>
          </Flex>
          <TextField fullWidth value={pkgName} onChange={(e) => setPkgName(e.target.value)} placeholder={t('Package name, or leave empty to name it automatically')} />
          <TextField fullWidth value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Comment, or leave empty')} />
          <Flex direction="row" spacing={3} alignItems="center">
            <TextField
              fullWidth
              type="password"
              autoComplete="off"
              value={extractPassword}
              onChange={(e) => setExtractPassword(e.target.value)}
              placeholder={t('Password to extract the archives')}
            />
            <FormControlLabel
              control={<Checkbox size="small" checked={autoExtract} onChange={(e) => setAutoExtract(e.target.checked)} />}
              label={<Typography variant="body2">{t('Auto extract')}</Typography>}
              sx={{ mr: 0, flexShrink: 0, whiteSpace: 'nowrap' }}
            />
          </Flex>
          <Flex direction="row" spacing={2}>
            <TextField fullWidth autoComplete="off" value={loginUser} onChange={(e) => setLoginUser(e.target.value)} placeholder={t('User name for protected links')} />
            <TextField
              fullWidth
              type="password"
              autoComplete="off"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder={t('Password for protected links')}
            />
          </Flex>
          <Flex direction="row" spacing={3} alignItems="center">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} sx={{ minWidth: 240 }}>
              <MenuItem value="normal">{t('Normal priority')}</MenuItem>
              <MenuItem value="high">{t('High priority (start first)')}</MenuItem>
              <MenuItem value="low">{t('Low priority (start last)')}</MenuItem>
            </Select>
            <Typography variant="caption" color="text.secondary">
              {t('Applies to these links when you start them.')}
            </Typography>
          </Flex>
          {loginPassword && !loginUser.trim() && (
            <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.warning.main })}>
              {t('Enter a user name too, or the password is not used.')}
            </Typography>
          )}
          {loginPassword && pasted.some((u) => u.toLowerCase().startsWith('http://')) && (
            <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.warning.main })}>
              {t('Passwords are only sent over encrypted (HTTPS) links.')}
            </Typography>
          )}
        </Flex>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={close}>
          {t('Cancel')}
        </Button>
        <Button variant="contained" disabled={!pasted.length || analysing} onClick={submit}>
          {analysing ? '…' : t('Continue')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
