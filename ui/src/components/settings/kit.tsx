// Shared building blocks for every settings section. Each section file under
// components/settings/ composes these; none of them styles its own rows.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Box, Button, Card, MenuItem, Select, Switch, TextField, Typography } from '@mui/material';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { t } from '../../lib/i18n';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { Settings } from '../../types';
import { patchSettings, useApp } from '../../lib/store';
import { Flex } from '../Flex';

export function Section({ title, description, children, action }: { title: string; description?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Card component="section" sx={{ p: 6, mb: 6 }}>
      <Flex direction="row" alignItems="flex-start" spacing={3}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h2">
            {title}
          </Typography>
          {description && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 640 }}>
              {description}
            </Typography>
          )}
        </Box>
        {action}
      </Flex>
      <Box sx={{ mt: 3 }}>{children}</Box>
    </Card>
  );
}

/** One setting per row: label and explanation on the left, control on the right. */
export function Row({ label, help, children, htmlFor, disabled }: { label: ReactNode; help?: ReactNode; children?: ReactNode; htmlFor?: string; disabled?: boolean }) {
  return (
    <Flex
      direction="row"
      alignItems="center"
      spacing={6}
      sx={(t) => ({ py: 3, opacity: disabled ? 0.55 : 1, '& + &': { borderTop: `1px solid ${t.vars.palette.line.main}` } })}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" component="label" htmlFor={htmlFor}>
          {label}
        </Typography>
        {help && (
          <Typography variant="body2" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {help}
          </Typography>
        )}
      </Box>
      {children !== undefined && <Box sx={{ flexShrink: 0, maxWidth: '55%' }}>{children}</Box>}
    </Flex>
  );
}

/** A boolean setting bound to one key. */
export function Toggle({ k, label, help, disabled, invert }: { k: keyof Settings; label: ReactNode; help?: ReactNode; disabled?: boolean; invert?: boolean }) {
  const raw = useApp((s) => !!s.settings?.[k]);
  const value = invert ? !raw : raw;
  const id = `set-${String(k)}`;
  return (
    <Row label={label} help={help} htmlFor={id} disabled={disabled}>
      <Switch id={id} checked={value} disabled={disabled} onChange={(e) => patchSettings({ [k]: invert ? !e.target.checked : e.target.checked } as Partial<Settings>)} />
    </Row>
  );
}

/** A whole-number setting bound to one key; commits on blur or Enter, clamped to [min, max]. */
export function NumberField({ k, min, max, width = 120, suffix, disabled, step }: { k: keyof Settings; min: number; max: number; width?: number; suffix?: string; disabled?: boolean; step?: 'int' | 'decimal' }) {
  const value = useApp((s) => Number(s.settings?.[k] ?? 0));
  return <NumberInput value={value} min={min} max={max} width={width} suffix={suffix} disabled={disabled} decimal={step === 'decimal'} id={`set-${String(k)}`} onCommit={(n) => patchSettings({ [k]: n } as Partial<Settings>)} />;
}

