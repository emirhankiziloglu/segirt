import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, IconButton, InputAdornment, LinearProgress, TextField, Tooltip, Typography } from '@mui/material';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Download, Filter, Folder, FolderOpen, Globe, Link2, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { t } from '../../lib/i18n';
import { bytes } from '../../lib/format';
import { toast, useApp } from '../../lib/store';
import { EmptyState, StatusBadge } from '../common';
import { Flex } from '../Flex';
import type { StatusTone } from '../../theme';
import { AddLinksDialog } from './grabber/AddLinksDialog';
import { SiteGrabberDialog } from './grabber/SiteGrabberDialog';
import { FiltersPanel, TYPE_LABELS } from './grabber/FiltersPanel';
import { cancel, extOf, fileType, hostOf, isBusy, recheck, removeLinks, setAddOpen, setPrefs, startLinks, useGrabber, type FileType, type GrabLink } from './grabber/store';

const COLS = '36px minmax(0, 1fr) 100px 150px 90px 130px';
const PKG_H = 40;
const LINK_H = 36;

const TAG_LABEL: Record<string, string> = { a: 'Link', img: 'Image', video: 'Video', audio: 'Audio', source: 'Media', iframe: 'Frame', script: 'Script', link: 'Style', meta: 'Page info', text: 'Text' };
const STATUS_TONE: Record<string, StatusTone> = { online: 'success', offline: 'danger', unknown: 'pending', checking: 'neutral' };

interface Pkg {
  name: string;
  links: GrabLink[];
  size: number;
  unknownSize: boolean;
  online: number;
  offline: number;
  checking: boolean;
  hosts: string[];
}

type Row = { kind: 'pkg'; key: string; pkg: Pkg; open: boolean } | { kind: 'link'; key: string; link: GrabLink };

function flip<T>(set: Set<T>, value: T) {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function statusLabel(l: GrabLink, type: FileType) {
  if (l.status === 'online') return t('Online');
  if (l.status === 'offline') return t('Offline');
  if (l.status === 'checking') return t('Checking…');
  return type === 'page' ? t('Web page') : t('Unknown');
}

const rowSx = (th: import('@mui/material').Theme, h: number) => ({
  display: 'grid',
  gridTemplateColumns: COLS,
  alignItems: 'center',
  columnGap: 2,
  px: 6,
  height: h,
  borderBottom: `1px solid ${th.vars.palette.line.main}`
});

const PackageRow = memo(function PackageRow({ pkg, open, allOn, onSelect, onToggle }: { pkg: Pkg; open: boolean; allOn: boolean; onSelect: (links: GrabLink[], on: boolean) => void; onToggle: (name: string) => void }) {
  const allOffline = pkg.offline === pkg.links.length;
  const allOnline = pkg.online === pkg.links.length;
  const tone: StatusTone = pkg.checking ? 'neutral' : allOffline ? 'danger' : allOnline ? 'success' : 'pending';
  return (
    <Box sx={(th) => ({ ...rowSx(th, PKG_H), bgcolor: th.vars.palette.background.muted, '&:hover': { bgcolor: th.vars.palette.action.hover } })}>
      <Checkbox size="small" checked={allOn} onChange={(e) => onSelect(pkg.links, e.target.checked)} sx={{ p: 0.5 }} slotProps={{ input: { 'aria-label': pkg.name } }} />
      <Box
        component="button"
        type="button"
        onClick={() => onToggle(pkg.name)}
        sx={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0, textAlign: 'start', fontWeight: 600, fontSize: 13, color: 'inherit', font: 'inherit', border: 0, bgcolor: 'transparent', cursor: 'pointer', p: 0 }}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <Folder size={15} />
        <Box component="span" title={pkg.name} sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
          {pkg.name}
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
          [{pkg.links.length}]
        </Typography>
      </Box>
      <Typography variant="body2" className="tabular-nums" sx={{ textAlign: 'end', pr: 3 }}>
        {pkg.size ? bytes(pkg.size) : pkg.unknownSize ? t('Unknown') : '—'}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap title={pkg.hosts.join(', ')}>
        {pkg.hosts.join(', ')}
      </Typography>
      <span />
      <StatusBadge tone={tone} label={t('{online}/{total} online', { online: pkg.online, total: pkg.links.length })} />
    </Box>
  );
});

