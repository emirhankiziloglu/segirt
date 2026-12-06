// Owner: settings-app agent. Sections: appearance (language, theme, colours, effects, background, sidebar, transparency)
// and general (startup & shutdown). Appearance values are applied live by ui/src/appearance.ts via ThemeSync in main.tsx.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Button, Link, MenuItem, Select, Slider, Switch, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Check, Image as ImageIcon, List as ListIcon, LayoutGrid, Moon, Monitor, Sun, X } from 'lucide-react';
import type { Settings } from '../../types';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, run, useApp } from '../../lib/store';
import { ACCENTS, BUILTIN_BACKGROUNDS, HEX, MATERIALS, builtinBackground } from '../../appearance';
import { Flex as BaseFlex, type FlexProps } from '../Flex';
import { Row, Section, SelectKey, Toggle, pickFile, useSettings } from './kit';

/* ---------------------------------------------------------------- helpers */

/** Flex that also takes flexWrap (Stack lost its system props in MUI v9). */
function Flex({ flexWrap, sx, ...rest }: FlexProps & { flexWrap?: 'wrap' | 'nowrap' }) {
  return <BaseFlex sx={[{ flexWrap }, ...(Array.isArray(sx) ? sx : [sx])]} {...rest} />;
}

/** A small set of exclusive choices bound to one key. */
function Choice<V extends string>({ k, options, label }: { k: keyof Settings; options: { value: V; label: string; icon?: ReactNode }[]; label: string }) {
  const value = useApp((s) => s.settings?.[k] as V | undefined);
  return (
    <ToggleButtonGroup exclusive size="small" value={value ?? null} aria-label={label} onChange={(_, v) => v && patchSettings({ [k]: v } as Partial<Settings>)}>
      {options.map((o) => (
        <ToggleButton key={o.value} value={o.value} sx={{ gap: 1.5, px: 3 }}>
          {o.icon}
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** Slider that follows the drag locally and saves once, on release. */
function SliderInput({ value, min, max, onCommit, label, width = 220, disabled }: { value: number; min: number; max: number; onCommit: (n: number) => void; label: string; width?: number; disabled?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Slider
      size="small"
      value={v}
      min={min}
      max={max}
      step={1}
      disabled={disabled}
      aria-label={label}
      valueLabelDisplay="auto"
      onChange={(_, n) => setV(n as number)}
      onChangeCommitted={(_, n) => n !== value && onCommit(n as number)}
      sx={{ width, color: (t) => t.vars.palette.brand.main, mx: 1 }}
    />
  );
}

/** Colour input that saves a moment after the picker stops moving. */
function ColorInput({ value, onCommit, label }: { value: string; onCommit: (hex: string) => void; label: string }) {
  const [v, setV] = useState(value);
  const timer = useRef<number>(0);
  useEffect(() => setV(value), [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <Box
      component="input"
      type="color"
      value={HEX.test(v) ? v : '#000000'}
      aria-label={label}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
        const next = e.target.value;
        setV(next);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => onCommit(next), 250);
      }}
      sx={{ width: 28, height: 28, p: 0, border: 0, bgcolor: 'transparent', cursor: 'pointer', borderRadius: 1.5 }}
    />
  );
}

/** A round colour swatch used as a button. */
function Swatch({ color, selected, label, onClick, size = 28 }: { color: string; selected: boolean; label: string; onClick: () => void; size?: number }) {
  return (
    <Box
      component="button"
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      onClick={onClick}
      sx={(th) => ({
        width: size,
        height: size,
        borderRadius: '50%',
        border: 0,
        p: 0,
        cursor: 'pointer',
        bgcolor: color,
        display: 'grid',
        placeItems: 'center',
        color: '#fff',
        boxShadow: selected ? `0 0 0 2px ${th.vars.palette.background.paper}, 0 0 0 4px ${th.vars.palette.text.primary}` : `inset 0 0 0 1px rgb(0 0 0 / .18)`,
        '&:focus-visible': { outline: `2px solid ${th.vars.palette.brand.main}`, outlineOffset: 3 }
      })}
    >
      {selected && <Check size={14} strokeWidth={3} />}
    </Box>
  );
}

/** A labelled "Custom color" swatch that opens the native picker. */
function CustomSwatch({ value, selected, onPick }: { value: string; selected: boolean; onPick: (hex: string) => void }) {
  return (
    <Flex direction="row" alignItems="center" spacing={1.5}>
      <Box
        sx={(th) => ({
          position: 'relative',
          width: 28,
          height: 28,
          borderRadius: '50%',
          overflow: 'hidden',
          bgcolor: HEX.test(value) ? value : '#808080',
          boxShadow: selected ? `0 0 0 2px ${th.vars.palette.background.paper}, 0 0 0 4px ${th.vars.palette.text.primary}` : `inset 0 0 0 1px rgb(0 0 0 / .18)`,
          display: 'grid',
          placeItems: 'center',
          color: '#fff',
          '& input': { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }
        })}
      >
        {selected && <Check size={14} strokeWidth={3} />}
        <ColorInput value={value} onCommit={onPick} label={t('Custom color')} />
      </Box>
      <Typography variant="body2" color="text.secondary">
        {t('Custom color')}
      </Typography>
    </Flex>
  );
}

function Group({ title, help, children }: { title?: ReactNode; help?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ py: 3, '& + &': { borderTop: (th) => `1px solid ${th.vars.palette.line.main}` } }}>
      {title && <Typography variant="subtitle2">{title}</Typography>}
      {help && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {help}
        </Typography>
      )}
      <Box sx={{ mt: 2.5 }}>{children}</Box>
    </Box>
  );
}

