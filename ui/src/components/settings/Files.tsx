// Owner: settings-files agent. Sections: files (folders, categories, disk space, deleting and shredding).
import { useEffect, useState } from 'react';
import { Button, IconButton, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { ask } from '@tauri-apps/plugin-dialog';
import { FolderOpen, Pencil, Plus, RotateCcw } from 'lucide-react';
import { api } from '../../lib/api';
import { bytes } from '../../lib/format';
import { t } from '../../lib/i18n';
import { CATEGORIES } from '../../lib/model';
import { patchSettings, saveSettings, toast } from '../../lib/store';
import { CategoryDialog, categoryIcon } from '../CategoryDialog';
import { Flex } from '../Flex';
import { ChoiceGrid } from './ChoiceGrid';
import { MoreOptions, NumberField, Row, Section, TextSetting, Toggle, pickFolder, useSettings } from './kit';

const SHRED_PASSES = [
  { value: 0, title: 'Automatic (recommended)', desc: '1 pass on SSDs, 3 passes on hard disks' },
  { value: 1, title: '1 pass', desc: 'Random data. Fast, enough for SSDs and modern disks' },
  { value: 3, title: '3 passes', desc: 'Random, random, zeros (DoD 5220.22-M style)' },
  { value: 7, title: '7 passes', desc: 'Thorough and slow, for hard disks' }
];

export function FilesSettings() {
  const s = useSettings();
  const [ssd, setSsd] = useState<boolean | null | undefined>(undefined);
  const [space, setSpace] = useState<{ free: number; total: number } | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; index: number | null }>({ open: false, index: null });
  const dir = s?.downloadDir ?? '';
  useEffect(() => {
    if (!dir) return;
    api.shredDrive(dir).then(setSsd).catch(() => setSsd(null));
    api.diskSpace(dir).then(setSpace).catch(() => setSpace(null));
  }, [dir]);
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
  async function resetCategories() {
    if (!s) return;
    const yes = await ask(t('Reset all categories? Your own categories are removed and the folders and order go back to the defaults. Downloaded files are not moved or deleted.'), { title: t('Reset categories'), kind: 'warning', okLabel: t('Reset'), cancelLabel: t('Cancel') }).catch(() => false);
    if (!yes) return;
    const saved = await saveSettings({
      ...s,
      customCategories: [],
      categoryFolders: {},
      categoryOrder: [],
      sidebarLayout: (s.sidebarLayout ?? []).map((g) => ({ ...g, items: g.items.filter((i) => !i.startsWith('cat:')) }))
    });
    if (saved) toast('success', t('Categories were reset'));
  }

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
        <MoreOptions inside>
        <Toggle k="clipboardMonitor" label={t('Link grabber: watch the clipboard for links')} help={t('Off by default. Links you copy (http, https and magnet, also several at once) are collected, and a card offers to add them, like JDownloader’s link grabber. Links already in the list are skipped.')} />
        </MoreOptions>
      </Section>

      <MoreOptions>
      <Section title={t('Disk space')}>
        <Row
          label={t('Pause downloads when free space drops below (GB)')}
          htmlFor="set-minFreeGb"
          help={
            <>
              {t('Default 1 GB. Running downloads are paused before the drive fills up, and you get a warning. 0 = off.')}
              {space && (
                <Typography variant="body2" component="span" sx={{ display: 'block', mt: 0.5, fontWeight: 600 }}>
                  {t('{free} free of {total}', { free: bytes(space.free), total: bytes(space.total) })}
                </Typography>
              )}
            </>
          }
        >
          <NumberField k="minFreeGb" min={0} max={10000} width={110} suffix="GB" />
        </Row>
      </Section>

      <Section title={t('Deleting files')}>
        <Toggle k="deleteFilesByDefault" label={t('Delete downloaded files when removing a download')} help={t('Ticks “Also delete the downloaded files” in the remove dialog by default, so removing a download also deletes its files from the disk. You can still untick it each time.')} />
        <Toggle k="shredDownloads" label={t('Always shred downloaded files when deleting them')} help={t('Off by default. Files deleted from Segirt are overwritten before they are deleted, so programs like Recuva or Disk Drill cannot bring them back. Unfinished parts are shredded too. The remove dialog lets you choose each time.')} />
        <Row label={t('Shredding')} help={t('How shredded files are overwritten. Used when you shred in the remove dialog, with the setting above, and for archives set to “Shred it”.')} />
        <ChoiceGrid label={t('Shredding')} value={s.shredPasses ?? 0} options={SHRED_PASSES.map((o) => ({ value: o.value, title: t(o.title), desc: t(o.desc) }))} onChange={(n) => patchSettings({ shredPasses: n })} />
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2, maxWidth: 620 }}>
          {ssd === true && t('The download folder is on an SSD: {count} pass(es). On SSDs one pass is enough; the drive also wipes the freed space by itself (TRIM).', { count: s.shredPasses || 1 })}
          {ssd === false && t('The download folder is on a hard disk: {count} pass(es).', { count: s.shredPasses || 3 })}
          {ssd === null && t('The drive type of the download folder is unknown, so Automatic uses 3 passes.')} {t('Alternate data streams and the file name are wiped too.')}
        </Typography>
      </Section>
      </MoreOptions>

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

      <Section
        title={t('Custom categories')}
        description={t('Files with these extensions go to their own folder, before the categories above.')}
        action={
          <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => setDialog({ open: true, index: null })}>
            {t('Add category')}
          </Button>
        }
      >
        {s.customCategories.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('No custom categories yet.')}
          </Typography>
        ) : (
          s.customCategories.map((c, i) => {
            const I = categoryIcon(c.icon);
            return (
              <Row
                key={`${c.name}-${i}`}
                label={
                  <Flex direction="row" spacing={2} alignItems="center" component="span">
                    <I size={16} />
                    <span>{c.name}</span>
                  </Flex>
                }
                help={
                  <>
                    <span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{c.extensions.map((e) => `.${e}`).join(' ')}</span>
                    <br />
                    {c.folder || t('A folder named after the category inside the download folder')}
                  </>
                }
              >
                <Button variant="text" startIcon={<Pencil size={14} />} onClick={() => setDialog({ open: true, index: i })}>
                  {t('Edit category')}
                </Button>
              </Row>
            );
          })
        )}
        <Flex direction="row" alignItems="center" spacing={3} sx={{ mt: 4 }}>
          <Button variant="outlined" startIcon={<RotateCcw size={16} />} onClick={resetCategories} sx={{ flexShrink: 0 }}>
            {t('Reset categories')}
          </Button>
          <Typography variant="caption" color="text.secondary">
            {t('Removes your own categories and their icons, empties the category folders and puts the categories back in their original order and place in the sidebar.')}
          </Typography>
        </Flex>
      </Section>
      <CategoryDialog open={dialog.open} index={dialog.index} onClose={() => setDialog({ open: false, index: null })} />
    </>
  );
}
