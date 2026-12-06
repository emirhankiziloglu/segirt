import { lang, locale } from './i18n';

const UNITS_EN = ['B', 'KB', 'MB', 'GB', 'TB'];
const UNITS_TR = ['B', 'KB', 'MB', 'GB', 'TB'];

function number(v: number, digits: number): string {
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

/** File size with the decimal separator of the chosen language: "1,5 MB" / "1.5 MB". */
export function bytes(n: number | null | undefined, digits = 1): string {
  if (n == null || !isFinite(n)) return '—';
  const units = lang() === 'tr' ? UNITS_TR : UNITS_EN;
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${number(v, i === 0 ? 0 : digits)} ${units[i]}`;
}

export function speed(n: number | null | undefined): string {
  const unit = lang() === 'tr' ? '/sn' : '/s';
  if (!n) return `0 KB${unit}`;
  return `${bytes(n)}${unit}`;
}

/** Remaining time: "2 sa 5 dk" / "2h 5m". */
export function duration(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const tr = lang() === 'tr';
  if (h > 0) return tr ? `${h} sa ${m} dk` : `${h}h ${m}m`;
  if (m > 0) return tr ? `${m} dk ${r} sn` : `${m}m ${r}s`;
  return tr ? `${r} sn` : `${r}s`;
}

export function percent(done: number, total: number | null | undefined): number {
  if (!total) return 0;
  return Math.min(100, Math.max(0, (done / total) * 100));
}

export function percentText(p: number): string {
  return new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: p < 10 ? 1 : 0 }).format(p / 100);
}

export function dateTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
}

export function count(n: number): string {
  return new Intl.NumberFormat(locale()).format(n);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function extension(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}