const EFFECTS: [string, string, string][] = [
  ['aurora', 'Moving background light', 'A soft light in the accent color slowly moves behind the window and gets livelier while something downloads.'],
  ['spotlight', 'Light that follows the mouse', 'A gentle glow in the background follows the mouse pointer.'],
  ['cards', 'Download card motion', 'Downloads slide in, lift on hover, flash green when they finish and shake when they fail.'],
  ['state', 'Moving state colors', 'The state colors on downloads breathe and a light sweeps across them. Works with Color downloads by their state.'],
  ['progress', 'Shine on progress bars', 'A light runs along the progress bar while a download is running.'],
  ['fill', 'Filling progress on cards', 'The card of a running download slowly fills with the accent color as it progresses, with a softly flowing surface.'],
  ['live', 'Live indicators', 'The pulsing dot next to Active, the glowing speed badge, the ring and bobbing icon on active downloads and numbers that pop when they change.'],
  ['accents', 'Breathing accents', 'The selected row breathes, a shine passes over New Task and titles slowly shimmer.'],
  ['transitions', 'Opening animations', 'Dialogs, menus, notices, pages and the details pane open with a short animation.']
];

const BUTTON_SWATCHES = ['#2f8cf0', '#14b8a6', '#8e5ce6', '#e84a9b', '#ff8c1a', '#2eb85c', '#ffffff', '#808080'];

/* ------------------------------------------------------------- appearance */

function LanguageSection() {
  const s = useSettings();
  if (!s) return null;
  const value = s.language === 'en' || s.language === 'tr' ? s.language : 'auto';
  return (
    <Section title={t('Language')} description={t('By default Segirt uses your Windows language. Pick a language here to change it.')}>
      <Row label={t('App language')} help={t('Screens, notifications, the tray menu and folder names.')} htmlFor="set-language">
        <Select id="set-language" value={value} onChange={(e) => patchSettings({ language: e.target.value })} sx={{ width: 200 }}>
          <MenuItem value="auto">{t('System language')}</MenuItem>
          <MenuItem value="tr">Türkçe</MenuItem>
          <MenuItem value="en">English</MenuItem>
        </Select>
      </Row>
      <Row label={t('Browser extension')} help={t('The browser extension uses the same language as the app. After you save, it switches the next time it connects, within a few seconds. Open its menu again to see the change.')} />
      <Row label={t('Category folders')} help={t('The Video, Music, Documents and other category folders are named in the app language.')} />
    </Section>
  );
}

