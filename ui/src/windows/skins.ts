// Browser skins for the download windows (start, progress, finished notices). Each skin is a set
// of colours, shapes and type taken from the browser's own download UI, written over the MUI CSS
// variables so every component in those windows takes the look without its own code.

export type BrowserId = 'chrome' | 'edge' | 'firefox' | 'brave' | 'opera' | 'operagx';
export type SkinId = BrowserId | 'segirt';

interface Scheme {
  /** Window body, raised header strip, text, secondary text, hairline. */
  bg: string;
  header: string;
  muted: string;
  text: string;
  text2: string;
  line: string;
  /** Primary action and the text on it. */
  primary: string;
  onPrimary: string;
  /** Progress bar fill. */
  progress: string;
}

export interface Skin {
  id: SkinId;
  /** Shown in the title bar next to "Segirt". */
  name: string;
  font: string;
  radius: { window: number; button: number; field: number };
  /** Button label style. */
  buttonCase: 'none' | 'uppercase';
  buttonWeight: number;
  /** Opera GX has no light look. */
  forceDark?: boolean;
  light: Scheme;
  dark: Scheme;
}

const SEGOE = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

export const SKINS: Record<SkinId, Skin> = {
  chrome: {
    id: 'chrome',
    name: 'Chrome',
    font: SEGOE,
    radius: { window: 12, button: 999, field: 8 },
    buttonCase: 'none',
    buttonWeight: 500,
    light: { bg: '#FFFFFF', header: '#F3F6FC', muted: '#F1F3F4', text: '#1F1F1F', text2: '#474747', line: '#E3E3E3', primary: '#0B57D0', onPrimary: '#FFFFFF', progress: '#0B57D0' },
    dark: { bg: '#282A2C', header: '#1F1F1F', muted: '#333537', text: '#E3E3E3', text2: '#C4C7C5', line: '#444746', primary: '#A8C7FA', onPrimary: '#062E6F', progress: '#A8C7FA' }
  },
  edge: {
    id: 'edge',
    name: 'Edge',
    font: SEGOE,
    radius: { window: 8, button: 4, field: 4 },
    buttonCase: 'none',
    buttonWeight: 600,
    light: { bg: '#FFFFFF', header: '#F3F3F3', muted: '#F5F5F5', text: '#242424', text2: '#616161', line: '#E0E0E0', primary: '#0F6CBD', onPrimary: '#FFFFFF', progress: '#0F6CBD' },
    dark: { bg: '#292929', header: '#1F1F1F', muted: '#333333', text: '#FFFFFF', text2: '#ADADAD', line: '#3D3D3D', primary: '#479EF5', onPrimary: '#0A0A0A', progress: '#479EF5' }
  },
  firefox: {
    id: 'firefox',
    name: 'Firefox',
    font: SEGOE,
    radius: { window: 8, button: 4, field: 4 },
    buttonCase: 'none',
    buttonWeight: 600,
    light: { bg: '#FFFFFF', header: '#F0F0F4', muted: '#F9F9FB', text: '#15141A', text2: '#5B5B66', line: '#E0E0E6', primary: '#0061E0', onPrimary: '#FFFFFF', progress: '#0061E0' },
    dark: { bg: '#42414D', header: '#2B2A33', muted: '#52525E', text: '#FBFBFE', text2: '#CFCFD8', line: '#5B5B66', primary: '#00DDFF', onPrimary: '#15141A', progress: '#00DDFF' }
  },
  brave: {
    id: 'brave',
    name: 'Brave',
    font: '"Inter Variable", "Segoe UI", system-ui, sans-serif',
    radius: { window: 16, button: 12, field: 8 },
    buttonCase: 'none',
    buttonWeight: 600,
    light: { bg: '#FFFFFF', header: '#F6F7F9', muted: '#F2F4F7', text: '#1D1F25', text2: '#545A69', line: '#E2E3E7', primary: '#3F39E8', onPrimary: '#FFFFFF', progress: '#3F39E8' },
    dark: { bg: '#1E2029', header: '#13151D', muted: '#272A33', text: '#ECEFF2', text2: '#A1A8B2', line: '#2E3140', primary: '#7B7FFF', onPrimary: '#0B0C10', progress: '#7B7FFF' }
  },
  opera: {
    id: 'opera',
    name: 'Opera',
    font: SEGOE,
    radius: { window: 10, button: 8, field: 6 },
    buttonCase: 'none',
    buttonWeight: 600,
    light: { bg: '#FFFFFF', header: '#EEF1F6', muted: '#F4F6FA', text: '#1C2030', text2: '#5A6275', line: '#DDE2EA', primary: '#FF1B2D', onPrimary: '#FFFFFF', progress: '#FF1B2D' },
    dark: { bg: '#232530', header: '#181A22', muted: '#2C2F3B', text: '#EEF0F6', text2: '#A3A9B8', line: '#363A48', primary: '#FF4F5E', onPrimary: '#14060A', progress: '#FF4F5E' }
  },
  operagx: {
    id: 'operagx',
    name: 'Opera GX',
    font: SEGOE,
    radius: { window: 4, button: 2, field: 2 },
    buttonCase: 'uppercase',
    buttonWeight: 700,
    forceDark: true,
    light: { bg: '#1C1A24', header: '#121019', muted: '#24212E', text: '#FFFFFF', text2: '#A59FB3', line: '#2E2A3A', primary: '#FA1E4E', onPrimary: '#FFFFFF', progress: '#FA1E4E' },
    dark: { bg: '#1C1A24', header: '#121019', muted: '#24212E', text: '#FFFFFF', text2: '#A59FB3', line: '#2E2A3A', primary: '#FA1E4E', onPrimary: '#FFFFFF', progress: '#FA1E4E' }
  },
  segirt: {
    id: 'segirt',
    name: '',
    font: '"Inter Variable", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    radius: { window: 14, button: 10, field: 10 },
    buttonCase: 'none',
    buttonWeight: 600,
    light: { bg: '#FFFFFF', header: '#F4F4F5', muted: '#F4F4F5', text: '#18181B', text2: '#52525B', line: '#E4E4E7', primary: '#18181B', onPrimary: '#FAFAFA', progress: '#0F766E' },
    dark: { bg: '#1C1C1F', header: '#141416', muted: '#26262A', text: '#FAFAFA', text2: '#A1A1AA', line: '#2E2E33', primary: '#FAFAFA', onPrimary: '#18181B', progress: '#2DD4BF' }
  }
};

