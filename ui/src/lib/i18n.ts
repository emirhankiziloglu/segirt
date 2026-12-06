import { api } from './api';

/**
 * Strings use the English text as key, like the backend and lang/*.ini.
 * Turkish is the default; English is the only other language Segirt ships.
 */
export type Lang = 'tr' | 'en';

let dictionary: Record<string, string> = {};
let current: Lang = 'tr';

export function lang(): Lang {
  return current;
}

export function locale(): string {
  return current === 'tr' ? 'tr-TR' : 'en-US';
}

export function resolveLang(setting: string | undefined): Lang {
  if (setting === 'en') return 'en';
  if (setting === 'tr') return 'tr';
  const nav = (navigator.languages?.[0] ?? navigator.language ?? 'tr').toLowerCase();
  return nav.startsWith('en') ? 'en' : 'tr';
}

export async function loadLanguage(setting: string | undefined): Promise<Lang> {
  const next = resolveLang(setting);
  let dict: Record<string, string> = {};
  if (next !== 'en') {
    try {
      dict = (await api.languageStrings(next)) || {};
    } catch {
      dict = {};
    }
  }
  current = next;
  dictionary = dict;
  document.documentElement.lang = next;
  return next;
}

export function t(key: string, vars?: Record<string, string | number>): string {
  return fill(dictionary[key] || key, vars);
}

/** Translation with a context, for words whose meaning depends on where they appear ("Seeds|Torrent"). */
export function tc(context: string, key: string, vars?: Record<string, string | number>): string {
  return fill(dictionary[`${context}|${key}`] || key, vars);
}

function fill(s: string, vars?: Record<string, string | number>): string {
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
