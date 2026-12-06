// Owner: settings-files agent. Section: rules (Rename & move rules, Settings.fileRules).
import { Box, Button, IconButton, MenuItem, Select, Switch, Tooltip, Typography } from '@mui/material';
import { ChevronDown, ChevronUp, FolderOpen, Plus, Trash2 } from 'lucide-react';
import type { FileRule } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { Section, TextSetting, pickFolder, useSettings } from './kit';

const PLACEHOLDER: Record<FileRule['field'], string> = { ext: 'pdf epub', host: 'files.example.com', name: '*S01E??*' };

export function RulesSettings() {
  const s = useSettings();
  if (!s) return null;
  const rules = s.fileRules ?? [];
  const save = (next: FileRule[]) => patchSettings({ fileRules: next });
  const update = (i: number, patch: Partial<FileRule>) => save(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= rules.length) return;
    const list = [...rules];
    [list[i], list[j]] = [list[j], list[i]];
    save(list);
  };
  async function browse(i: number) {
    const dir = await pickFolder(rules[i]?.target || s?.downloadDir);
    if (dir) update(i, { target: dir });
  }

  return (
    <Section
      title={t('Rename & move rules')}
      description={t('When a download finishes, the first matching rule renames it or moves it to another folder. Rules are checked from top to bottom. Torrents are left alone so they can keep seeding.')}
      action={
        <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => save([...rules, { enabled: true, field: 'ext', pattern: '', action: 'move', target: '' }])}>
          {t('Add rule')}
        </Button>
      }
    >
      {rules.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          {t('No rules yet.')}
        </Typography>
      )}
      <Flex spacing={3}>
        {rules.map((r, i) => (
          <Box key={i} sx={(th) => ({ p: 3, borderRadius: '10px', border: `1px solid ${th.vars.palette.line.main}`, opacity: r.enabled ? 1 : 0.6 })}>
            <Flex direction="row" alignItems="center" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Switch size="small" checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Enabled') } }} />
              <Typography variant="body2" color="text.secondary">
                {t('When')}
              </Typography>
              <Select size="small" value={r.field} onChange={(e) => update(i, { field: e.target.value as FileRule['field'] })} sx={{ minWidth: 170 }}>
                <MenuItem value="ext">{t('the file type is')}</MenuItem>
                <MenuItem value="host">{t('the site is')}</MenuItem>
                <MenuItem value="name">{t('the name contains')}</MenuItem>
              </Select>
              <Box sx={{ flex: 1, minWidth: 160 }}>
                <TextSetting value={r.pattern} width="100%" mono placeholder={PLACEHOLDER[r.field]} ariaLabel={t('Pattern')} onCommit={(v) => update(i, { pattern: v })} />
              </Box>
              <Tooltip title={t('Move up')}>
                <span>
                  <IconButton size="small" aria-label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ChevronUp size={16} />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t('Move down')}>
                <span>
                  <IconButton size="small" aria-label={t('Move down')} disabled={i === rules.length - 1} onClick={() => move(i, 1)}>
                    <ChevronDown size={16} />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t('Remove')}>
                <IconButton size="small" color="error" aria-label={t('Remove')} onClick={() => save(rules.filter((_, j) => j !== i))}>
                  <Trash2 size={16} />
                </IconButton>
              </Tooltip>
            </Flex>
            <Flex direction="row" alignItems="center" spacing={2} useFlexGap sx={{ flexWrap: 'wrap', mt: 2, pl: 12 }}>
              <Select size="small" value={r.action} onChange={(e) => update(i, { action: e.target.value as FileRule['action'] })} sx={{ minWidth: 150 }}>
                <MenuItem value="move">{t('move it to')}</MenuItem>
                <MenuItem value="rename">{t('rename it to')}</MenuItem>
              </Select>
              <Box sx={{ flex: 1, minWidth: 200 }}>
                <TextSetting value={r.target} width="100%" mono={r.action === 'rename'} placeholder={r.action === 'rename' ? '{date} {name}' : t('Choose a folder')} ariaLabel={t('Target')} onCommit={(v) => update(i, { target: v })} />
              </Box>
              {r.action === 'move' && (
                <Tooltip title={t('Choose…')}>
                  <IconButton size="small" aria-label={t('Choose…')} onClick={() => browse(i)}>
                    <FolderOpen size={16} />
                  </IconButton>
                </Tooltip>
              )}
            </Flex>
          </Box>
        ))}
      </Flex>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 4, maxWidth: 640 }}>
        {t('In the name contains field, * stands for any text and ? for one character. In new names you can use {name}, {ext}, {date}, {host} and {category}; the extension is kept when {ext} is not used.')}
      </Typography>
    </Section>
  );
}
