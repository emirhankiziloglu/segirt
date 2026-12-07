const MAX_LINKS = 1000;

/** "file[01-20].zip" becomes twenty links. */
export function expandRange(line: string): string[] {
  const m = line.match(/\[(\d+)-(\d+)\]/);
  if (!m) return [line];
  const [from, to] = [m[1], m[2]];
  const start = parseInt(from, 10);
  const end = parseInt(to, 10);
  if (end < start || end - start >= MAX_LINKS) return [line];
  const width = from.length === to.length ? from.length : 0;
  const out: string[] = [];
  for (let n = start; n <= end; n++) {
    const num = width ? String(n).padStart(width, '0') : String(n);
    out.push(...expandRange(line.slice(0, m.index) + num + line.slice((m.index ?? 0) + m[0].length)));
    if (out.length >= MAX_LINKS) break;
  }
  return out.slice(0, MAX_LINKS);
}

/** Every http(s), ftp or magnet link in a block of text, number ranges expanded, duplicates removed. */
export function linksFromText(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\s"<>]+/)) {
    const word = raw.replace(/^[(,;']+|[),;'.]+$/g, '');
    if (!/^(https?:\/\/|ftp:\/\/|magnet:\?)/i.test(word)) continue;
    for (const link of expandRange(word)) {
      if (!seen.has(link)) {
        seen.add(link);
        out.push(link);
      }
      if (out.length >= MAX_LINKS) return out;
    }
  }
  return out;
}

export type AddMode = 'link' | 'media' | 'torrent';

const MEDIA_SITES =
  /^(https?:\/\/)?([a-z0-9-]+\.)*(youtube\.com|youtu\.be|reddit\.com|redd\.it|instagram\.com|tiktok\.com|twitter\.com|x\.com|facebook\.com|fb\.watch|vimeo\.com|dailymotion\.com|twitch\.tv|soundcloud\.com|bilibili\.com|streamable\.com|threads\.net|kick\.com|pinterest\.com)\//;

export function detectMode(u: string, kind?: string | null): AddMode {
  if (kind === 'torrent' || kind === 'media') return kind;
  if (kind === 'http') return 'link';
  const l = u.trim().toLowerCase();
  if (l.startsWith('magnet:') || l.endsWith('.torrent')) return 'torrent';
  if (MEDIA_SITES.test(l)) return 'media';
  return 'link';
}

/** A split archive among pasted links: "Game.part1.rar … Game.part8.rar" is one set. */
export interface ArchiveSet {
  /** The archive's name ("Game.rar"). */
  name: string;
  links: string[];
  /** Part numbers missing between 1 and the highest one seen. */
  missing: number[];
}

function fileNameOf(link: string): string {
  try {
    return decodeURIComponent(new URL(link).pathname.split('/').pop() ?? '');
  } catch {
    return '';
  }
}

/** Which archive set a file name belongs to, and its part number. */
export function archivePart(name: string): { set: string; part: number } | null {
  let m = name.match(/^(.+)\.part0*(\d+)\.rar$/i);
  if (m) return { set: `${m[1]}.rar`, part: Number(m[2]) };
  m = name.match(/^(.+\.(?:7z|zip|rar|tar))\.0*(\d+)$/i);
  if (m) return { set: m[1], part: Number(m[2]) };
  // Old style: Game.rar, Game.r00, Game.r01 … (the .rar is the first part)
  m = name.match(/^(.+)\.r(\d{2})$/i);
  if (m) return { set: `${m[1]}.rar`, part: Number(m[2]) + 2 };
  // Zip spanning: Game.z01, Game.z02 … Game.zip (the .zip is the last part)
  m = name.match(/^(.+)\.z(\d{2})$/i);
  if (m) return { set: `${m[1]}.zip`, part: Number(m[2]) };
  return null;
}

/** Split archives among the links (two parts or more); other links are left out. */
export function archiveSets(links: string[]): ArchiveSet[] {
  const sets = new Map<string, { name: string; parts: Map<number, string>; extra: string[] }>();
  const names = links.map(fileNameOf);
  links.forEach((link, i) => {
    const p = archivePart(names[i]);
    if (!p) return;
    const key = p.set.toLowerCase();
    if (!sets.has(key)) sets.set(key, { name: p.set, parts: new Map(), extra: [] });
    sets.get(key)!.parts.set(p.part, link);
  });
  // The first .rar of an old-style set and the closing .zip of a spanned zip belong to their sets.
  links.forEach((link, i) => {
    const s = sets.get(names[i].toLowerCase());
    if (!s) return;
    if (/\.rar$/i.test(names[i]) && [...s.parts.keys()].every((n) => n >= 2)) s.parts.set(1, link);
    else if (/\.zip$/i.test(names[i])) s.extra.push(link);
  });
  const out: ArchiveSet[] = [];
  for (const s of sets.values()) {
    const numbers = [...s.parts.keys()].sort((a, b) => a - b);
    const count = numbers.length + s.extra.length;
    if (count < 2) continue;
    const max = numbers[numbers.length - 1] ?? 0;
    const missing: number[] = [];
    for (let n = 1; n <= max; n++) if (!s.parts.has(n)) missing.push(n);
    out.push({ name: s.name, links: [...numbers.map((n) => s.parts.get(n)!), ...s.extra], missing });
  }
  return out;
}
