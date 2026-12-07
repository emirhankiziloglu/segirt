// What the library offers on top of the list: a rule it learned from where the user moves files, and a
// cleanup of downloads that can go (installers of installed programs, extracted archives, big old files).
// Files only ever go to the Recycle Bin, after the user has seen and ticked them.
import { useMemo, useState } from 'react';
import { Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from '@mui/material';
import { Archive, AppWindow, Clock, FolderInput, HardDrive, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api } from '../../lib/api';
import { locale, t } from '../../lib/i18n';
import { bytes, count } from '../../lib/format';
import { openSettings, patchSettings, run, toast, useApp } from '../../lib/store';
import type { CleanupItem, FileRule, RuleHint } from '../../types';
import { shadow } from '../../theme';
import { Flex } from '../Flex';

function lastFolders(path: string, n = 2): string {
  return path.split(/[\\/]+/).filter(Boolean).slice(-n).join('\\');
}

/** One quiet card above the list; the library's own suggestions share this look. */
function HintCard({ icon: Icon, children, actions, onClose, closeLabel }: { icon: LucideIcon; children: React.ReactNode; actions: React.ReactNode; onClose: () => void; closeLabel: string }) {
  return (
    <Flex
      direction="row"
      alignItems="center"
      spacing={3}
      sx={(th) => ({
        px: 4,
        py: 3,
        borderRadius: '14px',
        bgcolor: th.vars.palette.background.paper,
        boxShadow: shadow.card,
        flexWrap: 'wrap',
        rowGap: 2,
        ...th.applyStyles('dark', { boxShadow: 'none', outline: `1px solid ${th.vars.palette.line.main}` })
      })}
    >
      <Box sx={(th) => ({ display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: '10px', flexShrink: 0, color: th.vars.palette.brand.main, bgcolor: th.vars.palette.background.muted })}>
        <Icon size={18} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 220 }}>{children}</Box>
      <Flex direction="row" alignItems="center" spacing={1}>
        {actions}
        <Tooltip title={closeLabel}>
          <IconButton size="small" aria-label={closeLabel} onClick={onClose}>
            <X size={16} />
          </IconButton>
        </Tooltip>
      </Flex>
    </Flex>
  );
}

/** "You keep moving these files to X — should Segirt put them there?" */
export function RuleHintCard({ hint, onDone }: { hint: RuleHint; onDone: () => void }) {
  const rules = useApp((s) => s.settings?.fileRules ?? []);
  const dismissed = useApp((s) => s.settings?.ruleHintsDismissed ?? []);
  const folder = lastFolders(hint.target);
  const what = hint.field === 'host' ? t('Files from {site}', { site: hint.pattern }) : t('.{ext} files', { ext: hint.pattern });

  const accept = async () => {
    const rule: FileRule = { enabled: true, field: hint.field, pattern: hint.pattern, action: 'move', target: hint.target };
    await run(() => patchSettings({ fileRules: [...rules, rule] }));
    toast('success', t('Rule added. New {what} go to {folder}.', { what: what.toLocaleLowerCase(), folder }));
    onDone();
  };
  const decline = async () => {
    await run(() => patchSettings({ ruleHintsDismissed: [...dismissed, hint.key] }));
    onDone();
  };

  return (
    <HintCard
      icon={FolderInput}
      onClose={decline}
      closeLabel={t('No, leave them')}
      actions={
        <>
          <Button size="small" onClick={() => openSettings('rules')} sx={{ color: 'text.secondary' }}>
            {t('Rules')}
          </Button>
          <Button size="small" variant="contained" onClick={accept}>
            {t('Yes, put them there')}
          </Button>
        </>
      }
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {t('You moved {count} of these to {folder}.', { count: hint.count, folder })}
      </Typography>
      <Typography variant="body2" color="text.secondary" title={hint.target}>
        {t('{what} could go straight there when they finish downloading.', { what })}
      </Typography>
    </HintCard>
  );
}

const REASONS: { key: CleanupItem['reason']; title: string; icon: LucideIcon }[] = [
  { key: 'installed', title: 'Installers of programs you have installed', icon: AppWindow },
  { key: 'extracted', title: 'Archives you already extracted', icon: Archive },
  { key: 'old', title: 'Big files older than three months', icon: Clock }
];

function reasonDetail(c: CleanupItem): string {
  if (c.reason === 'installed') return t('Installed: {name}', { name: c.detail });
  if (c.reason === 'extracted') return t('Extracted to {folder}', { folder: lastFolders(c.detail, 1) });
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date(c.at));
}