/** Unbound number input (for values inside lists or objects). */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  width = 120,
  suffix,
  disabled,
  decimal,
  id,
  placeholder,
  ariaLabel
}: {
  value: number;
  onCommit: (n: number) => void;
  min: number;
  max: number;
  width?: number | string;
  suffix?: string;
  disabled?: boolean;
  decimal?: boolean;
  id?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const raw = Number(draft.replace(',', '.')) || 0;
    const n = Math.min(max, Math.max(min, decimal ? Math.round(raw * 100) / 100 : Math.round(raw)));
    setDraft(String(n));
    if (n !== value) onCommit(n);
  };
  return (
    <TextField
      id={id}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      inputMode={decimal ? 'decimal' : 'numeric'}
      sx={{ width }}
      onChange={(e) => setDraft(e.target.value.replace(decimal ? /[^0-9.,]/g : /[^0-9]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      slotProps={{
        htmlInput: { 'aria-label': ariaLabel },
        input: { endAdornment: suffix ? <Typography variant="body2" color="text.secondary" sx={{ pl: 1, whiteSpace: 'nowrap' }}>{suffix}</Typography> : undefined }
      }}
    />
  );
}

/** Text input that commits on blur or Enter (never on every keystroke). */
export function TextSetting({
  value,
  onCommit,
  placeholder,
  width = 320,
  mono,
  password,
  multiline,
  rows,
  disabled,
  id,
  ariaLabel
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  width?: number | string;
  mono?: boolean;
  password?: boolean;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <TextField
      id={id}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      type={password ? 'password' : undefined}
      multiline={multiline}
      minRows={multiline ? rows ?? 3 : undefined}
      sx={{ width }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => !multiline && e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      slotProps={{ htmlInput: { spellCheck: false, 'aria-label': ariaLabel, style: mono ? { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } : undefined } }}
    />
  );
}

/** A text setting bound to one key. */
export function TextKey({ k, ...rest }: { k: keyof Settings } & Omit<Parameters<typeof TextSetting>[0], 'value' | 'onCommit'>) {
  const value = useApp((s) => String(s.settings?.[k] ?? ''));
  return <TextSetting id={`set-${String(k)}`} value={value} onCommit={(v) => patchSettings({ [k]: v } as Partial<Settings>)} {...rest} />;
}

/** A select bound to one key. Labels are already translated by the caller. */
export function SelectKey<V extends string | number>({ k, options, width = 240, disabled }: { k: keyof Settings; options: { value: V; label: string }[]; width?: number; disabled?: boolean }) {
  const value = useApp((s) => s.settings?.[k] as V | undefined);
  const known = options.some((o) => o.value === value);
  return (
    <Select
      id={`set-${String(k)}`}
      value={known ? value : options[0]?.value ?? ''}
      disabled={disabled}
      onChange={(e) => {
        const raw = e.target.value as V;
        const typed = typeof options[0]?.value === 'number' ? (Number(raw) as V) : raw;
        patchSettings({ [k]: typed } as Partial<Settings>);
      }}
      sx={{ width }}
    >
      {options.map((o) => (
        <MenuItem key={String(o.value)} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </Select>
  );
}

/** Opens the system folder picker; resolves to the chosen path or null. */
export async function pickFolder(current?: string): Promise<string | null> {
  const picked = await openDialog({ directory: true, defaultPath: current || undefined }).catch(() => null);
  return typeof picked === 'string' ? picked : null;
}

/** Opens the system file picker; resolves to the chosen path or null. */
export async function pickFile(filters?: { name: string; extensions: string[] }[], current?: string): Promise<string | null> {
  const picked = await openDialog({ directory: false, multiple: false, filters, defaultPath: current || undefined }).catch(() => null);
  return typeof picked === 'string' ? picked : null;
}

/** Shorthand used by every section: the current settings, or nothing while loading. */
export function useSettings(): Settings | null {
  return useApp((s) => s.settings);
}

/** True when every option should show: "Show advanced settings" is on, or the user is searching. */
export const AllOptionsContext = createContext(false);

/**
 * Options most people never change, folded under "More options". They show by themselves when
 * "Show advanced settings" is on, so nothing is hidden from those who want everything.
 */
export function MoreOptions({ children, inside = false }: { children: ReactNode; /** Inside a card, between rows. */ inside?: boolean }) {
  const all = useContext(AllOptionsContext);
  const [open, setOpen] = useState(false);
  if (all) return <>{children}</>;
  return (
    <>
      {open && children}
      <Box sx={inside ? { pt: 2 } : { mb: 6 }}>
        <Button
          size="small"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          endIcon={open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          sx={{ color: 'text.secondary' }}
        >
          {open ? t('Fewer options') : t('More options')}
        </Button>
      </Box>
    </>
  );
}
