// Owner: settings-files agent. Section: archives (automatic extraction, after-extract action, saved passwords).
import { useState } from 'react';
import { Box, Button, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import { Archive, ChevronDown, ChevronUp, Eye, EyeOff, Lock, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import type { Settings } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { ChoiceGrid } from './ChoiceGrid';
import { Row, Section, TextSetting, Toggle, useSettings } from './kit';

const AFTER_EXTRACT: { value: Settings['archiveAfterExtract']; icon: typeof Archive; title: string; desc: string }[] = [
  { value: 'keep', icon: Archive, title: 'Keep the archive', desc: 'Nothing is deleted.' },
  { value: 'recycle', icon: RefreshCw, title: 'Move it to the Recycle Bin', desc: 'You can still get it back from the Recycle Bin.' },
  { value: 'delete', icon: Trash2, title: 'Delete it', desc: 'Deleted for good, without the Recycle Bin.' },
  { value: 'shred', icon: ShieldAlert, title: 'Shred it', desc: 'Overwritten before it is deleted, so it cannot be recovered.' }
];

export function ExtractSettings() {
  const s = useSettings();
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [fresh, setFresh] = useState('');
  if (!s) return null;
  const passwords = s.extractPasswords ?? [];
  const off = !s.autoExtract;
  const save = (list: string[]) => patchSettings({ extractPasswords: list });
  function add() {
    const p = fresh.trim();
    if (!p) return;
    if (!passwords.includes(p)) save([...passwords.filter((x) => x.trim()), p]);
    setFresh('');
  }
  function move(i: number, by: number) {
    const list = [...passwords];
    [list[i], list[i + by]] = [list[i + by], list[i]];
    setShown(new Set());
    save(list);
  }

  return (
    <>
      <Section title={t('Archives')}>
        <Toggle k="autoExtract" label={t('Extract archives automatically')} help={t('On by default. Finished archives are unpacked by themselves: ZIP, 7z, RAR, tar and compressed files (.gz, .tgz, .bz2, .xz, .zst, .lz), also when they are larger than 50 GB. Split archives (name.part1.rar, name.7z.001, name.zip.001) are unpacked when all of their parts have finished. No other program is needed.')} />
        <Toggle k="extractSubfolder" disabled={off} label={t('Extract into a folder named after the archive')} help={t('On by default, so the files of different archives do not mix.')} />
        <Row label={t('After extracting')} help={t('What happens to the archive and all of its parts once everything was extracted without errors.')} disabled={off} />
        <ChoiceGrid
          label={t('After extracting')}
          disabled={off}
          value={s.archiveAfterExtract ?? 'keep'}
          options={AFTER_EXTRACT.map((o) => ({ value: o.value, title: t(o.title), desc: t(o.desc), icon: <o.icon size={14} /> }))}
          onChange={(v) => patchSettings({ archiveAfterExtract: v })}
        />
      </Section>

      <Section title={t('Passwords for archives')} description={t("With one saved password, locked archives use it by themselves. With several, you choose which one to use, or they are tried one after another. Passwords that link-protection sites send with Click'n'Load are added here by themselves.")}>
        <Box sx={(th) => ({ maxWidth: 620, border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '10px', overflow: 'hidden' })}>
          {passwords.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 3, py: 3 }}>
              {t('No passwords saved yet.')}
            </Typography>
          )}
          {passwords.map((p, i) => (
            <Flex key={i} direction="row" alignItems="center" spacing={1} sx={(th) => ({ px: 2, py: 1.5, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
              <Typography variant="caption" color="text.secondary" sx={{ width: 20, textAlign: 'end', flexShrink: 0 }}>
                {i + 1}
              </Typography>
              <Lock size={14} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <TextSetting value={p} width="100%" mono password={!shown.has(i)} ariaLabel={t('Passwords for archives')} onCommit={(v) => save(passwords.map((x, j) => (j === i ? v : x)))} />
              </Box>
              <Tooltip title={shown.has(i) ? t('Hide') : t('Show')}>
                <IconButton
                  size="small"
                  aria-label={shown.has(i) ? t('Hide') : t('Show')}
                  onClick={() => {
                    const n = new Set(shown);
                    if (n.has(i)) n.delete(i);
                    else n.add(i);
                    setShown(n);
                  }}
                >
                  {shown.has(i) ? <EyeOff size={16} /> : <Eye size={16} />}
                </IconButton>
              </Tooltip>
              <IconButton size="small" aria-label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)}>
                <ChevronUp size={16} />
              </IconButton>
              <IconButton size="small" aria-label={t('Move down')} disabled={i === passwords.length - 1} onClick={() => move(i, 1)}>
                <ChevronDown size={16} />
              </IconButton>
              <IconButton
                size="small"
                color="error"
                aria-label={t('Remove')}
                onClick={() => {
                  setShown(new Set());
                  save(passwords.filter((_, j) => j !== i));
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </Flex>
          ))}
          <Flex direction="row" alignItems="center" spacing={2} sx={{ p: 2 }}>
            <TextField
              fullWidth
              type="password"
              value={fresh}
              placeholder={t('New password…')}
              autoComplete="off"
              onChange={(e) => setFresh(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              slotProps={{ htmlInput: { 'aria-label': t('New password…'), style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } } }}
            />
            <Button variant="outlined" startIcon={<Plus size={16} />} disabled={!fresh.trim()} onClick={add} sx={{ flexShrink: 0 }}>
              {t('Add')}
            </Button>
          </Flex>
        </Box>
        <Toggle k="extractAskPassword" label={t('Ask which password to use when several are saved')} help={t('On by default. A locked archive shows Choose a password in the list, where you pick one, type another or try them all. Turned off, the passwords are tried in the order above.')} />
      </Section>
    </>
  );
}
