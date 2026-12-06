// Owner: settings-files agent. Add / edit / delete one custom category (Settings.customCategories[index]).
// Data shape: { name, extensions: string[] (lowercase, no dot), folder: '' = sub-folder of the download folder, icon?: key of CATEGORY_ICONS }.
// A custom category is identified in filters as `custom:${name}`.
import { useEffect, useMemo, useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, Radio, RadioGroup, TextField, Tooltip, Typography } from '@mui/material';
import { ask } from '@tauri-apps/plugin-dialog';
import type { LucideIcon } from 'lucide-react';
import { AppWindow, Archive, Box as CubeIcon, BookOpen, Briefcase, Camera, Captions, Code, Disc, File, FileText, Film, Folder, FolderOpen, Gamepad2, Globe, Heart, Image, Magnet, Music, Palette, Puzzle, Shield, Star, Type } from 'lucide-react';
import type { CustomCategory } from '../types';
import { t } from '../lib/i18n';
import { saveSettings, useApp } from '../lib/store';
import { Flex } from './Flex';
import { IconBox } from './common';
import { pickFolder } from './settings/kit';

/** Icon keys a custom category can use (same keys as upstream, rendered with lucide). */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  folder: Folder,
  film: Film,
  music: Music,
  image: Image,
  doc: FileText,
  book: BookOpen,
  archive: Archive,
  app: AppWindow,
  code: Code,
  game: Gamepad2,
  cube: CubeIcon,
  font: Type,
  subtitle: Captions,
  disc: Disc,
  camera: Camera,
  palette: Palette,
  briefcase: Briefcase,
  star: Star,
  heart: Heart,
  globe: Globe,
  magnet: Magnet,
  shield: Shield,
  puzzle: Puzzle,
  file: File
};

export function categoryIcon(key?: string): LucideIcon {
  return CATEGORY_ICONS[key || 'folder'] ?? Folder;
}

const PRESETS: { name: string; icon: string; exts: string[] }[] = [
  { name: 'E-books', icon: 'book', exts: ['epub', 'mobi', 'azw3', 'fb2', 'djvu', 'cbz', 'cbr'] },
  { name: 'Subtitles', icon: 'subtitle', exts: ['srt', 'ass', 'ssa', 'vtt', 'sub', 'idx'] },
  { name: 'Fonts', icon: 'font', exts: ['ttf', 'otf', 'woff', 'woff2'] },
  { name: '3D models', icon: 'cube', exts: ['stl', 'obj', 'fbx', 'blend', 'gltf', 'glb', '3mf'] },
  { name: 'Design files', icon: 'palette', exts: ['psd', 'ai', 'sketch', 'fig', 'xd', 'afdesign'] },
  { name: 'Disk images', icon: 'disc', exts: ['iso', 'img', 'vhd', 'vhdx', 'vmdk'] },
  { name: 'Source code', icon: 'code', exts: ['py', 'js', 'ts', 'rs', 'go', 'java', 'c', 'cpp', 'cs'] },
  { name: 'Games', icon: 'game', exts: ['nsp', 'xci', 'cia', 'pkg', 'wbfs', 'rom'] }
];

function parseExts(text: string, into: string[]): string[] {
  const next = [...into];
  for (const raw of text.split(/[\s,;]+/)) {
    const e = raw.trim().replace(/^\*?\./, '').toLowerCase();
    if (e && /^[a-z0-9_-]{1,12}$/.test(e) && !next.includes(e)) next.push(e);
  }
  return next;
}

