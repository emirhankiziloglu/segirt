import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, IconButton, InputAdornment, TextField, Typography } from '@mui/material';
import { Archive, ChevronDown, ChevronRight, File, Folder, FolderOpen, Lock, Search, TriangleAlert } from 'lucide-react';
import type { ArchiveEntry, ArchiveListing, BrowserCookie } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { bytes } from '../../lib/format';
import { locale } from '../../lib/i18n';
import { Flex } from '../Flex';

const PROBLEMS: Record<string, string> = {
  encrypted: 'Encrypted',
  solid: 'Solid archive',
  method: 'Unsupported compression',
  fragmented: 'Stored in pieces',
  link: 'Link'
};
const FORMATS: Record<string, string> = { zip: 'ZIP', iso: 'ISO 9660', udf: 'UDF', tar: 'TAR', rar: 'RAR', sevenzip: '7z' };
const MAX_ROWS = 1500;

interface Node {
  name: string;
  path: string;
  entry: ArchiveEntry | null;
  children: Node[];
  files: string[];
}

const isFolder = (n: Node) => !n.entry || n.entry.dir;
const pickable = (e: ArchiveEntry) => !e.dir && !e.problem && e.method !== 'unsupported';

function buildTree(entries: ArchiveEntry[]): Node {
  const root: Node = { name: '', path: '', entry: null, children: [], files: [] };
  const byPath = new Map<string, Node>([['', root]]);
  const folder = (path: string): Node => {
    let n = byPath.get(path);
    if (n) return n;
    const cut = path.lastIndexOf('/');
    const parent = folder(cut < 0 ? '' : path.slice(0, cut));
    n = { name: path.slice(cut + 1), path, entry: null, children: [], files: [] };
    byPath.set(path, n);
    parent.children.push(n);
    return n;
  };
  for (const e of entries) {
    if (e.dir) {
      folder(e.path).entry = e;
      continue;
    }
    const cut = e.path.lastIndexOf('/');
    const parent = folder(cut < 0 ? '' : e.path.slice(0, cut));
    parent.children.push({ name: e.path.slice(cut + 1), path: e.path, entry: e, children: [], files: [] });
  }
  const fill = (n: Node): string[] => {
    for (const c of n.children) {
      if (c.entry && !c.entry.dir) {
        if (pickable(c.entry)) n.files.push(c.path);
      } else {
        for (const f of fill(c)) n.files.push(f);
      }
    }
    n.children.sort((a, b) => Number(!isFolder(a)) - Number(!isFolder(b)) || a.name.localeCompare(b.name));
    return n.files;
  };
  fill(root);
  return root;
}

/**
 * Lists the contents of a remote archive and lets the user pick files, so only their bytes are downloaded.
 * Upstream shows it inside the new-download dialog; the add flow mounts it with the link it is adding.
 */
