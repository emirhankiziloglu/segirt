/*
 * Appearance settings -> the running theme.
 *
 * The MUI theme in theme.ts is static (cssVariables). Everything the user can change
 * under Settings > Appearance is applied by writing the matching `--mui-*` variables
 * (and a few data attributes) on <html>, so nothing re-creates the theme and every
 * component follows at once. With default settings nothing is written and the look is
 * exactly the theme: ink primary (#18181B) and teal brand (#0F766E).
 */
import type { Settings } from './types';
import { BRAND_LIGHT } from './theme';

export type Scheme = 'light' | 'dark';

/** Accent presets. The default id ('blue', the backend default) keeps the Segirt teal. */
export const ACCENTS: { id: string; name: string; color: string }[] = [
  { id: 'blue', name: 'Default', color: BRAND_LIGHT },
  { id: 'cyan', name: 'Cyan', color: '#4fc3d1' },
  { id: 'green', name: 'Green', color: '#2eb85c' },
  { id: 'orange', name: 'Orange', color: '#ff8c1a' },
  { id: 'purple', name: 'Purple', color: '#8e5ce6' },
  { id: 'red', name: 'Red', color: '#e53935' },
  { id: 'pink', name: 'Pink', color: '#e84a9b' },
  { id: 'teal', name: 'Teal', color: '#14b8a6' },
  { id: 'gray', name: 'Gray', color: '#808080' }
];

export const MATERIALS: Record<string, string> = { mica: 'Mica', acrylic: 'Acrylic', blur: 'Blur', vibrancy: 'Vibrancy' };

export const BUILTIN_PREFIX = 'builtin:';
export const BACKGROUND_AUTHOR = 'Karem Adem';
const PHOTOS = '-HDTIxZzgxI F9_fGS1pC2M VYhlOMPORj8 nCk7iiQCn8Y qPjTJttOByU'.split(' ');
export const BUILTIN_BACKGROUNDS = PHOTOS.map((photo, i) => {
  const id = `karem-adem-${i + 1}`;
  return {
    id,
    value: BUILTIN_PREFIX + id,
    image: `/backgrounds/${id}.jpg`,
    thumb: `/backgrounds/${id}-thumb.jpg`,
    author: BACKGROUND_AUTHOR,
    page: `https://unsplash.com/photos/${photo}`
  };
});
export function builtinBackground(value: string | null | undefined) {
  if (!value?.startsWith(BUILTIN_PREFIX)) return null;
  return BUILTIN_BACKGROUNDS.find((b) => b.value === value) ?? null;
}

/** Shell opacity per Settings > Transparency > Strength (light, medium, strong). */
const WINDOW_ALPHA = [0.7, 0.5, 0.3];

type RGB = [number, number, number];
export const HEX = /^#[0-9a-f]{6}$/i;

function rgb(hex: string): RGB {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}
function mix(a: RGB, b: RGB, amount: number): RGB {
  return a.map((v, i) => Math.round(v + (b[i] - v) * amount)) as RGB;
}
function luminance([r, g, b]: RGB): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function readable(color: RGB, against: RGB, toward: RGB, min: number): RGB {
  let out = color;
  for (let i = 0; i < 16 && contrast(out, against) < min; i++) out = mix(out, toward, 0.1);
  return out;
}
const hex = ([r, g, b]: RGB) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
const channel = ([r, g, b]: RGB) => `${r} ${g} ${b}`;
const alphaOf = (color: string, a: number) => `color-mix(in srgb, ${color} ${Math.round(a * 100)}%, transparent)`;

type Surface = 'default' | 'paper' | 'frame' | 'muted';
const BASE: Record<Scheme, Record<Surface | 'line' | 'lineStrong', string>> = {
  light: { default: '#F4F4F5', paper: '#FFFFFF', frame: '#FAFAFA', muted: '#F7F7F8', line: '#E4E4E7', lineStrong: '#D4D4D8' },
  dark: { default: '#121215', paper: '#18181C', frame: '#0C0C0E', muted: '#1F1F24', line: '#2A2A30', lineStrong: '#3A3A42' }
};

/** The chosen accent as hex, or null for the default Segirt teal. */
export function accentHex(s: Pick<Settings, 'accentColor' | 'accentCustom'>): string | null {
  if (s.accentColor === 'blue' || !s.accentColor) return null;
  if (s.accentColor === 'custom') return HEX.test(s.accentCustom) ? s.accentCustom : null;
  return ACCENTS.find((a) => a.id === s.accentColor)?.color ?? null;
}

export function resolveScheme(pref: string, systemDark: boolean): Scheme {
  if (pref === 'dark' || pref === 'light') return pref;
  return systemDark ? 'dark' : 'light';
}

let applied: string[] = [];