/** `index === null` adds a new category; a number edits settings.customCategories[index]. */
export function CategoryDialog({ open, index, onClose }: { open: boolean; index: number | null; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const editing = index !== null;
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('folder');
  const [exts, setExts] = useState<string[]>([]);
  const [extInput, setExtInput] = useState('');
  const [folder, setFolder] = useState('');
  const [ownFolder, setOwnFolder] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const c = index !== null ? settings?.customCategories[index] : undefined;
    setName(c?.name ?? '');
    setIcon(c?.icon || 'folder');
    setExts([...(c?.extensions ?? [])]);
    setFolder(c?.folder ?? '');
    setOwnFolder(!!c?.folder);
    setExtInput('');
    setBusy(false);
  }, [open, index]); // eslint-disable-line react-hooks/exhaustive-deps

  const others = useMemo(() => (settings?.customCategories ?? []).filter((_, i) => i !== index), [settings, index]);
  const taken = exts.filter((e) => others.some((o) => o.extensions.includes(e)));
  const nameTaken = others.some((o) => o.name.toLowerCase() === name.trim().toLowerCase());
  const canSave = !!name.trim() && (exts.length > 0 || !!extInput.trim()) && !nameTaken && (!ownFolder || !!folder.trim()) && !busy;
  const sep = navigator.userAgent.includes('Windows') ? '\\' : '/';
  const target = ownFolder ? folder || '…' : `${(settings?.downloadDir ?? '').replace(/[\\/]+$/, '')}${sep}${name.trim() || t('Name')}`;
  const Icon = categoryIcon(icon);

  function onExtKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === ',') {
      e.preventDefault();
      setExts(parseExts(extInput, exts));
      setExtInput('');
    } else if (e.key === 'Backspace' && !extInput && exts.length) {
      setExts(exts.slice(0, -1));
    }
  }

  function usePreset(p: (typeof PRESETS)[number]) {
    if (!name.trim()) setName(t(p.name));
    setIcon(p.icon);
    setExts(parseExts(p.exts.join(' '), exts));
  }

  async function browse() {
    const picked = await pickFolder(folder || settings?.downloadDir);
    if (picked) setFolder(picked);
  }

  async function save() {
    if (!settings || !canSave) return;
    const finalExts = extInput.trim() ? parseExts(extInput, exts) : exts;
    if (!finalExts.length) return;
    setBusy(true);
    const entry: CustomCategory = { name: name.trim(), extensions: finalExts, folder: ownFolder ? folder.trim() : '', icon };
    const list = [...settings.customCategories];
    if (index !== null) list[index] = entry;
    else list.push(entry);
    const ok = await saveSettings({ ...settings, customCategories: list });
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    if (!settings || index === null) return;
    const c = settings.customCategories[index];
    const yes = await ask(t('Remove the category {name}? Downloaded files are not touched.', { name: c.name }), { title: t('Remove category'), kind: 'warning', okLabel: t('Remove'), cancelLabel: t('Cancel') }).catch(() => false);
    if (!yes) return;
    if (await saveSettings({ ...settings, customCategories: settings.customCategories.filter((_, i) => i !== index) })) onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle component="div">
        <Flex direction="row" alignItems="center" spacing={3}>
          <IconBox icon={Icon} size={38} active />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              {editing ? t('Edit category') : t('New category')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('Downloads with these file types are listed under this category and saved in its folder.')}
            </Typography>
          </Box>
        </Flex>
      </DialogTitle>
      <DialogContent>
        <Flex spacing={5} sx={{ pt: 1 }}>
          {!editing && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
                {t('Start from a template')}
              </Typography>
              <Flex direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                {PRESETS.map((p) => {
                  const PIcon = categoryIcon(p.icon);
                  return <Chip key={p.name} size="small" variant="outlined" icon={<PIcon size={13} />} label={t(p.name)} onClick={() => usePreset(p)} />;
                })}
              </Flex>
            </Box>
          )}
          <Box>
            <Typography variant="subtitle2" component="label" htmlFor="cat-name" sx={{ display: 'block', mb: 1.5 }}>
              {t('Name')}
            </Typography>
            <TextField id="cat-name" fullWidth autoFocus value={name} error={nameTaken} placeholder={t('Name, for example E-books')} onChange={(e) => setName(e.target.value)} helperText={nameTaken ? t('A category with this name already exists.') : undefined} />
          </Box>
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
              {t('Icon')}
            </Typography>
            <Flex direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }} role="radiogroup" aria-label={t('Icon')}>
              {Object.entries(CATEGORY_ICONS).map(([key, I]) => (
                <Tooltip key={key} title={key}>
                  <IconButton
                    role="radio"
                    aria-checked={icon === key}
                    aria-label={key}
                    onClick={() => setIcon(key)}
                    sx={(th) => ({
                      width: 36,
                      height: 36,
                      borderRadius: '10px',
                      border: `1px solid ${icon === key ? th.vars.palette.primary.main : th.vars.palette.line.main}`,
                      color: icon === key ? th.vars.palette.primary.main : th.vars.palette.text.secondary,
                      bgcolor: icon === key ? th.vars.palette.background.muted : 'transparent'
                    })}
                  >
                    <I size={16} />
                  </IconButton>
                </Tooltip>
              ))}
            </Flex>
          </Box>
          <Box>
            <Typography variant="subtitle2" component="label" htmlFor="cat-exts" sx={{ display: 'block', mb: 1.5 }}>
              {t('File types')}
            </Typography>
            <Flex direction="row" spacing={1} useFlexGap alignItems="center" sx={(th) => ({ flexWrap: 'wrap', minHeight: 40, px: 2, py: 1, border: `1px solid ${th.vars.palette.line.strong}`, borderRadius: '10px' })}>
              {exts.map((e) => (
                <Chip key={e} size="small" color={taken.includes(e) ? 'warning' : 'default'} label={`.${e}`} onDelete={() => setExts(exts.filter((x) => x !== e))} sx={{ fontFamily: 'ui-monospace, Consolas, monospace' }} />
              ))}
              <Box
                component="input"
                id="cat-exts"
                value={extInput}
                placeholder={exts.length ? '' : 'epub mobi azw3'}
                spellCheck={false}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setExtInput(e.target.value)}
                onKeyDown={onExtKey}
                onBlur={() => {
                  if (extInput.trim()) setExts(parseExts(extInput, exts));
                  setExtInput('');
                }}
                sx={(th) => ({ flex: 1, minWidth: 140, border: 0, outline: 0, bgcolor: 'transparent', color: th.vars.palette.text.primary, font: 'inherit', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 })}
              />
            </Flex>
            <Typography variant="caption" color={taken.length ? 'warning.main' : 'text.secondary'} sx={{ display: 'block', mt: 1 }}>
              {taken.length ? t('Already used by another category: {list}. The first category in the list wins.', { list: taken.map((x) => '.' + x).join(' ') }) : t('Type an extension and press Enter or Space. Several at once work too.')}
            </Typography>
          </Box>
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {t('Save to')}
            </Typography>
            <RadioGroup value={ownFolder ? 'own' : 'default'} onChange={(e) => setOwnFolder(e.target.value === 'own')}>
              <FormControlLabel value="default" control={<Radio />} label={t('A folder named after the category inside the download folder')} />
              <FormControlLabel value="own" control={<Radio />} label={t('A folder of my choice')} />
            </RadioGroup>
            {ownFolder && (
              <Flex direction="row" spacing={2} sx={{ pl: 8, mt: 1 }}>
                <TextField fullWidth value={folder} placeholder={t('Choose a folder')} onChange={(e) => setFolder(e.target.value)} slotProps={{ htmlInput: { 'aria-label': t('Choose a folder') } }} />
                <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={browse} sx={{ flexShrink: 0 }}>
                  {t('Browse')}
                </Button>
              </Flex>
            )}
            {!settings?.organizeByCategory && (
              <Typography variant="caption" color="warning.main" sx={{ display: 'block', mt: 1.5 }}>
                {t('Files are only sorted into folders while “Sort into category folders” is on in Settings → Files. The category is listed in the sidebar either way.')}
              </Typography>
            )}
          </Box>
          <Box sx={(th) => ({ p: 3, borderRadius: '10px', bgcolor: th.vars.palette.background.muted, border: `1px solid ${th.vars.palette.line.main}` })}>
            <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
              {t('Preview')}
            </Typography>
            <Flex direction="row" spacing={2} alignItems="center">
              <Icon size={16} />
              <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                {name.trim() || t('Name')}
              </Typography>
            </Flex>
            <Typography variant="caption" color="text.secondary" noWrap title={target} sx={{ display: 'block', mt: 1, fontFamily: 'ui-monospace, Consolas, monospace' }}>
              {target}
            </Typography>
          </Box>
        </Flex>
      </DialogContent>
      <DialogActions sx={{ px: 6, pb: 4 }}>
        {editing && (
          <Button color="error" variant="text" onClick={remove} sx={{ mr: 'auto' }}>
            {t('Remove')}
          </Button>
        )}
        <Button variant="text" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button variant="contained" disabled={!canSave} onClick={save}>
          {editing ? t('Save') : t('Add category')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