const LinkRow = memo(function LinkRow({ link: l, selected, onToggle }: { link: GrabLink; selected: boolean; onToggle: (id: number) => void }) {
  const type = fileType(l.name, l.url);
  const TypeIcon = TYPE_LABELS[type].icon;
  return (
    <Box sx={(th) => ({ ...rowSx(th, LINK_H), borderBottomColor: th.vars.palette.line.main, bgcolor: selected ? th.vars.palette.action.selected : 'transparent', '&:hover': { bgcolor: th.vars.palette.action.hover } })}>
      <Checkbox size="small" checked={selected} onChange={() => onToggle(l.id)} sx={{ p: 0.5 }} slotProps={{ input: { 'aria-label': l.name } }} />
      <Flex direction="row" alignItems="center" spacing={2} sx={{ minWidth: 0, pl: 6 }}>
        <Box sx={(th) => ({ color: th.vars.palette.text.secondary, display: 'flex', flexShrink: 0 })}>
          <TypeIcon size={14} />
        </Box>
        <Typography variant="body2" noWrap title={l.url} sx={{ minWidth: 0, flexShrink: 1 }}>
          {l.name}
        </Typography>
        {l.text && l.text !== l.name && (
          <Typography variant="caption" color="text.secondary" noWrap title={l.text} sx={{ minWidth: 0, flexShrink: 2 }}>
            — {l.text}
          </Typography>
        )}
      </Flex>
      <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ textAlign: 'end', pr: 3 }}>
        {l.size != null ? bytes(l.size) : l.status === 'checking' ? '…' : type === 'page' ? '—' : t('Unknown')}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap title={l.host}>
        {l.host}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap>
        {l.tag ? t(TAG_LABEL[l.tag] ?? 'Link') : t('Added')}
      </Typography>
      <Box title={l.error ?? ''} sx={{ minWidth: 0 }}>
        <StatusBadge tone={STATUS_TONE[l.status]} label={statusLabel(l, type)} />
      </Box>
    </Box>
  );
});

function Pill({ label, value, tone }: { label: string; value: number | string; tone?: StatusTone }) {
  return (
    <Box
      component="span"
      sx={(th) => ({
        display: 'inline-flex',
        gap: 1.5,
        alignItems: 'baseline',
        px: 2.5,
        py: 0.75,
        borderRadius: 999,
        fontSize: 12,
        bgcolor: tone ? th.vars.palette.status[tone].bg : th.vars.palette.background.muted,
        color: tone ? th.vars.palette.status[tone].fg : th.vars.palette.text.secondary
      })}
    >
      {label}
      <Box component="b" sx={{ fontWeight: 700, color: tone ? 'inherit' : 'text.primary' }}>
        {value}
      </Box>
    </Box>
  );
}

