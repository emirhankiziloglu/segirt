// Owner: settings-files agent. Sections: files (folders, categories).
import { Button, IconButton, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { FolderOpen } from 'lucide-react';
import { t } from '../../lib/i18n';
import { CATEGORIES } from '../../lib/model';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { Row, Section, TextSetting, Toggle, pickFolder, useSettings } from './kit';

export function FilesSettings() {
  const s = useSettings();
  if (!s) return null;
  async function pick(current: string, apply: (dir: string) => void) {
    const picked = await pickFolder(current);
    if (picked) apply(picked);
  }
  const setFolder = (key: string, value: string) => patchSettings({ categoryFolders: { ...s.categoryFolders, [key]: value.trim() } });
  const setExts = (key: string, value: string) => {
    const list = value
      .split(/[\s,;]+/)
      .map((x) => x.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean);
    const next = { ...(s.categoryExtensions ?? {}) };
    if (list.length) next[key] = list;
    else delete next[key];
    patchSettings({ categoryExtensions: next });
  };
  return (
    <>
      <Section title={t('Download folder')}>
        <Row label={t('Main folder')} help={t('Category folders are created inside it.')}>
          <Flex direction="row" spacing={2}>
            <TextSetting value={s.downloadDir} onCommit={(v) => patchSettings({ downloadDir: v })} width={300} />
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => pick(s.downloadDir, (d) => patchSettings({ downloadDir: d }))}>
              {t('Choose…')}
            </Button>
          </Flex>
        </Row>
        <Toggle k="organizeByCategory" label={t('Sort downloads into category folders')} help={t('Turn off to save everything in the main folder.')} />
        <Row label={t('Same file name')} help={t('Segirt never overwrites a file. A new download gets a free name such as “report (1).pdf”.')} />
      </Section>
      <Section title={t('Categories')} description={t('Leave a folder empty to use the default under the main folder. Extensions replace the default list of that category; empty keeps the default.')}>
        <Table size="small" sx={{ tableLayout: 'fixed' }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 150 }}>{t('Category')}</TableCell>
              <TableCell>{t('Folder')}</TableCell>
              <TableCell>{t('Extensions')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {CATEGORIES.map((c) => (
              <TableRow key={c.key}>
                <TableCell>
                  <Flex direction="row" spacing={2} alignItems="center">
                    <c.icon size={16} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {t(c.label)}
                    </Typography>
                  </Flex>
                </TableCell>
                <TableCell>
                  <Flex direction="row" spacing={1} alignItems="center">
                    <TextSetting value={s.categoryFolders?.[c.key] ?? ''} placeholder={t('Default')} width="100%" onCommit={(v) => setFolder(c.key, v)} />
                    <Tooltip title={t('Choose…')}>
                      <IconButton size="small" aria-label={t('Choose a folder for {c}', { c: t(c.label) })} onClick={() => pick(s.categoryFolders?.[c.key] ?? s.downloadDir, (d) => setFolder(c.key, d))}>
                        <FolderOpen size={16} />
                      </IconButton>
                    </Tooltip>
                  </Flex>
                </TableCell>
                <TableCell>
                  {c.key === 'other' ? (
                    <Typography variant="body2" color="text.secondary">
                      {t('Everything else')}
                    </Typography>
                  ) : (
                    <TextSetting value={(s.categoryExtensions?.[c.key] ?? []).join(' ')} placeholder={c.defaults.join(' ')} width="100%" mono onCommit={(v) => setExts(c.key, v)} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </>
  );
}