export function ArchiveBrowser({
  url,
  referrer = null,
  cookies = [],
  onListing,
  onSelected,
  folders,
  onFolders,
  onClose
}: {
  url: string;
  referrer?: string | null;
  cookies?: BrowserCookie[];
  onListing?: (l: ArchiveListing | null) => void;
  onSelected?: (list: ArchiveEntry[]) => void;
  folders: boolean;
  onFolders: (v: boolean) => void;
  onClose: () => void;
}) {
  const [listing, setListing] = useState<ArchiveListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setListing(null);
    onListing?.(null);
    setPicked(new Set());
    try {
      const l = await api.archiveList(url, referrer, cookies);
      setListing(l);
      onListing?.(l);
      const top = buildTree(l.entries);
      setOpen(new Set(top.children.length === 1 && isFolder(top.children[0]) ? [top.children[0].path] : []));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
  }, [load]);

  const root = useMemo(() => (listing ? buildTree(listing.entries) : null), [listing]);
  const byPath = useMemo(() => new Map((listing?.entries ?? []).filter((e) => !e.dir).map((e) => [e.path, e])), [listing]);

  const selected = useMemo(() => [...picked].map((p) => byPath.get(p)).filter((e): e is ArchiveEntry => !!e), [picked, byPath]);
  useEffect(() => {
    onSelected?.(selected);
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchTotal = useMemo(() => {
    const blocks = new Set<number>();
    let sum = 0;
    for (const e of selected) {
      if (e.block !== null && e.block !== undefined) {
        if (blocks.has(e.block)) continue;
        blocks.add(e.block);
      }
      sum += e.fetch;
    }
    return sum;
  }, [selected]);

  const rows = useMemo(() => {
    if (!root) return [] as { node: Node; depth: number }[];
    const q = query.trim().toLowerCase();
    if (q) {
      return (listing?.entries ?? [])
        .filter((e) => !e.dir && e.path.toLowerCase().includes(q))
        .slice(0, MAX_ROWS)
        .map((e) => ({ node: { name: e.path, path: e.path, entry: e, children: [], files: pickable(e) ? [e.path] : [] } as Node, depth: 0 }));
    }
    const out: { node: Node; depth: number }[] = [];
    const walk = (n: Node, depth: number) => {
      for (const c of n.children) {
        if (out.length >= MAX_ROWS) return;
        out.push({ node: c, depth });
        if (isFolder(c) && open.has(c.path)) walk(c, depth + 1);
      }
    };
    walk(root, 0);
    return out;
  }, [root, listing, query, open]);

  const pickState = (n: Node): 'all' | 'some' | 'none' => {
    if (!n.files.length) return 'none';
    let have = 0;
    for (const f of n.files) if (picked.has(f)) have++;
    return have === 0 ? 'none' : have === n.files.length ? 'all' : 'some';
  };
  const toggle = (n: Node) => {
    const s = new Set(picked);
    const on = pickState(n) !== 'all';
    for (const f of n.files) (on ? s.add(f) : s.delete(f));
    setPicked(s);
  };
  const toggleOpen = (n: Node) => {
    const s = new Set(open);
    if (s.has(n.path)) s.delete(n.path);
    else s.add(n.path);
    setOpen(s);
  };
  const all = (on: boolean) => setPicked(on ? new Set([...byPath.values()].filter(pickable).map((e) => e.path)) : new Set());
  const day = (sec: number | null) => (sec ? new Date(sec * 1000).toLocaleDateString(locale()) : '');

  return (
    <Box sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '12px', bgcolor: th.vars.palette.background.paper, overflow: 'hidden' })}>
      <Flex direction="row" alignItems="center" spacing={2} sx={(th) => ({ px: 3, py: 2, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
        <Archive size={16} />
        <Typography variant="subtitle2" noWrap sx={{ flex: 1 }}>
          {listing ? `${FORMATS[listing.format] ?? listing.format} · ${t('{count} files', { count: byPath.size })} · ${bytes(listing.size)}` : t('Browse archive contents')}
        </Typography>
        <Button size="small" onClick={onClose}>
          {t('Download whole file')}
        </Button>
      </Flex>

      {loading ? (
        <Typography variant="body2" color="text.secondary" sx={{ p: 3 }}>
          {t('Reading the file list of the archive…')}
        </Typography>
      ) : error ? (
        <Flex spacing={2} sx={{ p: 3 }} alignItems="flex-start">
          <Typography variant="body2" color="error" sx={{ whiteSpace: 'pre-wrap' }}>
            {error}
          </Typography>
          <Button variant="outlined" size="small" onClick={load}>
            {t('Retry')}
          </Button>
        </Flex>
      ) : listing && root ? (
        <>
          <Flex spacing={1.5} sx={(th) => ({ px: 3, py: 2, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
            <Typography variant="caption" color="text.secondary">
              {t('Pick the files to download. Only their bytes are downloaded, not the whole archive.')}
            </Typography>
            <Flex direction="row" spacing={2} alignItems="center">
              <TextField
                size="small"
                fullWidth
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search in the archive')}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <Search size={14} />
                      </InputAdornment>
                    )
                  }
                }}
              />
              <Button size="small" onClick={() => all(true)}>
                {t('Select all')}
              </Button>
              <Button size="small" onClick={() => all(false)}>
                {t('Select none')}
              </Button>
            </Flex>
            {listing.truncated && (
              <Flex direction="row" spacing={1} alignItems="flex-start" sx={{ color: 'warning.main' }}>
                <TriangleAlert size={14} style={{ marginTop: 2, flexShrink: 0 }} />
                <Typography variant="caption">{t('The list is incomplete: the archive has too many files, or reading on would mean downloading most of it.')}</Typography>
              </Flex>
            )}
          </Flex>
          <Box role="tree" sx={{ maxHeight: 260, overflowY: 'auto', py: 1 }}>
            {rows.map(({ node, depth }) => {
              const e = node.entry;
              const folder = isFolder(node);
              const st = pickState(node);
              const disabled = !node.files.length;
              return (
                <Flex
                  key={node.path}
                  direction="row"
                  alignItems="center"
                  spacing={1}
                  role="treeitem"
                  aria-selected={st === 'all'}
                  sx={(th) => ({ pl: `${8 + depth * 16}px`, pr: 3, minHeight: 28, '&:hover': { bgcolor: th.vars.palette.background.muted } })}
                >
                  {folder ? (
                    <IconButton size="small" aria-label={node.name} onClick={() => toggleOpen(node)} sx={{ p: 0.25 }}>
                      {open.has(node.path) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </IconButton>
                  ) : (
                    <Box sx={{ width: 22, flexShrink: 0 }} />
                  )}
                  <Checkbox size="small" checked={st === 'all'} indeterminate={st === 'some'} disabled={disabled} onChange={() => toggle(node)} slotProps={{ input: { 'aria-label': node.name } }} sx={{ p: 0.5 }} />
                  {folder ? open.has(node.path) ? <FolderOpen size={14} /> : <Folder size={14} /> : <File size={14} />}
                  {folder ? (
                    <>
                      <Typography variant="body2" noWrap title={node.path} onClick={() => toggleOpen(node)} sx={{ flex: 1, cursor: 'default' }}>
                        {node.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {node.files.length || ''}
                      </Typography>
                    </>
                  ) : e ? (
                    <>
                      <Typography variant="body2" noWrap title={node.path} color={disabled ? 'text.secondary' : 'text.primary'} sx={{ flex: 1 }}>
                        {node.name}
                      </Typography>
                      {e.problem ? (
                        <Flex direction="row" spacing={0.5} alignItems="center" sx={{ color: 'warning.main', flexShrink: 0 }} title={t('This file cannot be taken out on its own. Download the whole archive to get it.')}>
                          {e.problem === 'encrypted' ? <Lock size={12} /> : <TriangleAlert size={12} />}
                          <Typography variant="caption">{t(PROBLEMS[e.problem] ?? 'Unsupported compression')}</Typography>
                        </Flex>
                      ) : e.shared > 1 ? (
                        <Typography variant="caption" color="text.secondary" title={t('Solid block: the whole block ({size}) is downloaded for this file', { size: bytes(e.fetch) })}>
                          {t('needs {size}', { size: bytes(e.fetch) })}
                        </Typography>
                      ) : null}
                      <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ width: 78, textAlign: 'right', flexShrink: 0 }}>
                        {day(e.modified)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ width: 64, textAlign: 'right', flexShrink: 0 }}>
                        {bytes(e.size)}
                      </Typography>
                    </>
                  ) : null}
                </Flex>
              );
            })}
            {rows.length === 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ px: 3, py: 2 }}>
                {query.trim() ? t('No files match the search.') : t('The archive is empty.')}
              </Typography>
            )}
            {rows.length >= MAX_ROWS && (
              <Typography variant="caption" color="text.secondary" sx={{ px: 3, py: 1 }} component="div">
                {t('Showing the first {count} entries. Search to find others.', { count: MAX_ROWS })}
              </Typography>
            )}
          </Box>
          <Flex direction="row" alignItems="center" justifyContent="space-between" spacing={2} sx={(th) => ({ px: 3, py: 1, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
            <FormControlLabel
              control={<Checkbox size="small" checked={folders} onChange={(e) => onFolders(e.target.checked)} />}
              label={<Typography variant="body2">{t('Keep folders')}</Typography>}
              title={t('Recreates the folders of the archive inside the download folder')}
            />
            <Typography variant="body2" color={selected.length ? 'text.primary' : 'text.secondary'} className="tabular-nums">
              {t('{count} selected · {size} to download', { count: selected.length, size: bytes(fetchTotal) })}
            </Typography>
          </Flex>
        </>
      ) : null}
    </Box>
  );
}