function ThemeSection() {
  const s = useSettings();
  if (!s) return null;
  const brightness = (k: 'lightBrightness' | 'darkBrightness', label: string, icon: ReactNode) => {
    const value = s[k] ?? 0;
    return (
      <Flex direction="row" alignItems="center" spacing={3} sx={{ py: 1 }}>
        <Flex direction="row" alignItems="center" spacing={2} sx={{ width: 90, flexShrink: 0 }}>
          {icon}
          <Typography variant="body2">{label}</Typography>
        </Flex>
        <SliderInput value={value} min={-30} max={30} label={label} onCommit={(n) => patchSettings({ [k]: n } as Partial<Settings>)} />
        <Typography variant="body2" color={value === 0 ? 'text.secondary' : 'text.primary'} sx={{ width: 36, textAlign: 'right' }} className="tabular-nums">
          {value > 0 ? '+' : ''}
          {value}
        </Typography>
        <Button size="small" variant="outlined" disabled={value === 0} onClick={() => patchSettings({ [k]: 0 } as Partial<Settings>)}>
          {t('Reset')}
        </Button>
      </Flex>
    );
  };
  return (
    <Section title={t('Theme')}>
      <Row label={t('Theme')} help={t('“Match the system theme” is dark when Windows uses dark mode and light otherwise, and changes along with the system.')}>
        <Choice
          k="theme"
          label={t('Theme')}
          options={[
            { value: 'system', label: t('Match the system theme'), icon: <Monitor size={15} /> },
            { value: 'dark', label: t('Dark'), icon: <Moon size={15} /> },
            { value: 'light', label: t('Light'), icon: <Sun size={15} /> }
          ]}
        />
      </Row>
      <Group
        title={t('Brightness')}
        help={t('Makes the backgrounds of each theme darker or lighter, for example when the light theme is too bright for your screen. Text keeps its contrast. 0 is the default.')}
      >
        {brightness('lightBrightness', t('Light'), <Sun size={14} />)}
        {brightness('darkBrightness', t('Dark'), <Moon size={14} />)}
      </Group>
    </Section>
  );
}