export function skinOf(browser: string | null | undefined, style: string | undefined): Skin {
  if (style === 'segirt') return SKINS.segirt;
  return SKINS[(browser ?? '') as BrowserId] ?? SKINS.segirt;
}

function channel(hex: string): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** Writes the skin over the theme's CSS variables on <html>. */
export function applySkin(skin: Skin, dark: boolean) {
  const s = dark || skin.forceDark ? skin.dark : skin.light;
  const root = document.documentElement;
  const vars: Record<string, string> = {
    '--mui-palette-primary-main': s.primary,
    '--mui-palette-primary-light': s.primary,
    '--mui-palette-primary-dark': s.primary,
    '--mui-palette-primary-mainChannel': channel(s.primary),
    '--mui-palette-primary-contrastText': s.onPrimary,
    '--mui-palette-brand-main': s.progress,
    '--mui-palette-brand-mainChannel': channel(s.progress),
    '--mui-palette-background-default': s.bg,
    '--mui-palette-background-paper': s.bg,
    '--mui-palette-background-muted': s.muted,
    '--mui-palette-background-frame': s.header,
    '--mui-palette-text-primary': s.text,
    '--mui-palette-text-primaryChannel': channel(s.text),
    '--mui-palette-text-secondary': s.text2,
    '--mui-palette-line-main': s.line,
    '--mui-palette-line-strong': s.line,
    '--mui-palette-divider': s.line,
    '--skin-header': s.header,
    '--skin-font': skin.font,
    '--skin-radius': `${skin.radius.window}px`,
    '--skin-button': `${skin.radius.button}px`,
    '--skin-field': `${skin.radius.field}px`,
    '--skin-case': skin.buttonCase,
    '--skin-weight': String(skin.buttonWeight),
    '--skin-spacing': skin.buttonCase === 'uppercase' ? '.04em' : 'normal'
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.skin = skin.id;
  root.style.colorScheme = dark || skin.forceDark ? 'dark' : 'light';
  if (!document.getElementById('segirt-skin')) {
    const style = document.createElement('style');
    style.id = 'segirt-skin';
    style.textContent = `
html[data-skin] body, html[data-skin] .MuiTypography-root, html[data-skin] .MuiButtonBase-root, html[data-skin] .MuiInputBase-root { font-family: var(--skin-font); }
html[data-skin] .MuiButton-root { border-radius: var(--skin-button); text-transform: var(--skin-case); font-weight: var(--skin-weight); letter-spacing: var(--skin-spacing); box-shadow: none; }
html[data-skin] .MuiOutlinedInput-root, html[data-skin] .MuiSelect-select { border-radius: var(--skin-field); }
html[data-skin] .MuiLinearProgress-root { border-radius: 999px; }
html[data-skin="operagx"] .MuiLinearProgress-root { border-radius: 0; }
`;
    document.head.appendChild(style);
  }
}
