import type { ReactNode } from 'react';
import { Box, Button, Checkbox, Chip, TextField, Typography } from '@mui/material';
import { AppWindow, Archive, Code, File, FileText, Film, Globe, Image, Music, type LucideIcon } from 'lucide-react';
import { t } from '../../../lib/i18n';
import { Flex } from '../../Flex';
import { DEFAULT_CHECK_TYPES, SPEED_DEFAULTS, setPrefs, type FileType, type GrabberPrefs } from './store';

export const TYPE_LABELS: Record<FileType, { label: string; icon: LucideIcon }> = {
  video: { label: 'Video', icon: Film },
  audio: { label: 'Music', icon: Music },
  archive: { label: 'Archives', icon: Archive },
  document: { label: 'Documents', icon: FileText },
  image: { label: 'Images', icon: Image },
  program: { label: 'Programs', icon: AppWindow },
  page: { label: 'Web pages', icon: Globe },
  web: { label: 'Scripts & styles', icon: Code },
  other: { label: 'Other', icon: File }
};

function FilterChip({ on, label, count, icon: Icon, onToggle }: { on: boolean; label: string; count: number; icon?: LucideIcon; onToggle: () => void }) {
  return (
    <Chip
      size="small"
      clickable
      onClick={onToggle}
      variant={on ? 'filled' : 'outlined'}
      icon={Icon ? <Icon size={13} /> : undefined}
      label={
        <Box component="span" sx={{ display: 'inline-flex', gap: 1.5, alignItems: 'baseline', maxWidth: 200 }}>
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {label}
          </Box>
          <Box component="span" sx={{ fontSize: 11, opacity: 0.65 }}>
            {count}
          </Box>
        </Box>
      }
      sx={(th) => ({
        color: on ? th.vars.palette.text.primary : th.vars.palette.text.secondary,
        textDecoration: on ? 'none' : 'line-through',
        bgcolor: on ? th.vars.palette.background.muted : 'transparent'
      })}
    />
  );
}

function Label({ children }: { children: ReactNode }) {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', pb: 1.5, fontWeight: 600 }}>
      {children}
    </Typography>
  );
}