function ColorSection() {
  const s = useSettings();
  if (!s) return null;
  const customButton = !!s.buttonColor && !BUTTON_SWATCHES.includes(s.buttonColor);
  const customText = !!s.accentText && !['#ffffff', '#0b0f14'].includes(s.accentText);
  const customHeading = s.headingColor.startsWith('#');
  return (
    <Section title={t('Color')} description={t('Used for progress bars, the active page, focus rings and the tint of transparent backgrounds.')}>
      <Group>
        <Flex direction="row" flexWrap="wrap" alignItems="center" useFlexGap spacing={3}>
          {ACCENTS.map((a) => (
            <Swatch key={a.id} color={a.color} label={t(a.name)} selected={s.accentColor === a.id} onClick={() => patchSettings({ accentColor: a.id })} />
          ))}
          <CustomSwatch value={s.accentCustom} selected={s.accentColor === 'custom'} onPick={(hex) => patchSettings({ accentCustom: hex, accentColor: 'custom' })} />
        </Flex>
      </Group>
      <Row label={t('Readable colors')} help={t('Automatic lightens or darkens a very dark or very light color just enough that buttons, links and outlines stay visible on the background. Exact uses the color as it is.')}>
        <Choice
          k="accentContrast"
          label={t('Readable colors')}
          options={[
            { value: 'auto', label: t('Automatic') },
            { value: 'exact', label: t('Exact color') }
          ]}
        />
      </Row>
      <Row label={t('Button color')} help={t('The color of the main buttons. By default they stay dark (light in the dark theme).')} />
      <Flex direction="row" flexWrap="wrap" alignItems="center" useFlexGap spacing={3} sx={{ pb: 3 }}>
        <Button size="small" variant={!s.buttonColor ? 'contained' : 'outlined'} onClick={() => patchSettings({ buttonColor: '' })}>
          {t('Same as the color')}
        </Button>
        {BUTTON_SWATCHES.map((c) => (
          <Swatch key={c} color={c} label={c} size={26} selected={s.buttonColor === c} onClick={() => patchSettings({ buttonColor: c })} />
        ))}
        <CustomSwatch value={s.buttonColor || '#2f8cf0'} selected={customButton} onPick={(hex) => patchSettings({ buttonColor: hex })} />
      </Flex>
      <Row label={t('Text on buttons')} help={t('Automatic keeps the text readable on every button. Pick a color to use it on all buttons.')} />
      <Flex direction="row" flexWrap="wrap" alignItems="center" useFlexGap spacing={3} sx={{ pb: 3 }}>
        {(
          [
            ['', t('Automatic')],
            ['#ffffff', t('White')],
            ['#0b0f14', t('Dark')]
          ] as const
        ).map(([id, label]) => (
          <Button key={id} size="small" variant={(s.accentText ?? '') === id ? 'contained' : 'outlined'} onClick={() => patchSettings({ accentText: id })}>
            {label}
          </Button>
        ))}
        <CustomSwatch value={s.accentText || '#ffffff'} selected={customText} onPick={(hex) => patchSettings({ accentText: hex })} />
      </Flex>
      <Row label={t('Sidebar title color')} help={t('The color of the group titles in the sidebar, such as Sources and Categories.')} />
      <Flex direction="row" flexWrap="wrap" alignItems="center" useFlexGap spacing={3} sx={{ pb: 3 }}>
        {(
          [
            ['accent', t('Accent color')],
            ['gray', t('Gray')],
            ['white', t('Text color')]
          ] as const
        ).map(([id, label]) => (
          <Button key={id} size="small" variant={s.headingColor === id ? 'contained' : 'outlined'} onClick={() => patchSettings({ headingColor: id })}>
            {label}
          </Button>
        ))}
        <CustomSwatch value={customHeading ? s.headingColor : '#0f766e'} selected={customHeading} onPick={(hex) => patchSettings({ headingColor: hex })} />
      </Flex>
      <Flex
        direction="row"
        flexWrap="wrap"
        alignItems="center"
        useFlexGap
        spacing={3}
        sx={(th) => ({ p: 3, borderRadius: 2.5, border: `1px solid ${th.vars.palette.line.main}`, bgcolor: th.vars.palette.background.muted })}
      >
        <Typography variant="caption" color="text.secondary">
          {t('Preview')}
        </Typography>
        <Button variant="outlined">{t('Browse')}</Button>
        <Button variant="contained">{t('New Task')}</Button>
        <Switch checked readOnly tabIndex={-1} aria-hidden />
        <Box sx={(th) => ({ width: 120, height: 6, borderRadius: 999, bgcolor: th.vars.palette.line.main, overflow: 'hidden' })}>
          <Box sx={(th) => ({ width: '62%', height: '100%', bgcolor: th.vars.palette.brand.main })} />
        </Box>
      </Flex>
    </Section>
  );
}

