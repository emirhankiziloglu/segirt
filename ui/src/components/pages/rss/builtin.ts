import { AppWindow, BookOpen, Box, Film, Magnet, Music, type LucideIcon } from 'lucide-react';

export interface BuiltInFeed {
  url: string;
  name: string;
  desc: string;
  icon: LucideIcon;
  tags: string;
}

/** Official sources that share their files legally (same list as upstream). */
export const BUILT_IN: BuiltInFeed[] = [
  { url: 'https://fosstorrents.com/feed/torrents.xml#only=Ubuntu%20', name: 'Ubuntu', desc: 'Official torrents of Ubuntu Desktop and Server releases, through FOSS Torrents.', icon: AppWindow, tags: 'linux ubuntu canonical' },
  { url: 'https://fosstorrents.com/feed/torrents.xml#only=Linux%20Mint', name: 'Linux Mint', desc: 'Official torrents of every Linux Mint edition, through FOSS Torrents.', icon: AppWindow, tags: 'linux mint cinnamon' },
  { url: 'https://torrent.fedoraproject.org/rss20.xml', name: 'Fedora Linux', desc: 'Official torrents of every Fedora edition, from the Fedora Project.', icon: AppWindow, tags: 'linux fedora red hat' },
  { url: 'https://archlinux.org/feeds/releases/', name: 'Arch Linux', desc: 'The monthly Arch Linux installer, from archlinux.org.', icon: AppWindow, tags: 'linux arch' },
  { url: 'https://distrowatch.com/news/torrents.xml', name: 'DistroWatch', desc: 'New torrents of many Linux distributions, collected by DistroWatch.', icon: Magnet, tags: 'linux distributions debian rocky alma' },
  { url: 'https://fosstorrents.com/feed/torrents.xml', name: 'FOSS Torrents', desc: 'Free and open-source programs, games and Linux systems, shared as torrents.', icon: Box, tags: 'open source software games linux' },
  { url: 'https://academictorrents.com/rss.xml', name: 'Academic Torrents', desc: 'Research data sets, papers and course material shared by universities.', icon: BookOpen, tags: 'science research data papers' },
  { url: 'https://archive.org/services/collection-rss.php?collection=opensource_movies', name: 'Internet Archive: Community video', desc: 'Films and videos shared freely on the Internet Archive.', icon: Film, tags: 'video film movies archive' },
  { url: 'https://archive.org/services/collection-rss.php?collection=opensource_audio', name: 'Internet Archive: Community audio', desc: 'Music and recordings shared freely on the Internet Archive.', icon: Music, tags: 'music audio archive' }
];

export const IA_TYPES: [string, string][] = [
  ['', 'Everything'],
  ['movies', 'Video'],
  ['audio', 'Music'],
  ['software', 'Programs'],
  ['texts', 'Books and texts'],
  ['image', 'Images'],
  ['data', 'Data']
];

export function archiveFeed(term: string, type: string): string {
  const parts = [term.trim() || '*'];
  if (type) parts.push(`mediatype:${type}`);
  const q = parts.join(' AND ');
  return `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl%5B%5D=identifier&sort%5B%5D=addeddate+desc&rows=100&output=rss`;
}

export function looksLikeSite(text: string): boolean {
  return /^https?:\/\//i.test(text) || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text) && !/\s/.test(text));
}

export const isYoutube = (url: string) => /youtube\.com|youtu\.be/.test(url);
