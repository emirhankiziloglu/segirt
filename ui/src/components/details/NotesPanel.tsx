import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Box, Button, Chip, MenuItem, Select, TextField, Typography } from '@mui/material';
import { Plus } from 'lucide-react';
import type { Download } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { toast, useApp } from '../../lib/store';
import { Field } from '../common';
import { Flex } from '../Flex';
import { autoCategoryOf, categoryChoices, categoryLabel, setCategory, signatureView, tagSx } from './lib';

/** Category, tags, note, mirrors and the digital signature of one download (upstream NotesPanel). */
export function NotesPanel({ d }: { d: Download }) {
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [mirrors, setMirrors] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setTags([...(d.tags ?? [])]);
    setNote(d.note ?? '');
    setMirrors((d.mirrors ?? []).join('\n'));
    setTagInput('');
    setDirty(false);
  }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const known = useMemo(() => [...new Set(downloads.flatMap((x) => x.tags ?? []))].filter((x) => !tags.includes(x)).slice(0, 12), [downloads, tags]);
  const sig = signatureView(d.signature);
  const choices = categoryChoices(settings);

  const addTag = (text: string) => {
    const v = text.trim().replace(/^#/, '');
    if (v && !tags.includes(v) && tags.length < 20) {
      setTags([...tags, v]);
      setDirty(true);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag(tagInput);
      setTagInput('');
    } else if (e.key === 'Backspace' && !tagInput && tags.length) {
      setTags(tags.slice(0, -1));
      setDirty(true);
    }
  };

  const save = async () => {
    const all = tagInput.trim() ? [...tags, tagInput.trim().replace(/^#/, '')].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 20) : tags;
    try {
      await api.setDownloadMeta(d.id, all, note);
      if (d.kind === 'http') await api.setDownloadMirrors(d.id, mirrors.split('\n').map((m) => m.trim()).filter(Boolean));
      setTags(all);
      setTagInput('');
      setDirty(false);
      toast('success', t('Saved'));
    } catch (e) {
      toast('error', errorText(e));
    }
  };

  return (
    <Flex spacing={4}>
      <Field label={t('Category')} help={d.categoryOverride ? t('Chosen by you, regardless of the file type. It stays until you change it.') : undefined}>
        <Select
          value={d.categoryOverride ?? ''}
          displayEmpty
          onChange={(e) => setCategory([d.id], String(e.target.value) || null)}
          renderValue={(v) => (v ? categoryLabel(String(v), settings) : t('Automatic ({name})', { name: categoryLabel(autoCategoryOf(d, settings), settings) }))}
        >
          <MenuItem value="">{t('Automatic ({name})', { name: categoryLabel(autoCategoryOf(d, settings), settings) })}</MenuItem>
          {choices.map((c) => (
            <MenuItem key={c.id} value={c.id}>
              {c.label}
            </MenuItem>
          ))}
        </Select>
      </Field>

      <Field label={t('Tags')}>
        <Box
          sx={(th) => ({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 1,
            minHeight: 40,
            px: 2,
            py: 1,
            borderRadius: '10px',
            border: `1px solid ${th.vars.palette.line.strong}`,
            '&:focus-within': { borderColor: th.vars.palette.brand.main }
          })}
        >
          {tags.map((tag) => (
            <Chip
              key={tag}
              size="small"
              variant="outlined"
              label={tag}
              onDelete={() => {
                setTags(tags.filter((x) => x !== tag));
                setDirty(true);
              }}
              sx={(th) => ({ ...tagSx(tag)(th) })}
            />
          ))}
          <Box
            component="input"
            value={tagInput}
            placeholder={tags.length ? '' : t('Add a tag and press Enter')}
            aria-label={t('Tags')}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={onKey}
            sx={{ flex: 1, minWidth: 120, border: 0, outline: 0, bgcolor: 'transparent', font: 'inherit', fontSize: 13, color: 'text.primary' }}
          />
        </Box>
        {known.length > 0 && (
          <Flex direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
            {known.map((k) => (
              <Chip key={k} size="small" variant="outlined" icon={<Plus size={12} />} label={k} onClick={() => addTag(k)} sx={(th) => ({ ...tagSx(k)(th), opacity: 0.8, '&:hover': { opacity: 1 } })} />
            ))}
          </Flex>
        )}
      </Field>

      <Field label={t('Note')}>
        <TextField
          multiline
          minRows={2}
          maxRows={6}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setDirty(true);
          }}
          placeholder={t('Anything you want to remember about this download')}
          slotProps={{ htmlInput: { maxLength: 2000 } }}
        />
      </Field>

      {d.kind === 'http' && (
        <Field label={t('Mirror links')} help={t('One per line. If the download fails, it continues from the next mirror by itself.')}>
          <TextField
            multiline
            minRows={2}
            maxRows={6}
            value={mirrors}
            onChange={(e) => {
              setMirrors(e.target.value);
              setDirty(true);
            }}
            placeholder="https://mirror.example.com/file.zip"
            slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } } }}
          />
        </Field>
      )}

      {sig && (
        <Flex direction="row" spacing={3} alignItems="baseline">
          <Typography variant="body2" color="text.secondary" sx={{ width: 132, flexShrink: 0 }}>
            {t('Digital signature')}
          </Typography>
          <Typography variant="body2" color={sig.tone === 'ok' ? 'success.main' : sig.tone === 'warn' ? 'warning.main' : 'error.main'}>
            {sig.valid ? t('Signed by {name}', { name: sig.text }) : t(sig.text)}
          </Typography>
        </Flex>
      )}

      <Box>
        <Button variant="contained" disabled={!dirty && !tagInput.trim()} onClick={save}>
          {t('Save')}
        </Button>
      </Box>
    </Flex>
  );
}