export function LinkGrabberPage() {
  const [siteOpen, setSiteOpen] = useState(false);
  const all = useGrabber((s) => s.links);
  const prefs = useGrabber((s) => s.prefs);
  const scanning = useGrabber((s) => s.scanning);
  const scanned = useGrabber((s) => s.scanned);
  const checkTotal = useGrabber((s) => s.checkTotal);
  const checkDone = useGrabber((s) => s.checkDone);
  const busy = useGrabber(isBusy);
  const settings = useApp((s) => s.settings);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [hiddenHosts, setHiddenHosts] = useState<Set<string>>(new Set());
  const [hiddenExts, setHiddenExts] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [dir, setDir] = useState(settings?.downloadDir ?? '');
  const [paused, setPaused] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!dir && settings?.downloadDir) setDir(settings.downloadDir);
  }, [settings?.downloadDir]); // eslint-disable-line react-hooks/exhaustive-deps

  const hiddenTypes = useMemo(() => new Set(prefs.hiddenTypes), [prefs.hiddenTypes]);
  const typed = useMemo(() => all.map((l) => ({ l, type: fileType(l.name, l.url), ext: extOf(l.name) })), [all]);

  const visible = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return typed
      .filter(
        ({ l, type, ext }) =>
          (prefs.showOffline || l.status !== 'offline') &&
          !hiddenTypes.has(type) &&
          !hiddenExts.has(ext) &&
          !hiddenHosts.has(l.host) &&
          (!prefs.sameSite || !l.page || hostOf(l.page) === l.host) &&
          (!q || l.name.toLowerCase().includes(q) || l.url.toLowerCase().includes(q) || l.pkg.toLowerCase().includes(q) || (l.text ?? '').toLowerCase().includes(q))
      )
      .map((x) => x.l);
  }, [typed, prefs.showOffline, prefs.sameSite, hiddenTypes, hiddenExts, hiddenHosts, deferredSearch]);

  const packages = useMemo<Pkg[]>(() => {
    const map = new Map<string, GrabLink[]>();
    for (const l of visible) {
      const list = map.get(l.pkg);
      if (list) list.push(l);
      else map.set(l.pkg, [l]);
    }
    return [...map.entries()].map(([name, links]) => ({
      name,
      links,
      size: links.reduce((a, l) => a + (l.size ?? 0), 0),
      unknownSize: links.some((l) => l.size == null),
      online: links.filter((l) => l.status === 'online').length,
      offline: links.filter((l) => l.status === 'offline').length,
      checking: links.some((l) => l.status === 'checking'),
      hosts: [...new Set(links.map((l) => l.host))]
    }));
  }, [visible]);

  const { typeCounts, extCounts, hostCounts } = useMemo(() => {
    const count = <K,>(key: (x: (typeof typed)[number]) => K) => {
      const c = new Map<K, number>();
      for (const x of typed) c.set(key(x), (c.get(key(x)) ?? 0) + 1);
      return c;
    };
    const sorted = <K,>(m: Map<K, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    return {
      typeCounts: count((x) => x.type),
      extCounts: sorted(count((x) => x.ext)).filter(([e]) => e),
      hostCounts: sorted(count((x) => x.l.host))
    };
  }, [typed]);

  const stats = useMemo(() => {
    let size = 0;
    let online = 0;
    let offline = 0;
    let unknown = 0;
    let checking = 0;
    const pkgs = new Set<string>();
    const hosts = new Set<string>();
    for (const l of all) {
      size += l.size ?? 0;
      pkgs.add(l.pkg);
      hosts.add(l.host);
      if (l.status === 'online') online++;
      else if (l.status === 'offline') offline++;
      else if (l.status === 'unknown') unknown++;
      else checking++;
    }
    return { packages: pkgs.size, links: all.length, shown: visible.length, bytes: size, hosts: hosts.size, online, offline, unknown, checking };
  }, [all, visible.length]);

  const activeFilters = hiddenTypes.size + hiddenExts.size + hiddenHosts.size + (prefs.showOffline ? 0 : 1) + (prefs.sameSite ? 1 : 0);
  const chosen = useMemo(() => visible.filter((l) => selected.has(l.id)), [visible, selected]);
  const startable = useMemo(() => (chosen.length ? chosen : visible).filter((l) => l.status !== 'offline' && l.status !== 'checking'), [chosen, visible]);

  const resetFilters = () => {
    setHiddenExts(new Set());
    setHiddenHosts(new Set());
    setPrefs({ hiddenTypes: [], showOffline: true, sameSite: false });
  };

  const selectPackage = useCallback((links: GrabLink[], on: boolean) => {
    setSelected((cur) => {
      const next = new Set(cur);
      for (const l of links) {
        if (on) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });
  }, []);
  const toggleLink = useCallback((id: number) => setSelected((cur) => flip(cur, id)), []);
  const togglePackage = useCallback((name: string) => setCollapsed((cur) => flip(cur, name)), []);

  // Flat row list for the virtual scroller.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const p of packages) {
      const open = !collapsed.has(p.name);
      out.push({ kind: 'pkg', key: 'p:' + p.name, pkg: p, open });
      if (open) for (const l of p.links) out.push({ kind: 'link', key: 'l:' + l.id, link: l });
    }
    return out;
  }, [packages, collapsed]);

  const { offsets, totalHeight } = useMemo(() => {
    const o = new Array<number>(rows.length);
    let y = 0;
    for (let i = 0; i < rows.length; i++) {
      o[i] = y;
      y += rows[i].kind === 'pkg' ? PKG_H : LINK_H;
    }
    return { offsets: o, totalHeight: y };
  }, [rows]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight));
    ro.observe(el);
    setViewH(el.clientHeight);
    return () => ro.disconnect();
  }, [rows.length === 0]);

  let first = 0;
  {
    let lo = 0;
    let hi = rows.length;
    const target = Math.max(0, scrollTop - 8 * LINK_H);
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid] + (rows[mid].kind === 'pkg' ? PKG_H : LINK_H) <= target) lo = mid + 1;
      else hi = mid;
    }
    first = lo;
  }
  let last = first;
  while (last < rows.length && offsets[last] < scrollTop + viewH + 8 * LINK_H) last++;

  async function browse() {
    const res = await openDialog({ directory: true, defaultPath: dir || undefined }).catch(() => null);
    if (typeof res === 'string') setDir(res);
  }

  async function start() {
    if (!startable.length || starting) return;
    setStarting(true);
    const n = await startLinks(startable.map((l) => l.id), dir || null, paused);
    setStarting(false);
    setSelected(new Set());
    if (n) toast('success', t('{count} downloads added', { count: n }));
  }

  function removeChosen() {
    removeLinks(chosen.map((l) => l.id));
    setSelected(new Set());
  }

  const pct = checkTotal ? Math.min(100, (checkDone / checkTotal) * 100) : 0;

  return (
    <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 6, pt: 5, pb: 4, flexWrap: 'wrap', rowGap: 3 }}>
        <Typography variant="h4" component="h1" sx={{ mr: 3 }}>
          {t('Link grabber')}
        </Typography>
        <TextField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('Search by file name…')}
          sx={{ flex: 1, minWidth: 200, maxWidth: 420 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search size={15} />
                </InputAdornment>
              )
            },
            htmlInput: { 'aria-label': t('Search by file name…') }
          }}
        />
        <Box sx={{ flex: 1 }} />
        <Button variant="outlined" startIcon={<Globe size={16} />} onClick={() => setSiteOpen(true)}>
          {t('Site grabber')}
        </Button>
        <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => setAddOpen(true)}>
          {t('Add new links')}
        </Button>
        <Tooltip title={t('Check again')}>
          <span>
            <IconButton aria-label={t('Check again')} disabled={!all.length} onClick={() => recheck(chosen.length ? chosen.map((l) => l.id) : undefined)}>
              <RefreshCw size={16} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('Remove offline links')}>
          <span>
            <IconButton aria-label={t('Remove offline links')} disabled={!stats.offline} onClick={() => removeLinks(all.filter((l) => l.status === 'offline').map((l) => l.id))}>
              <AlertTriangle size={16} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={chosen.length ? t('Remove selected') : t('Clear the list')}>
          <span>
            <IconButton
              aria-label={chosen.length ? t('Remove selected') : t('Clear the list')}
              disabled={!all.length}
              onClick={() => (chosen.length ? removeChosen() : removeLinks(all.map((l) => l.id)))}
            >
              <Trash2 size={16} />
            </IconButton>
          </span>
        </Tooltip>
      </Flex>

      {busy && (
        <Flex spacing={1.5} sx={(th) => ({ px: 6, py: 2.5, borderTop: `1px solid ${th.vars.palette.line.main}`, bgcolor: th.vars.palette.background.muted })}>
          <Flex direction="row" alignItems="center" spacing={3}>
            <Typography variant="body2">
              {scanning > 0 && t('Scanning pages for links… ({count} left)', { count: scanning })}
              {scanning > 0 && scanned > 0 && ' · ' + t('{count} pages done', { count: scanned })}
              {scanning > 0 && checkTotal > 0 && ' · '}
              {checkTotal > 0 && t('Checking links: {done} of {total}', { done: checkDone, total: checkTotal })}
            </Typography>
            <Box sx={{ flex: 1 }} />
            {checkTotal > 0 && (
              <Typography variant="caption" color="text.secondary" className="tabular-nums">
                {Math.round(pct)}%
              </Typography>
            )}
            <Button size="small" variant="outlined" startIcon={<X size={13} />} onClick={cancel}>
              {t('Cancel')}
            </Button>
          </Flex>
          <LinearProgress color="brand" variant={checkTotal ? 'determinate' : 'indeterminate'} value={pct} sx={{ height: 4, borderRadius: 2 }} />
        </Flex>
      )}

      <Box sx={(th) => ({ ...rowSx(th, 32), borderTop: `1px solid ${th.vars.palette.line.main}`, flexShrink: 0, color: th.vars.palette.text.secondary, fontSize: 12, fontWeight: 600 })}>
        <span />
        <span>{t('Name')}</span>
        <Box component="span" sx={{ textAlign: 'end', pr: 3 }}>
          {t('Size')}
        </Box>
        <span>{t('Hoster')}</span>
        <span>{t('Found in')}</span>
        <span>{t('Availability')}</span>
      </Box>

      <Box ref={scrollRef} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative' }}>
        {rows.length ? (
          <Box sx={{ height: totalHeight, position: 'relative' }}>
            <Box sx={{ position: 'absolute', top: offsets[first] ?? 0, left: 0, right: 0 }}>
              {rows.slice(first, last).map((r) =>
                r.kind === 'pkg' ? (
                  <PackageRow key={r.key} pkg={r.pkg} open={r.open} allOn={r.pkg.links.every((l) => selected.has(l.id))} onSelect={selectPackage} onToggle={togglePackage} />
                ) : (
                  <LinkRow key={r.key} link={r.link} selected={selected.has(r.link.id)} onToggle={toggleLink} />
                )
              )}
            </Box>
          </Box>
        ) : (
          <EmptyState
            icon={Link2}
            title={all.length ? t('No links match the filters') : t('Collect links before downloading')}
            body={t('Paste links or a web page address. Pages are scanned and every file they link to is listed, grouped into packages. Each link is checked, so you see its size and whether it is still online.')}
            action={
              all.length && activeFilters ? (
                <Button variant="outlined" onClick={resetFilters}>
                  {t('Show everything')}
                </Button>
              ) : !all.length ? (
                <Button variant="contained" startIcon={<Plus size={16} />} onClick={() => setAddOpen(true)}>
                  {t('Add new links')}
                </Button>
              ) : undefined
            }
          />
        )}
      </Box>

      <Box sx={(th) => ({ borderTop: `1px solid ${th.vars.palette.line.main}`, flexShrink: 0 })}>
        <Box
          component="button"
          type="button"
          onClick={() => setPrefs({ optionsOpen: !prefs.optionsOpen })}
          sx={(th) => ({
            width: '100%',
            px: 6,
            height: 40,
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            border: 0,
            bgcolor: 'transparent',
            color: th.vars.palette.text.secondary,
            font: 'inherit',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            '&:hover': { bgcolor: th.vars.palette.action.hover, color: th.vars.palette.text.primary }
          })}
        >
          <Filter size={14} />
          {t('Filters & options')}
          {activeFilters > 0 && (
            <Box component="span" sx={(th) => ({ fontSize: 11, px: 2, borderRadius: 999, bgcolor: th.vars.palette.brand.light, color: th.vars.palette.brand.dark })}>
              {t('{count} hidden', { count: activeFilters })}
            </Box>
          )}
          <Box sx={{ flex: 1 }} />
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 400 }}>
            {t('{shown} of {total} links shown', { shown: stats.shown, total: stats.links })}
          </Typography>
          {prefs.optionsOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </Box>
        {prefs.optionsOpen && (
          <FiltersPanel
            prefs={prefs}
            typeCounts={typeCounts}
            extCounts={extCounts}
            hostCounts={hostCounts}
            hiddenTypes={hiddenTypes}
            hiddenExts={hiddenExts}
            hiddenHosts={hiddenHosts}
            activeFilters={activeFilters}
            onToggleType={(type) => setPrefs({ hiddenTypes: [...flip(hiddenTypes, type)] })}
            onToggleExt={(e) => setHiddenExts((c) => flip(c, e))}
            onToggleHost={(h) => setHiddenHosts((c) => flip(c, h))}
            onResetFilters={resetFilters}
          />
        )}
      </Box>

      <Flex direction="row" spacing={2} sx={(th) => ({ borderTop: `1px solid ${th.vars.palette.line.main}`, px: 6, py: 2.5, flexWrap: 'wrap', rowGap: 1.5, flexShrink: 0 })}>
        <Pill label={t('Packages')} value={stats.packages} />
        <Pill label={t('Links')} value={stats.links} />
        <Pill label={t('Total size')} value={bytes(stats.bytes)} />
        <Pill label={t('Hosters')} value={stats.hosts} />
        <Pill label={t('Online')} value={stats.online} tone="success" />
        <Pill label={t('Offline')} value={stats.offline} tone="danger" />
        <Pill label={t('Unknown')} value={stats.unknown} tone="pending" />
        {stats.checking > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>
            {t('Checking…')} {stats.checking}
          </Typography>
        )}
      </Flex>

      <Flex direction="row" alignItems="center" spacing={3} sx={(th) => ({ borderTop: `1px solid ${th.vars.palette.line.main}`, px: 6, py: 3, flexShrink: 0 })}>
        <Typography variant="body2" color="text.secondary" noWrap sx={{ flexShrink: 0 }}>
          {t('Save to')}
        </Typography>
        <TextField value={dir} onChange={(e) => setDir(e.target.value)} sx={{ flex: 1, minWidth: 0 }} />
        <Button variant="outlined" onClick={browse} aria-label={t('Browse')} sx={{ minWidth: 0, px: 3 }}>
          <FolderOpen size={16} />
        </Button>
        <FormControlLabel
          control={<Checkbox size="small" checked={paused} onChange={(e) => setPaused(e.target.checked)} />}
          label={<Typography variant="body2" color="text.secondary">{t('Add paused')}</Typography>}
          sx={{ mr: 0, flexShrink: 0, whiteSpace: 'nowrap' }}
        />
        <Button variant="contained" startIcon={<Download size={16} />} disabled={!startable.length || starting} onClick={start} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
          {starting ? '…' : chosen.length ? t('Start selected ({count})', { count: startable.length }) : t('Start all downloads')}
        </Button>
      </Flex>

      <AddLinksDialog dir={dir} onDir={setDir} />
      <SiteGrabberDialog open={siteOpen} onClose={() => setSiteOpen(false)} />
    </Box>
  );
}