function SwitchRow({ on, label, hint, onToggle }: { on: boolean; label: string; hint?: string; onToggle: () => void }) {
  return (
    <Box component="label" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 1, cursor: 'pointer' }}>
      <Checkbox size="small" checked={on} onChange={onToggle} sx={{ p: 0.5 }} />
      <Box sx={{ pt: 0.5 }}>
        <Typography variant="body2">{label}</Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {hint}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function NumberField({ label, value, lo, hi, onCommit }: { label: string; value: number; lo: number; hi: number; onCommit: (v: number) => void }) {
  return (
    <Flex spacing={1}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <TextField
        key={value}
        type="number"
        defaultValue={value}
        slotProps={{ htmlInput: { min: lo, max: hi } }}
        sx={{ width: 110 }}
        onBlur={(e) => {
          const n = (e.target as HTMLInputElement).valueAsNumber;
          if (Number.isFinite(n)) onCommit(Math.min(hi, Math.max(lo, Math.round(n))));
          else e.target.value = String(value);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </Flex>
  );
}

interface Props {
  prefs: GrabberPrefs;
  typeCounts: Map<FileType, number>;
  extCounts: [string, number][];
  hostCounts: [string, number][];
  hiddenTypes: Set<FileType>;
  hiddenExts: Set<string>;
  hiddenHosts: Set<string>;
  activeFilters: number;
  onToggleType: (t: FileType) => void;
  onToggleExt: (e: string) => void;
  onToggleHost: (h: string) => void;
  onResetFilters: () => void;
}

export function FiltersPanel(p: Props) {
  const { prefs } = p;
  const speedChanged =
    prefs.parallel !== SPEED_DEFAULTS.parallel ||
    prefs.pageTimeout !== SPEED_DEFAULTS.pageTimeout ||
    prefs.subpageLimit !== SPEED_DEFAULTS.subpageLimit ||
    prefs.checkTypes.length !== DEFAULT_CHECK_TYPES.length ||
    DEFAULT_CHECK_TYPES.some((x) => !prefs.checkTypes.includes(x));

  function toggleCheckType(type: FileType) {
    setPrefs({ checkTypes: prefs.checkTypes.includes(type) ? prefs.checkTypes.filter((x) => x !== type) : [...prefs.checkTypes, type] });
  }

  return (
    <Box
      sx={(th) => ({
        maxHeight: '36vh',
        overflowY: 'auto',
        px: 6,
        pb: 4,
        pt: 3,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) 280px',
        gap: 6,
        borderTop: `1px solid ${th.vars.palette.line.main}`
      })}
    >
      <Flex spacing={4} sx={{ minWidth: 0 }}>
        <Box>
          <Flex direction="row" alignItems="center" justifyContent="space-between">
            <Label>{t('Show these file types')}</Label>
            {p.activeFilters > 0 && (
              <Button size="small" onClick={p.onResetFilters} sx={{ mb: 1 }}>
                {t('Show everything')}
              </Button>
            )}
          </Flex>
          <Flex direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
            {(Object.entries(TYPE_LABELS) as [FileType, (typeof TYPE_LABELS)[FileType]][]).map(([id, meta]) =>
              p.typeCounts.get(id) ? (
                <FilterChip key={id} on={!p.hiddenTypes.has(id)} label={t(meta.label)} count={p.typeCounts.get(id) ?? 0} icon={meta.icon} onToggle={() => p.onToggleType(id)} />
              ) : null
            )}
            {!p.typeCounts.size && (
              <Typography variant="body2" color="text.secondary">
                {t('Nothing collected yet.')}
              </Typography>
            )}
          </Flex>
        </Box>
        {p.extCounts.length > 0 && (
          <Box>
            <Label>{t('Extensions')}</Label>
            <Flex direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
              {p.extCounts.slice(0, 60).map(([e, n]) => (
                <FilterChip key={e} on={!p.hiddenExts.has(e)} label={'.' + e} count={n} onToggle={() => p.onToggleExt(e)} />
              ))}
            </Flex>
          </Box>
        )}
        {p.hostCounts.length > 0 && (
          <Box>
            <Label>{t('Hosters')}</Label>
            <Flex direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
              {p.hostCounts.slice(0, 60).map(([h, n]) => (
                <FilterChip key={h} on={!p.hiddenHosts.has(h)} label={h || '—'} count={n} icon={Globe} onToggle={() => p.onToggleHost(h)} />
              ))}
            </Flex>
          </Box>
        )}
      </Flex>

      <Box sx={(th) => ({ borderLeft: `1px solid ${th.vars.palette.line.main}`, pl: 5 })}>
        <Label>{t('Options')}</Label>
        <SwitchRow on={prefs.showOffline} label={t('Show offline links')} onToggle={() => setPrefs({ showOffline: !prefs.showOffline })} />
        <SwitchRow on={prefs.sameSite} label={t('Only files from the same site')} hint={t('Hide links that point to other websites.')} onToggle={() => setPrefs({ sameSite: !prefs.sameSite })} />
        <SwitchRow on={prefs.scanPages} label={t('Scan web pages for links')} hint={t('A page address lists every file on that page.')} onToggle={() => setPrefs({ scanPages: !prefs.scanPages })} />
        <SwitchRow
          on={prefs.scanSubpages}
          label={t('Also scan linked pages on the same site')}
          hint={t('One level deep, up to the limit below.')}
          onToggle={() => setPrefs({ scanSubpages: !prefs.scanSubpages })}
        />
        <SwitchRow on={prefs.autoCheck} label={t('Check links automatically')} hint={t('Finds the size and whether each file is online.')} onToggle={() => setPrefs({ autoCheck: !prefs.autoCheck })} />
      </Box>

      <Box sx={(th) => ({ gridColumn: '1 / -1', borderTop: `1px solid ${th.vars.palette.line.main}`, pt: 3 })}>
        <Flex direction="row" alignItems="center" justifyContent="space-between">
          <Label>{t('Speed')}</Label>
          {speedChanged && (
            <Button size="small" sx={{ mb: 1 }} onClick={() => setPrefs({ checkTypes: [...DEFAULT_CHECK_TYPES], ...SPEED_DEFAULTS })}>
              {t('Back to the defaults')}
            </Button>
          )}
        </Flex>
        <Typography variant="body2" color="text.secondary" sx={{ pb: 2 }}>
          {t('Check these file types automatically. The others are listed without checking, which is much faster on big pages; Check again checks them on demand.')}
        </Typography>
        <Flex direction="row" sx={{ flexWrap: 'wrap', gap: 1.5, pb: 4, opacity: prefs.autoCheck ? 1 : 0.45, pointerEvents: prefs.autoCheck ? 'auto' : 'none' }}>
          {(Object.entries(TYPE_LABELS) as [FileType, (typeof TYPE_LABELS)[FileType]][]).map(([id, meta]) => (
            <FilterChip key={id} on={prefs.checkTypes.includes(id)} label={t(meta.label)} count={p.typeCounts.get(id) ?? 0} icon={meta.icon} onToggle={() => toggleCheckType(id)} />
          ))}
        </Flex>
        <Flex direction="row" spacing={5} sx={{ flexWrap: 'wrap', rowGap: 3 }}>
          <NumberField label={t('Links checked at the same time')} value={prefs.parallel} lo={1} hi={32} onCommit={(v) => setPrefs({ parallel: v })} />
          <NumberField label={t('Wait for a page (seconds)')} value={prefs.pageTimeout} lo={3} hi={300} onCommit={(v) => setPrefs({ pageTimeout: v })} />
          <NumberField label={t('Linked pages to scan at most')} value={prefs.subpageLimit} lo={1} hi={200} onCommit={(v) => setPrefs({ subpageLimit: v })} />
        </Flex>
      </Box>
    </Box>
  );
}