/** CSS variable overrides for the current appearance (empty at defaults). */
function overrides(s: Settings, scheme: Scheme, effectActive: boolean, wallpaper: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const dark = scheme === 'dark';
  const exact = s.accentContrast === 'exact';
  const white: RGB = [255, 255, 255];
  const black: RGB = [0, 0, 0];

  // Accent -> brand (progress, active route, focus, switches).
  const accent = accentHex(s);
  if (accent) {
    const a = rgb(accent);
    const bg = rgb(BASE[scheme].default);
    let main: RGB = dark ? a : mix(a, black, 0.12);
    if (!exact) main = readable(main, bg, dark ? white : black, 4.5);
    const light = dark ? mix(a, black, 0.65) : mix(a, white, 0.85);
    const deep = dark ? mix(main, white, 0.35) : mix(main, black, 0.25);
    out['--mui-palette-brand-main'] = hex(main);
    out['--mui-palette-brand-mainChannel'] = channel(main);
    out['--mui-palette-brand-light'] = hex(light);
    out['--mui-palette-brand-dark'] = hex(deep);
    out['--mui-palette-brand-contrastText'] = contrast(white, main) >= contrast(rgb('#0C0C0E'), main) ? '#FFFFFF' : '#0C0C0E';
  }

  // Button colour and text on buttons -> primary (ink by default).
  const buttonHex = HEX.test(s.buttonColor) ? s.buttonColor : null;
  const textHex = HEX.test(s.accentText) ? s.accentText : null;
  if (buttonHex) {
    const b = rgb(buttonHex);
    const main = exact ? b : readable(b, rgb(BASE[scheme].paper), dark ? white : black, 3);
    out['--mui-palette-primary-main'] = hex(main);
    out['--mui-palette-primary-mainChannel'] = channel(main);
    out['--mui-palette-primary-contrastText'] = contrast(white, main) >= contrast(rgb('#0b0f14'), main) ? '#FFFFFF' : '#0b0f14';
  }
  if (textHex) out['--mui-palette-primary-contrastText'] = textHex;

  // Brightness: shift the surfaces of the active scheme towards black or white.
  const shade = Math.max(-30, Math.min(30, Math.round((dark ? s.darkBrightness : s.lightBrightness) ?? 0)));
  const target = shade < 0 ? black : white;
  const amount = (Math.abs(shade) / 100) * 0.8;
  const base: Record<string, string> = { ...BASE[scheme] };
  if (shade !== 0) for (const k of Object.keys(base)) base[k] = hex(mix(rgb(base[k]), target, amount));

  // Surfaces: brightness, then see-through for a background image or the window material.
  const wp = wallpaper ? Math.min(Math.max((s.backgroundOpacity ?? 72) / 100, 0.2), 0.98) : 0;
  const win = WINDOW_ALPHA[Math.min(Math.max(s.transparencyLevel ?? 1, 0), 2)];
  const set = (name: Surface, a: number) => {
    const key = `--mui-palette-background-${name}`;
    if (a < 1) out[key] = alphaOf(base[name], a);
    else if (shade !== 0) out[key] = base[name];
  };
  if (wp) {
    set('frame', wp * 0.55);
    set('default', wp * 0.7);
    set('muted', wp);
    set('paper', Math.min(0.98, wp + 0.1));
  } else if (effectActive) {
    set('frame', win);
    set('default', Math.min(1, win + 0.25));
    set('muted', Math.min(1, win + 0.25));
    set('paper', 1);
  } else if (shade !== 0) {
    for (const n of ['frame', 'default', 'muted', 'paper'] as Surface[]) set(n, 1);
  }
  if (shade !== 0) {
    out['--mui-palette-line-main'] = base.line;
    out['--mui-palette-line-strong'] = base.lineStrong;
    out['--mui-palette-divider'] = base.line;
  }
  return out;
}

/** Window tint for the native material: the shell colour with a hint of the accent. */
export function tintOf(s: Settings, scheme: Scheme): [number, number, number, number] {
  const frame = rgb(BASE[scheme].frame);
  const a = accentHex(s);
  const level = [0.06, 0.1, 0.16][Math.min(Math.max(s.transparencyLevel ?? 1, 0), 2)];
  const tinted = a ? mix(frame, rgb(a), level) : frame;
  return [tinted[0], tinted[1], tinted[2], Math.round(255 * (scheme === 'dark' ? 0.2 : 0.15))];
}

/** Writes the appearance onto <html>. Cheap and idempotent: call it whenever settings, scheme or the window effect change. */
export function applyAppearance(s: Settings, scheme: Scheme, state: { effectActive: boolean; wallpaper: boolean }) {
  const root = document.documentElement;
  for (const k of applied) root.style.removeProperty(k);
  const next = overrides(s, scheme, state.effectActive, state.wallpaper);
  for (const [k, v] of Object.entries(next)) root.style.setProperty(k, v);
  applied = Object.keys(next);

  // Group titles (the sidebar can read var(--segirt-heading)).
  const h = s.headingColor || 'accent';
  const heading = HEX.test(h)
    ? hex(s.accentContrast === 'exact' ? rgb(h) : readable(rgb(h), rgb(BASE[scheme].paper), scheme === 'dark' ? [255, 255, 255] : [0, 0, 0], 4.5))
    : h === 'gray'
      ? 'var(--mui-palette-text-secondary)'
      : h === 'white'
        ? 'var(--mui-palette-text-primary)'
        : 'var(--mui-palette-brand-main)';
  root.style.setProperty('--segirt-heading', heading);

  const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  root.dataset.motion = s.motion === 'off' || (s.motion === 'system' && reduced) ? 'off' : 'on';
  root.dataset.rounded = String(s.roundedCorners !== false);
  root.dataset.transparent = String(state.effectActive);
  root.classList.toggle('glass', s.glassEffect !== false);
  root.classList.toggle('glow', s.glassEffect !== false && s.hoverGlow !== false);
  root.classList.toggle('ripple', s.clickRipple !== false);
  root.classList.toggle('tint', s.stateGlow === true);
  root.classList.toggle('wallpaper', state.wallpaper);
  for (const fx of ['aurora', 'spotlight', 'cards', 'progress', 'live', 'accents', 'transitions', 'state', 'fill']) {
    root.classList.toggle(`no-fx-${fx}`, (s.effectsOff ?? []).includes(fx));
  }
}

/** Shows (or removes) the picture behind the window. `src` is a URL or data URL. */
export function applyWallpaper(src: string | null, blur: number) {
  let el = document.getElementById('segirt-wallpaper');
  if (!src) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'segirt-wallpaper';
    document.body.prepend(el);
  }
  el.style.backgroundImage = `url("${src}")`;
  el.style.filter = blur > 0 ? `blur(${blur}px) saturate(1.1)` : '';
}