function EffectsSection() {
  const s = useSettings();
  if (!s) return null;
  const off = s.effectsOff ?? [];
  const setEffect = (id: string, on: boolean) => patchSettings({ effectsOff: on ? off.filter((x) => x !== id) : [...off.filter((x) => x !== id), id] });
  const allEffects = (on: boolean) =>
    patchSettings({
      motion: on ? 'on' : 'off',
      effectsOff: on ? [] : EFFECTS.map(([id]) => id),
      hoverGlow: on,
      clickRipple: on,
      glassEffect: on,
      stateGlow: on
    });
  return (
    <Section title={t('Effects and animations')}>
      <Toggle k="glassEffect" label={t('Glass effect')} help={t('On by default. Cards, buttons and fields get a soft sheen and a light top edge.')} />
      <Toggle k="hoverGlow" label={t('Glow under the mouse')} help={t('On by default. Buttons, cards and fields light up softly where the mouse is. Works together with the glass effect.')} disabled={!s.glassEffect} />
      <Row label={t('Animations')} help={t('Moving effects such as the click ripple, the light on downloads and the soft moving background. Follow Windows turns them off when Windows is set to show fewer animations.')}>
        <Choice
          k="motion"
          label={t('Animations')}
          options={[
            { value: 'on', label: t('Always on') },
            { value: 'system', label: t('Follow Windows') },
            { value: 'off', label: t('Off') }
          ]}
        />
      </Row>
      <Row label={t('All effects')} help={t('Off gives a plain, still look: no animations, glow, glass sheen, ripple or state colors.')}>
        <Flex direction="row" spacing={2}>
          <Button size="small" variant="outlined" startIcon={<X size={14} />} onClick={() => allEffects(false)}>
            {t('Turn all effects off')}
          </Button>
          <Button size="small" variant="outlined" startIcon={<Check size={14} />} onClick={() => allEffects(true)}>
            {t('Turn all effects on')}
          </Button>
        </Flex>
      </Row>
      {EFFECTS.map(([id, label, desc]) => (
        <Row key={id} label={t(label)} help={t(desc)} htmlFor={`fx-${id}`} disabled={s.motion === 'off'}>
          <Switch id={`fx-${id}`} checked={!off.includes(id)} disabled={s.motion === 'off'} onChange={(e) => setEffect(id, e.target.checked)} />
        </Row>
      ))}
      <Toggle k="stateGlow" label={t('Color downloads by their state')} help={t('Off by default. Each download gets a faint glow in the color of its state: red when it failed or a threat was found, green when it finished, the accent color while it downloads and amber when it is paused.')} />
      <Toggle k="clickRipple" label={t('Ripple when clicking')} help={t('On by default. A soft wave in the accent color spreads from where you click: inside buttons, downloads, fields and the sidebar, and as a ring on empty space.')} />
      <Toggle k="roundedCorners" label={t('Rounded corners')} help={t('On by default. The sidebar, the main area and the status bar become separate cards with soft rounded corners.')} />
    </Section>
  );
}

