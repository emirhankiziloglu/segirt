// Site grabber: follows the links of a site a few levels deep and puts the files it finds into the
// link grabber. Pages are read by the backend (api.scanPage), the same way the grabber scans one page.
import { useSelector } from '../../../lib/useSelector';
import { api, errorText } from '../../../lib/api';
import { addLinks, fileType, hostOf, nameOf, type FileType } from './store';

export interface CrawlOptions {
  url: string;
  /** How many link levels below the start page are followed (1 = only pages linked from it). */
  depth: number;
  /** Stop after this many pages. */
  maxPages: number;
  /** Follow only pages on the start page's site (files may come from anywhere). */
  sameSite: boolean;
  /** Follow only pages under the start page's folder. */
  samePath: boolean;
  /** File types to keep; empty keeps every file. */
  types: FileType[];
}

export interface CrawlState {
  running: boolean;
  /** Pages read so far, pages still waiting, files added. */
  scanned: number;
  waiting: number;
  found: number;
  failed: number;
  current: string | null;
  /** Last finished crawl, for the summary. */
  done: { pages: number; files: number; failed: number; stopped: boolean } | null;
}

let state: CrawlState = { running: false, scanned: 0, waiting: 0, found: 0, failed: 0, current: null, done: null };
const listeners = new Set<() => void>();
function set(patch: Partial<CrawlState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => state;
export const useCrawl = <T,>(select: (s: CrawlState) => T) => useSelector(subscribe, get, select);

const PARALLEL = 4;
let generation = 0;

/** The page address without its #fragment, used to visit each page once. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

/** Folder of a page: https://a.com/docs/x/index.html → https://a.com/docs/x/ */
export function folderOf(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    u.search = '';
    u.pathname = u.pathname.endsWith('/') ? u.pathname : u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
    return u.toString();
  } catch {
    return url;
  }
}

/** Whether a link found on a page is a page the crawl should also read. */
export function shouldFollow(link: string, start: string, o: Pick<CrawlOptions, 'sameSite' | 'samePath'>): boolean {
  if (!/^https?:\/\//i.test(link)) return false;
  const kind = fileType(nameOf(link), link);
  if (kind !== 'page') return false;
  if (o.sameSite && hostOf(link) !== hostOf(start)) return false;
  if (o.samePath && !pageKey(link).startsWith(folderOf(start))) return false;
  return true;
}

/** Whether a link is a file the user asked for. */
export function wanted(link: string, types: FileType[]): boolean {
  const kind = fileType(nameOf(link), link);
  if (kind === 'page' || kind === 'web') return false;
  return types.length === 0 || types.includes(kind);
}

export function stopCrawl() {
  generation++;
  if (state.running) set({ running: false, waiting: 0, current: null, done: { pages: state.scanned, files: state.found, failed: state.failed, stopped: true } });
}

export async function crawlSite(o: CrawlOptions): Promise<void> {
  const g = ++generation;
  const start = pageKey(o.url.trim());
  const pkg = hostOf(start);
  const seen = new Set<string>([start]);
  const files = new Set<string>();
  let frontier: string[] = [start];
  set({ running: true, scanned: 0, waiting: 1, found: 0, failed: 0, current: start, done: null });

  for (let level = 0; level <= o.depth && frontier.length && g === generation; level++) {
    const next: string[] = [];
    for (let i = 0; i < frontier.length && g === generation; i += PARALLEL) {
      const batch = frontier.slice(i, i + PARALLEL).filter(() => state.scanned < o.maxPages);
      if (!batch.length) break;
      await Promise.all(
        batch.map(async (page) => {
          set({ current: page });
          try {
            const scan = await api.scanPage(page, 25);
            if (g !== generation) return;
            if (scan.isFile) {
              if (wanted(page, o.types) && !files.has(page)) {
                files.add(page);
                addLinks([{ url: page, kind: 'auto' }], { pageUrl: start, pageTitle: pkg }, { pkg });
              }
              return;
            }
            const fresh = scan.links.filter((l) => wanted(l.url, o.types) && !files.has(l.url));
            fresh.forEach((l) => files.add(l.url));
            if (fresh.length) {
              addLinks(
                fresh.map((l) => ({ url: l.url, kind: 'auto', tag: l.tag, text: l.text })),
                { pageUrl: scan.url, pageTitle: pkg },
                { pkg }
              );
            }
            if (level < o.depth) {
              for (const l of scan.links) {
                if (l.tag !== 'a' || !shouldFollow(l.url, start, o)) continue;
                const key = pageKey(l.url);
                if (seen.has(key)) continue;
                seen.add(key);
                next.push(key);
              }
            }
          } catch {
            if (g === generation) set({ failed: state.failed + 1 });
          } finally {
            if (g === generation) set({ scanned: state.scanned + 1, found: files.size, waiting: Math.max(0, state.waiting - 1) });
          }
        })
      );
    }
    frontier = next;
    if (g === generation) set({ waiting: Math.min(next.length, Math.max(0, o.maxPages - state.scanned)) });
    if (state.scanned >= o.maxPages) break;
  }
  if (g === generation) set({ running: false, waiting: 0, current: null, done: { pages: state.scanned, files: files.size, failed: state.failed, stopped: false } });
}

/** Turns an error into one line for the dialog. */
export const crawlError = (e: unknown) => errorText(e);
