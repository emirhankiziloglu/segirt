import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Collapse,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  TextField,
  Typography
} from '@mui/material';
import { ChevronDown, FolderOpen } from 'lucide-react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { AddRequest, ProbeInfo } from '../types';
import { api, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, extension, hostOf } from '../lib/format';
import { CATEGORIES } from '../lib/model';
import { addChecked, useApp } from '../lib/store';
import { Field } from './common';
import { Flex } from './Flex';

type When = 'now' | 'later' | 'paused';

function splitLinks(text: string): string[] {
  return text
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => /^(https?:\/\/|magnet:|ftp:\/\/)/i.test(s));
}

function guessCategory(name: string, overrides: Record<string, string[]>): string {
  const ext = extension(name);
  for (const [k, list] of Object.entries(overrides)) if (list.includes(ext)) return k;
  const hit = CATEGORIES.find((c) => c.defaults.includes(ext) && !overrides[c.key]);
  return hit?.key ?? 'other';
}

export function AddForm({
  initial,
  onDone,
  onCancel,
  autoFocus = true
}: {
  initial?: AddRequest | null;
  onDone: (id: string | null, count: number) => void;
  onCancel: () => void;
  autoFocus?: boolean;
}) {
  const settings = useApp((s) => s.settings);
  const [text, setText] = useState(initial?.url ?? '');
  const [filename, setFilename] = useState(initial?.filename ?? '');
  const [dir, setDir] = useState<string>(initial?.dir ?? '');
  const [when, setWhen] = useState<When>(initial?.startPaused ? 'paused' : 'now');
  const [threads, setThreads] = useState<number>(0);
  const [more, setMore] = useState(false);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [probing, setProbing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{ name: string; resolve: (ok: boolean) => void } | null>(null);
  const ticket = useRef(0);

  const links = useMemo(() => splitLinks(text), [text]);
  const single = links.length === 1 ? links[0] : null;

  useEffect(() => {
    setProbe(null);
    setError(null);
    if (!single || !/^https?:/i.test(single)) return;
    const my = ++ticket.current;
    setProbing(true);
    const timer = setTimeout(async () => {
      try {
        const p = await api.probeUrl(single, initial?.referrer ?? null, initial?.cookies);
        if (my !== ticket.current) return;
        setProbe(p);
        if (p.error) setError(p.error);
        if (!initial?.filename && p.filename) setFilename((f) => f || p.filename || '');
      } catch (e) {
        if (my === ticket.current) setError(errorText(e));
      } finally {
        if (my === ticket.current) setProbing(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [single]); // eslint-disable-line react-hooks/exhaustive-deps

  const category = filename ? guessCategory(filename, settings?.categoryExtensions ?? {}) : null;
  const catLabel = category ? t(CATEGORIES.find((c) => c.key === category)?.label ?? 'Other') : null;

  async function pickFolder() {
    const picked = await openDialog({ directory: true, defaultPath: dir || settings?.downloadDir || undefined }).catch(() => null);
    if (typeof picked === 'string') setDir(picked);
  }

  const confirmDuplicate = (name: string) => new Promise<boolean>((resolve) => setDuplicate({ name, resolve }));

  async function submit() {
    if (!links.length || busy) return;
    setBusy(true);
    setError(null);
    let last: string | null = null;
    let added = 0;
    for (const url of links) {
      const req: AddRequest = {
        ...(initial ?? {}),
        url,
        kind: initial?.kind ?? 'auto',
        filename: links.length === 1 && filename.trim() ? filename.trim() : initial?.filename ?? null,
        dir: dir || null,
        threads: threads || null,
        later: when === 'later',
        startPaused: when !== 'now'
      };
      const id = await addChecked(req, confirmDuplicate);
      setDuplicate(null);
      if (id) {
        last = id;
        added++;
      }
    }
    setBusy(false);
    if (added) onDone(last, added);
  }

  const size = probe?.total ? bytes(probe.total) : null;

  return (
    <Box
      component="form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      sx={{ display: 'flex', flexDirection: 'column', gap: 5 }}
    >
      <Field
        label={t('Link')}
        htmlFor="add-link"
        help={links.length > 1 ? t('{n} links will be added to the queue.', { n: links.length }) : t('HTTP(S), FTP or magnet. Paste several links on separate lines to add them together.')}
      >
        <TextField
          id="add-link"
          autoFocus={autoFocus}
          multiline
          minRows={2}
          maxRows={6}
          value={text}
          placeholder="https://"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && links.length) {
              e.preventDefault();
              submit();
            }
          }}
          slotProps={{ htmlInput: { spellCheck: false } }}
        />
      </Field>

      {single && (
        <Box sx={(t) => ({ p: 3.5, borderRadius: '12px', bgcolor: t.vars.palette.background.muted })}>
          <Flex direction="row" spacing={3} alignItems="baseline" justifyContent="space-between">
            <Typography variant="body2" color="text.secondary" noWrap>
              {hostOf(single) || single}
            </Typography>
            <Typography variant="body2" color="text.secondary" className="tabular-nums" sx={{ flexShrink: 0 }}>
              {probing
                ? t('Checking the link…')
                : probe
                  ? [size ?? t('Size unknown'), probe.resumable ? t('Resumable, parallel') : t('Single stream'), catLabel].filter(Boolean).join(' · ')
                  : ''}
            </Typography>
          </Flex>
        </Box>
      )}

      {single && (
        <Field label={t('File name')} htmlFor="add-name">
          <TextField id="add-name" value={filename} onChange={(e) => setFilename(e.target.value)} placeholder={t('From the server')} />
        </Field>
      )}

      <Field
        label={t('Save to')}
        help={dir ? t('Only this download goes to the chosen folder.') : t('Category folder under {dir}', { dir: settings?.downloadDir ?? '' })}
      >
        <Flex direction="row" spacing={2}>
          <TextField fullWidth value={dir} placeholder={catLabel ? t('Automatic ({category})', { category: catLabel }) : t('Automatic by category')} onChange={(e) => setDir(e.target.value)} />
          <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={pickFolder} sx={{ flexShrink: 0, minWidth: 'max-content' }}>
            {t('Choose…')}
          </Button>
        </Flex>
      </Field>

      <Box>
        <Button size="small" variant="text" onClick={() => setMore((m) => !m)} endIcon={<ChevronDown size={16} style={{ transform: more ? 'rotate(180deg)' : undefined, transition: 'transform 200ms' }} />} aria-expanded={more}>
          {t('More options')}
        </Button>
        <Collapse in={more}>
          <Flex spacing={4} sx={{ pt: 3 }}>
            <Field label={t('Start')}>
              <RadioGroup row value={when} onChange={(e) => setWhen(e.target.value as When)}>
                <FormControlLabel value="now" control={<Radio size="small" />} label={t('Now')} />
                <FormControlLabel value="later" control={<Radio size="small" />} label={t('With the scheduler')} />
                <FormControlLabel value="paused" control={<Radio size="small" />} label={t('Add paused')} />
              </RadioGroup>
            </Field>
            <Field label={t('Connection cap')} help={t('Automatic picks the number from the file size and how the server behaves.')}>
              <Select value={threads} onChange={(e) => setThreads(Number(e.target.value))}>
                <MenuItem value={0}>{t('Automatic ({n})', { n: settings?.threads ?? 8 })}</MenuItem>
                {[1, 2, 4, 8, 16, 32].map((n) => (
                  <MenuItem key={n} value={n}>
                    {n}
                  </MenuItem>
                ))}
              </Select>
            </Field>
          </Flex>
        </Collapse>
      </Box>

      {duplicate && (
        <Alert
          severity="warning"
          action={
            <Flex direction="row" spacing={1}>
              <Button size="small" color="inherit" onClick={() => duplicate.resolve(false)}>
                {t('Skip')}
              </Button>
              <Button size="small" color="inherit" variant="outlined" onClick={() => duplicate.resolve(true)}>
                {t('Add anyway')}
              </Button>
            </Flex>
          }
        >
          {t('{name} is already in the list.', { name: duplicate.name })}
        </Alert>
      )}
      {error && !duplicate && (
        <Alert severity="warning" variant="outlined">
          {error}
        </Alert>
      )}

      <Flex direction="row" spacing={2} justifyContent="flex-end">
        <Button variant="text" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button type="submit" variant="contained" disabled={!links.length || busy}>
          {busy ? t('Adding…') : when === 'now' ? t('Start download') : t('Add to queue')}
        </Button>
      </Flex>
    </Box>
  );
}