function BackgroundSection() {
  const s = useSettings();
  const [preview, setPreview] = useState<string | null>(null);
  const path = s?.backgroundImage ?? '';
  useEffect(() => {
    let live = true;
    const builtin = builtinBackground(path);
    if (!path) setPreview(null);
    else if (builtin) setPreview(builtin.thumb);
    else
      api
        .backgroundData(path)
        .then((u) => live && setPreview(u))
        .catch(() => live && setPreview(null));
    return () => {
      live = false;
    };
  }, [path]);
  if (!s) return null;
  const chosen = builtinBackground(path);
  async function choose() {
    const file = await pickFile([{ name: t('Images'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }]);
    if (!file) return;
    const stored = await run(() => api.backgroundStore(file));
    if (stored) patchSettings({ backgroundImage: stored });
  }
  const dim = !path;
  return (
    <Section title={t('Background image')} description={t('Show a picture behind the window. The panels become see-through so the picture shines through.')}>
      <Flex direction="row" alignItems="flex-start" spacing={4}>
        <Box
          sx={(th) => ({
            width: 160,
            height: 90,
            flexShrink: 0,
            borderRadius: 2.5,
            border: `1px solid ${th.vars.palette.line.main}`,
            bgcolor: th.vars.palette.background.muted,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            display: 'grid',
            placeItems: 'center',
            color: th.vars.palette.text.secondary
          })}
          style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
        >
          {!preview && <ImageIcon size={22} />}
        </Box>
        <Flex direction="row" spacing={2}>
          <Button variant="outlined" startIcon={<ImageIcon size={15} />} onClick={choose}>
            {path ? t('Change image') : t('Choose image')}
          </Button>
          {path && (
            <Button variant="text" color="error" startIcon={<X size={15} />} onClick={() => patchSettings({ backgroundImage: '' })}>
              {t('Remove')}
            </Button>
          )}
        </Flex>
      </Flex>
      <Group title={t('Built-in backgrounds')}>
        <Flex direction="row" flexWrap="wrap" useFlexGap spacing={2.5}>
          {BUILTIN_BACKGROUNDS.map((b) => {
            const on = path === b.value;
            const label = t('Photo by {name} on Unsplash', { name: b.author });
            return (
              <Box
                key={b.id}
                component="button"
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={on}
                onClick={() => patchSettings({ backgroundImage: b.value })}
                sx={(th) => ({
                  width: 112,
                  height: 63,
                  p: 0,
                  border: 0,
                  cursor: 'pointer',
                  borderRadius: 2,
                  backgroundImage: `url("${b.thumb}")`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  boxShadow: on ? `0 0 0 2px ${th.vars.palette.background.paper}, 0 0 0 4px ${th.vars.palette.brand.main}` : `inset 0 0 0 1px ${th.vars.palette.line.main}`,
                  '&:focus-visible': { outline: `2px solid ${th.vars.palette.brand.main}`, outlineOffset: 3 }
                })}
              />
            );
          })}
        </Flex>
        {chosen && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            {t('Photo by {name} on Unsplash', { name: chosen.author })} ·{' '}
            <Link component="button" type="button" onClick={() => run(() => api.openUrl(chosen.page))}>
              unsplash.com
            </Link>
          </Typography>
        )}
      </Group>
      <Row label={t('Blur the background')} help={t('Blurs the picture behind the panels. Turn it off to see the picture sharp.')} htmlFor="set-backgroundBlurOn" disabled={dim}>
        <Switch id="set-backgroundBlurOn" checked={s.backgroundBlurOn} disabled={dim} onChange={(e) => patchSettings({ backgroundBlurOn: e.target.checked })} />
      </Row>
      <Row label={t('Panel opacity')} disabled={dim}>
        <Flex direction="row" alignItems="center" spacing={3}>
          <SliderInput value={s.backgroundOpacity} min={20} max={98} label={t('Panel opacity')} disabled={dim} onCommit={(n) => patchSettings({ backgroundOpacity: n })} />
          <Typography variant="body2" color="text.secondary" sx={{ width: 40, textAlign: 'right' }} className="tabular-nums">
            {s.backgroundOpacity}%
          </Typography>
        </Flex>
      </Row>
      <Row label={t('Blur strength')} disabled={dim || !s.backgroundBlurOn}>
        <Flex direction="row" alignItems="center" spacing={3}>
          <SliderInput value={s.backgroundBlur} min={1} max={30} label={t('Blur strength')} disabled={dim || !s.backgroundBlurOn} onCommit={(n) => patchSettings({ backgroundBlur: n })} />
          <Typography variant="body2" color="text.secondary" sx={{ width: 40, textAlign: 'right' }} className="tabular-nums">
            {s.backgroundBlurOn ? `${s.backgroundBlur}px` : t('Off')}
          </Typography>
        </Flex>
      </Row>
    </Section>
  );
}

