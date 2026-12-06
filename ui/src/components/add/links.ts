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