/** Summary card ("3.4 GB can go") and the review dialog that sends the ticked files to the Recycle Bin. */
export function CleanupCard({ items, onTrashed, onClose }: { items: CleanupItem[]; onTrashed: (ids: string[]) => void; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const total = items.reduce((s, c) => s + c.size, 0);
  const groups = useMemo(() => REASONS.map((r) => ({ ...r, items: items.filter((c) => c.reason === r.key) })).filter((g) => g.items.length), [items]);
  const pickedSize = items.filter((c) => picked.has(c.id)).reduce((s, c) => s + c.size, 0);

  const review = () => {
    // Old big files may be kept on purpose: they are listed but not ticked.
    setPicked(new Set(items.filter((c) => c.reason !== 'old').map((c) => c.id)));
    setOpen(true);
  };
  const toggle = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const trash = async () => {
    const ids = [...picked];
    setBusy(true);
    const n = await run(() => api.libraryTrash(ids));
    setBusy(false);
    if (n === undefined) return;
    setOpen(false);
    toast('success', t('{count} files went to the Recycle Bin. You can restore them from there.', { count: n }));
    onTrashed(ids);
  };

  const summary = groups.map((g) => `${count(g.items.length)} ${t(g.key === 'installed' ? 'installers' : g.key === 'extracted' ? 'extracted archives' : 'old big files')}`).join(' · ');

  return (
    <>
      <HintCard
        icon={HardDrive}
        onClose={onClose}
        closeLabel={t('Not now')}
        actions={
          <Button size="small" variant="outlined" onClick={review}>
            {t('Review')}
          </Button>
        }
      >
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {t('{size} of downloads can probably go', { size: bytes(total) })}
        </Typography>
        <Typography variant="body2" color="text.secondary" noWrap title={summary}>
          {summary}
        </Typography>
      </HintCard>

      <Dialog open={open} onClose={() => !busy && setOpen(false)} maxWidth="sm" fullWidth aria-labelledby="cleanup-title" scroll="paper">
        <DialogTitle id="cleanup-title">{t('Free up space')}</DialogTitle>
        <DialogContent dividers sx={{ px: 0, py: 0 }}>
          {groups.map((g) => {
            const ids = g.items.map((c) => c.id);
            const all = ids.every((id) => picked.has(id));
            const some = ids.some((id) => picked.has(id));
            return (
              <Box key={g.key} component="section" aria-label={t(g.title)}>
                <Flex direction="row" alignItems="center" spacing={1} sx={(th) => ({ px: 4, py: 1.5, bgcolor: th.vars.palette.background.muted })}>
                  <Checkbox size="small" checked={all} indeterminate={some && !all} onChange={(e) => toggle(ids, e.target.checked)} slotProps={{ input: { 'aria-label': t(g.title) } }} />
                  <g.icon size={16} />
                  <Typography variant="body2" sx={{ fontWeight: 600, flex: 1 }}>
                    {t(g.title)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" className="tabular-nums">
                    {bytes(g.items.reduce((s, c) => s + c.size, 0))}
                  </Typography>
                </Flex>
                {g.items.map((c) => (
                  <Flex key={c.id} component="label" direction="row" alignItems="center" spacing={1} sx={(th) => ({ px: 4, py: 1, cursor: 'pointer', '&:hover': { bgcolor: th.vars.palette.background.muted } })}>
                    <Checkbox size="small" checked={picked.has(c.id)} onChange={(e) => toggle([c.id], e.target.checked)} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" noWrap title={c.path} sx={{ fontWeight: 500 }}>
                        {c.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap component="div">
                        {reasonDetail(c)} · {lastFolders(c.path.replace(/[\\/][^\\/]*$/, ''))}
                      </Typography>
                    </Box>
                    <Typography variant="body2" color="text.secondary" className="tabular-nums" sx={{ flexShrink: 0 }}>
                      {bytes(c.size)}
                    </Typography>
                  </Flex>
                ))}
              </Box>
            );
          })}
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'space-between', px: 4 }}>
          <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 260 }}>
            {t('Ticked files go to the Recycle Bin, so you can still restore them.')}
          </Typography>
          <Flex direction="row" spacing={1}>
            <Button onClick={() => setOpen(false)} disabled={busy}>
              {t('Cancel')}
            </Button>
            <Button variant="contained" onClick={trash} disabled={busy || picked.size === 0}>
              {t('Move to the Recycle Bin ({size})', { size: bytes(pickedSize) })}
            </Button>
          </Flex>
        </DialogActions>
      </Dialog>
    </>
  );
}