function SidebarSection() {
  return (
    <Section title={t('Sidebar')}>
      <Toggle k="showStats" label={t('Show Statistics')} help={t('A page with daily and monthly totals, the most used sites and the space each category takes.')} />
      <Toggle k="showHistory" label={t('Show Download history')} help={t('Everything you downloaded, also after it was removed from the list.')} />
      <Toggle k="showTags" label={t('Show Tags')} help={t('Your tags as filters in the sidebar.')} />
      <Toggle k="sidebarContextMenu" label={t('Right-click menu in the sidebar')} help={t('On by default. Right-click an item, a group or a status to open, move, edit or remove it.')} />
      <Row label={t('Search, RSS and Create torrent')} help={t('Show them as rows like the rest of the sidebar or as three tiles.')}>
        <Choice
          k="sidebarShortcuts"
          label={t('Search, RSS and Create torrent')}
          options={[
            { value: 'list', label: t('Rows'), icon: <ListIcon size={15} /> },
            { value: 'tiles', label: t('Tiles'), icon: <LayoutGrid size={15} /> }
          ]}
        />
      </Row>
    </Section>
  );
}

function TransparencySection() {
  const s = useSettings();
  const [materials, setMaterials] = useState<string[] | null>(null);
  useEffect(() => {
    api
      .appearanceSupport()
      .then((r) => setMaterials(r.materials))
      .catch(() => setMaterials([]));
  }, []);
  if (!s || materials === null) return null;
  return (
    <Section title={t('Transparency')}>
      {materials.length ? (
        <>
          <Toggle k="transparency" label={t('Transparency effects')} help={t('Window backgrounds are see-through and tinted with the color above.')} />
          {materials.length > 1 && (
            <Row label={t('Material')} disabled={!s.transparency}>
              <SelectKey
                k="backdropMaterial"
                width={200}
                disabled={!s.transparency}
                options={[{ value: 'auto', label: t('Automatic') }, ...materials.map((m) => ({ value: m, label: MATERIALS[m] ?? m }))]}
              />
            </Row>
          )}
          <Row label={t('Strength')} disabled={!s.transparency}>
            <SelectKey
              k="transparencyLevel"
              width={200}
              disabled={!s.transparency}
              options={[
                { value: 0, label: t('Light') },
                { value: 1, label: t('Medium') },
                { value: 2, label: t('Strong') }
              ]}
            />
          </Row>
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t('This system does not support transparent windows, so Segirt uses solid backgrounds. Theme and color still apply.')}
        </Typography>
      )}
    </Section>
  );
}

export function AppearanceSettings() {
  const ready = useSettings();
  if (!ready) return null;
  return (
    <>
      <LanguageSection />
      <ThemeSection />
      <ColorSection />
      <EffectsSection />
      <BackgroundSection />
      <SidebarSection />
      <TransparencySection />
    </>
  );
}

/* ---------------------------------------------------------------- general */

export function GeneralSettings() {
  return (
    <>
      <Section title={t('General')}>
        <Toggle
          k="shortcutsEnabled"
          label={t('Keyboard shortcuts and command palette')}
          help={t('On by default. Ctrl+K opens a search for every action and setting. Ctrl+N new download, Ctrl+F search, Ctrl+L LinkGrabber, Ctrl+H history, Ctrl+, settings, Ctrl+Shift+P pause all, Ctrl+Shift+R resume all, Space pause or resume the selection, Delete remove it.')}
        />
        <Toggle
          k="preventSleep"
          label={t('Keep the computer awake while downloading')}
          help={t('On by default. The computer does not go to sleep while a download is running. The screen can still turn off.')}
        />
      </Section>
      <Section title={t('Startup')}>
        <Toggle
          k="launchAtStartup"
          label={t('Start with Windows')}
          help={t('Adds Segirt to the Windows startup apps (Settings › Apps › Startup). It starts hidden in the tray so browser downloads always work.')}
        />
        <Toggle k="startMinimized" label={t('Start minimized to the tray')} />
        <Toggle k="resumeOnStartup" label={t('Resume unfinished downloads on startup')} />
      </Section>
      <Section title={t('Shutdown')}>
        <Toggle
          k="closeToTray"
          label={t('Keep running in the background when the window is closed')}
          help={t('Downloads, seeding and the browser bridge keep working. Quit from the tray icon.')}
        />
      </Section>
    </>
  );
}
