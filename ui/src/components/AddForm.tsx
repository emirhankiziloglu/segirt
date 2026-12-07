import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Collapse,
  FormControlLabel,
  IconButton,
  Link,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Tab,
  Tabs,
  TextField,
  Typography
} from '@mui/material';
import { AlertTriangle, Archive, FileText, Film, FolderOpen, Link2, Magnet, ShieldCheck, X } from 'lucide-react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { Theme } from '@mui/material';
import type { AddRequest, ArchiveEntry, Category, Duplicate, MediaInfo, ProbeInfo, TorrentPreview } from '../types';
import { api, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, duration, extension, hostOf } from '../lib/format';
import { CATEGORIES, PROGRAM_FILE, categoryInfo } from '../lib/model';
import { patchSettings, selectDownload, toast, useApp } from '../lib/store';
import { Field } from './common';
import { Flex } from './Flex';
import { ArchiveBrowser, type ArchiveChoice } from './add/ArchiveBrowser';
import { addCheckedFull } from './add/addChecked';
import { DuplicateActions, DuplicateText, duplicateTitle } from './add/DuplicateAlert';
import { type AddMode, archiveSets, detectMode, linksFromText } from './add/links';
import { CONTAINERS, QUALITIES } from './add/qualities';

type When = 'now' | 'later' | 'paused';

const ARCHIVE_NAME = /\.(zip|zipx|jar|war|ear|apk|apks|xapk|aab|ipa|xpi|crx|whl|nupkg|vsix|appx|msix|docx|xlsx|pptx|odt|ods|odp|epub|cbz|iso|img|udf|tar|7z|cb7|rar|cbr)($|[?#])/i;
const ARCHIVE_TYPE = /zip|iso9660|x-iso|x-tar|x-7z|x-rar|vnd\.rar|java-archive|android\.package|epub|openxmlformats|opendocument/i;
const GIB = 1024 ** 3;

export function guessCategory(name: string, overrides: Record<string, string[]>): string {
  const ext = extension(name);
  for (const [k, list] of Object.entries(overrides)) if (list.includes(ext)) return k;
  const hit = CATEGORIES.find((c) => c.defaults.includes(ext) && !overrides[c.key]);
  return hit?.key ?? 'other';
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

export function AddForm({
  initial,
  onDone,
  onCancel,
  autoFocus = true,
  windowed = false
}: {
  initial?: AddRequest | null;
  onDone: (id: string | null, count: number) => void;
  onCancel: () => void;
  autoFocus?: boolean;
  /** Inside the separate browser hand-off window: there is no list to show an existing item in. */
  windowed?: boolean;
}) {
  const settings = useApp((s) => s.settings);
  const extra = initial ?? ({} as Partial<AddRequest>);

  const [mode, setMode] = useState<AddMode>(() => (initial?.torrentFile ? 'torrent' : detectMode(initial?.url ?? '', initial?.kind)));
  const [url, setUrl] = useState(initial?.torrentFile ? '' : initial?.url ?? '');
  const [filename, setFilename] = useState(initial?.filename ?? '');
  const [dir, setDir] = useState<string>(initial?.dir || (settings?.rememberDir ? settings.rememberedDir : '') || '');
  const [rememberDir, setRememberDir] = useState(!!settings?.rememberDir);
  const [referrer, setReferrer] = useState(initial?.referrer ?? '');
  const [category, setCategory] = useState('');
  const [queue, setQueue] = useState('main');
  const [when, setWhen] = useState<When>(initial?.startPaused ? 'paused' : 'now');
  const [threads, setThreads] = useState<string>(initial?.threads ? String(initial.threads) : '');
  const [speedLimit, setSpeedLimit] = useState('0');
  const [sha256, setSha256] = useState(initial?.sha256 ?? '');
  const [shaSource, setShaSource] = useState<string | null>(null);
  const [mirrorsText, setMirrorsText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [useLogin, setUseLogin] = useState(false);
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [rememberLogin, setRememberLogin] = useState(true);
  const [more, setMore] = useState(!!settings?.askSha256 || windowed);

  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [probing, setProbing] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [archive, setArchive] = useState<ArchiveChoice>({ listing: null, selected: [], folders: false });

  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [quality, setQuality] = useState(initial?.quality ?? settings?.mediaQuality ?? 'best');
  const [container, setContainer] = useState(settings?.mediaContainer ?? 'mp4-h264');
  const [keepQuality, setKeepQuality] = useState(false);
  const [playlist, setPlaylist] = useState(!!initial?.playlist);

  const [preview, setPreview] = useState<TorrentPreview | null>(null);
  const [torrentFile, setTorrentFile] = useState<string | null>(initial?.torrentFile ?? null);
  const [inspecting, setInspecting] = useState(false);
  const [torrentError, setTorrentError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [trackersText, setTrackersText] = useState((initial?.trackers ?? []).join('\n'));

  const [free, setFree] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{ d: Duplicate; resolve: (ok: boolean) => void } | null>(null);

  const autoName = useRef(initial?.filename ?? '');
  const autoSha = useRef(initial?.sha256 ?? '');
  const probeTicket = useRef(0);

  const links = useMemo(() => (mode === 'link' ? linksFromText(url) : []), [url, mode]);
  const single = mode === 'link' && links.length === 1 ? links[0] : null;
  // Split archives among the pasted links (Game.part1.rar … part8.rar): shown as one set each and
  // extracted once every part is in.
  const sets = useMemo(() => (links.length > 1 ? archiveSets(links) : []), [links]);
  const [extractSets, setExtractSets] = useState(true);
  const trimmed = url.trim();

  // ---- link probe -------------------------------------------------------------------------------------------

  const fetchMedia = useCallback(
    async (u: string) => {
      if (!u) return;
      setMediaLoading(true);
      setMediaError(null);
      try {
        const info = extra.stream ? await api.mediaProbe(u, extra.cookies, extra.referrer, extra.userAgent) : await api.mediaProbe(u, extra.cookies);
        setMedia(info);
        if (info.isPlaylist) setPlaylist(true);
      } catch (e) {
        setMediaError(errorText(e));
        setMedia(null);
      } finally {
        setMediaLoading(false);
      }
    },
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    setProbe(null);
    setError(null);
    if (!single || !/^https?:/i.test(single)) return;
    const my = ++probeTicket.current;
    setProbing(true);
    const timer = setTimeout(async () => {
      try {
        const p = await api.probeUrl(single, referrer.trim() || extra.referrer || null, extra.cookies);
        if (my !== probeTicket.current) return;
        setProbe(p);
        if (p.error) setError(p.error);
        if (p.filename) setFilename((f) => (f ? f : ((autoName.current = p.filename ?? ''), p.filename ?? '')));
        if (p.sha256) {
          setSha256((s) => (s ? s : ((autoSha.current = p.sha256 ?? ''), p.sha256 ?? '')));
          setShaSource(p.sha256Source);
        }
        if (p.kind === 'media') {
          setMode('media');
          setUrl(single);
          fetchMedia(single);
        }
      } catch {
        if (my === probeTicket.current) setProbe(null);
      } finally {
        if (my === probeTicket.current) setProbing(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [single]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- torrent --------------------------------------------------------------------------------------------

  const junkPatterns = useMemo(
    () => (settings?.torrentSkipEnabled ? (settings.torrentSkipPatterns ?? '').split(/[,;\n]+/).map((x) => x.trim().toLowerCase()).filter(Boolean) : []),
    [settings?.torrentSkipEnabled, settings?.torrentSkipPatterns]
  );
  const isJunk = useCallback(
    (name: string) => {
      const n = name.toLowerCase();
      const base = n.split(/[\\/]/).pop() ?? n;
      return junkPatterns.some((p) => (p.startsWith('.') ? base.endsWith(p) : base.includes(p)));
    },
    [junkPatterns]
  );

  const inspectTorrent = useCallback(
    async (source: string, file: string | null) => {
      if (!file && !source) return;
      setInspecting(true);
      setTorrentError(null);
      setPreview(null);
      try {
        const p = await api.torrentInspect(source, file);
        setPreview(p);
        const skip = settings?.skipTorrentPrograms !== false;
        setPicked(new Set(p.files.map((_, i) => i).filter((i) => !(skip && PROGRAM_FILE.test(p.files[i].name)) && !isJunk(p.files[i].name))));
      } catch (e) {
        setTorrentError(errorText(e));
      } finally {
        setInspecting(false);
      }
    },
    [settings?.skipTorrentPrograms, isJunk]
  );

  useEffect(() => {
    if (torrentFile) inspectTorrent('', torrentFile);
    else if (url.trim() && mode === 'media') fetchMedia(url.trim());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function chooseTorrent() {
    const res = await openDialog({ filters: [{ name: 'Torrent', extensions: ['torrent'] }] }).catch(() => null);
    if (typeof res === 'string') {
      setTorrentFile(res);
      setUrl('');
      inspectTorrent('', res);
    }
  }

  async function addPublicTrackers() {
    try {
      const list = await api.publicTrackers();
      const current = new Set(lines(trackersText));
      list.forEach((x) => current.add(x));
      setTrackersText([...current].join('\n'));
    } catch (e) {
      toast('error', errorText(e));
    }
  }

  const programsInTorrent = preview ? preview.files.filter((f) => PROGRAM_FILE.test(f.name)).length : 0;
  const junkInTorrent = preview && junkPatterns.length ? preview.files.filter((f) => isJunk(f.name)).length : 0;
  const pickedSize = preview ? preview.files.filter((_, i) => picked.has(i)).reduce((a, f) => a + f.length, 0) : 0;

  // ---- media qualities --------------------------------------------------------------------------------------

  const topHeight = media?.heights.length ? Math.max(...media.heights) : 0;
  const audioOnly = settings?.siteOptions !== false && media?.audioOnly === true;
  const qualities = useMemo(
    () =>
      audioOnly
        ? QUALITIES.filter((q) => q.id.startsWith('audio'))
        : settings?.mediaAvailableQualities !== false && topHeight
          ? QUALITIES.filter((q) => !/^\d+$/.test(q.id) || Number(q.id) <= topHeight)
          : QUALITIES,
    [audioOnly, settings?.mediaAvailableQualities, topHeight]
  );
  useEffect(() => {
    if (audioOnly && !quality.startsWith('audio')) setQuality('audio-mp3');
    else if (/^\d+$/.test(quality) && !qualities.some((q) => q.id === quality)) setQuality('best');
  }, [audioOnly, qualities, quality]);

  // ---- derived ----------------------------------------------------------------------------------------------

  const savedLogin = useMemo(() => {
    try {
      const h = new URL((single ?? '').trim()).hostname.toLowerCase().replace(/^www\./, '');
      return (settings?.siteLogins ?? []).find((l) => l.enabled && (h === l.host || (l.subdomains && h.endsWith('.' + l.host)))) ?? null;
    } catch {
      return null;
    }
  }, [single, settings?.siteLogins]);

  const canBrowse =
    !!probe && probe.resumable && !!probe.total && !probe.service && (ARCHIVE_NAME.test(probe.filename ?? '') || ARCHIVE_NAME.test(single ?? '') || ARCHIVE_TYPE.test(probe.contentType ?? ''));

  const shaInvalid = sha256.trim() !== '' && !/^[0-9a-fA-F]{64}$/.test(sha256.trim().split(/\s+/)[0]);
  const canSubmit =
    !busy &&
    !shaInvalid &&
    (mode === 'torrent' ? !!(torrentFile || trimmed) && (!preview || picked.size > 0) : mode === 'media' ? !!trimmed : links.length > 0) &&
    !(mode === 'link' && browsing && (!archive.listing || !archive.selected.length));

  const guessed = filename ? guessCategory(filename, settings?.categoryExtensions ?? {}) : null;
  const catLabel = guessed ? t(CATEGORIES.find((c) => c.key === guessed)?.label ?? 'Other') : null;
  const placeholderDir =
    mode === 'torrent' && settings?.torrentDir ? settings.torrentDir : catLabel ? t('Automatic ({category})', { category: catLabel }) : settings?.downloadDir ? t('Automatic by category') : t('Default download folder');

  // ---- disk space -------------------------------------------------------------------------------------------

  const needed = mode === 'torrent' ? pickedSize : mode === 'media' ? media?.filesize ?? 0 : single ? probe?.total ?? 0 : 0;
  useEffect(() => {
    if (!needed) return setFree(null);
    let live = true;
    const timer = setTimeout(() => {
      api
        .diskSpace((dir.trim() || (mode === 'torrent' ? settings?.torrentDir : '') || settings?.downloadDir) || null)
        .then((d) => live && setFree(d.free))
        .catch(() => live && setFree(null));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [needed, dir, mode, settings?.downloadDir, settings?.torrentDir]);
  const minLeft = (settings?.minFreeGb ?? 0) * GIB;
  const diskWarning = free !== null && needed ? (needed > free ? t('Not enough free space on the disk: {free} free, {size} needed.', { free: bytes(free), size: bytes(needed) }) : minLeft && free - needed < minLeft ? t('Less than {gb} GB would be left on the disk.', { gb: settings?.minFreeGb ?? 0 }) : null) : null;

  // ---- handlers ---------------------------------------------------------------------------------------------

  function onUrlChange(v: string) {
    setUrl(v);
    if (filename === autoName.current) setFilename('');
    if (sha256 === autoSha.current) {
      setSha256('');
      setShaSource(null);
    }
    autoName.current = '';
    autoSha.current = '';
    setBrowsing(false);
    const words = v.trim().split(/\s+/).filter(Boolean);
    if (!torrentFile && words.length <= 1) {
      const m = detectMode(v);
      if (m !== mode) setMode(m);
    }
  }

  async function pickFolder() {
    const picked = await openDialog({ directory: true, defaultPath: dir || settings?.downloadDir || undefined }).catch(() => null);
    if (typeof picked === 'string') setDir(picked);
  }

  const askDuplicate = (d: Duplicate) => new Promise<boolean>((resolve) => setDuplicate({ d, resolve }));

  async function keepChoices() {
    const s = settings;
    if (!s) return;
    const patch: Partial<typeof s> = {};
    const folder = dir.trim();
    if (rememberDir) {
      if (!s.rememberDir || (folder && folder !== s.rememberedDir)) Object.assign(patch, { rememberDir: true, rememberedDir: folder || s.rememberedDir });
    } else if (s.rememberDir) Object.assign(patch, { rememberDir: false, rememberedDir: '' });
    if (mode === 'media' && keepQuality && (quality !== s.mediaQuality || container !== s.mediaContainer)) Object.assign(patch, { mediaQuality: quality, mediaContainer: container });
    if (Object.keys(patch).length) await patchSettings(patch);
  }

  async function addFromArchive(base: AddRequest) {
    const listing = archive.listing!;
    let first: string | null = null;
    let added = 0;
    for (const entry of archive.selected as ArchiveEntry[]) {
      const id = await addCheckedFull(
        { ...base, kind: 'http', filename: null, sha256: null, mirrors: [], total: entry.size, archive: { format: listing.format, archiveSize: listing.size, entry }, archiveFolders: archive.folders },
        askDuplicate
      );
      setDuplicate(null);
      if (id) {
        first ??= id;
        added++;
      }
    }
    return { id: first, added };
  }

  async function submit(whenNow: When = when) {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const manyLinks = mode === 'link' && links.length > 1;
    const base: AddRequest = {
      ...extra,
      queue: queue !== 'main' && settings?.queues?.some((q) => q.id === queue) ? queue : null,
      url: trimmed,
      dir: dir.trim() || (mode === 'torrent' ? settings?.torrentDir || null : null),
      referrer: referrer.trim() || extra.referrer || null,
      startPaused: whenNow !== 'now',
      later: whenNow === 'later',
      mirrors: mode === 'link' && !manyLinks ? lines(mirrorsText) : [],
      tags: tagsText.split(',').map((x) => x.trim()).filter(Boolean),
      loginUser: useLogin && mode !== 'torrent' ? loginUser.trim() || null : null,
      loginPassword: useLogin && mode !== 'torrent' ? loginPass : null,
      rememberLogin: useLogin && rememberLogin,
      speedLimit: Number(speedLimit) || 0,
      threads: Number(threads) || null
    };
    let last: string | null = null;
    let added = 0;
    try {
      if (mode === 'link' && browsing && archive.listing) {
        const r = await addFromArchive(base);
        last = r.id;
        added = r.added;
      } else if (mode === 'link') {
        for (const link of links) {
          const magnet = link.toLowerCase().startsWith('magnet:');
          const req: AddRequest = {
            ...base,
            url: link,
            kind: magnet ? 'torrent' : manyLinks ? 'auto' : 'http',
            filename: !manyLinks && filename.trim() ? filename.trim() : null,
            sha256: !manyLinks && sha256.trim() ? sha256.trim() : null,
            ...(extractSets && sets.some((s) => s.links.includes(link)) ? { autoExtract: true } : {})
          };
          const id = await addCheckedFull(req, askDuplicate);
          setDuplicate(null);
          if (id) {
            last = id;
            added++;
          }
        }
      } else {
        const req: AddRequest =
          mode === 'media'
            ? { ...base, kind: 'media', quality, container: quality.startsWith('audio') ? null : container, playlist, pageTitle: media?.title ?? extra.pageTitle ?? null, thumbnail: media?.thumbnail ?? extra.thumbnail ?? null }
            : {
                ...base,
                kind: 'torrent',
                torrentFile,
                infoHash: preview?.infoHash ?? null,
                pageTitle: preview?.name ?? null,
                total: preview ? pickedSize : null,
                onlyFiles: preview && picked.size < preview.files.length ? [...picked] : null,
                trackers: lines(trackersText)
              };
        const id = await addCheckedFull(req, askDuplicate);
        setDuplicate(null);
        if (id) {
          last = id;
          added = 1;
        }
      }
      if (added) {
        if (category && last) await api.setDownloadCategory([last], category).catch(() => {});
        await keepChoices();
      }
    } finally {
      setBusy(false);
    }
    if (added) onDone(last, added);
  }

  const size = probe?.total ? bytes(probe.total) : null;
  const catOptions = [...CATEGORIES.map((c) => ({ key: c.key as string, label: t(c.label) })), ...(settings?.customCategories ?? []).map((c) => ({ key: `custom:${c.name}`, label: c.name }))];
  const cookieCount = initial?.cookies?.length ?? 0;
  const CatIcon = categoryInfo(((guessed && CATEGORIES.some((c) => c.key === guessed) ? guessed : 'other') as Category) ?? 'other').icon;

  const urlHelp = mode === 'link' && links.length > 1 ? t('{n} links will be added to the queue.', { n: links.length }) : undefined;
  const primaryLabel = busy ? t('Adding…') : when === 'now' ? t('Download') : when === 'later' ? t('Download later') : t('Add paused');

  /** Programs inside a torrent are a safety warning, so it stays visible without opening the options. */
  const programWarning = programsInTorrent > 0 && (
    <Flex direction="row" spacing={1.5} alignItems="flex-start" sx={(th) => ({ color: th.vars.palette.status.pending.fg })}>
      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
      <Typography variant="caption">
        {settings?.skipTorrentPrograms !== false
          ? t('This torrent contains {count} program files. They were left unticked, because fake videos and games often hide malware in them.', { count: programsInTorrent })
          : t('This torrent contains {count} program files. Fake videos and games often hide malware in them.', { count: programsInTorrent })}
      </Typography>
    </Flex>
  );

  const mutedBox = (th: Theme) => ({ p: 3, borderRadius: '12px', bgcolor: th.vars.palette.background.muted });

  return (
    <Box
      component="form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      {/* ================= first view: link, what it is, where it goes ================= */}
      {(mode !== 'torrent' || !torrentFile) && (
        <Field label={mode === 'torrent' ? t('Magnet link or .torrent URL') : t('Download link')} htmlFor="add-link" help={urlHelp}>
          <TextField
            id="add-link"
            autoFocus={autoFocus}
            fullWidth
            multiline
            minRows={mode === 'link' ? 2 : 1}
            maxRows={6}
            value={url}
            placeholder={mode === 'torrent' ? 'magnet:?xt=urn:btih:…' : mode === 'media' ? 'https://www.youtube.com/watch?v=…' : 'https://example.com/file.zip'}
            onChange={(e) => onUrlChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && canSubmit) {
                e.preventDefault();
                submit();
              }
            }}
            slotProps={{ htmlInput: { spellCheck: false } }}
          />
        </Field>
      )}

      {/* several links: split archives grouped, a missing part pointed out */}
      {mode === 'link' && sets.length > 0 && (
        <Box sx={mutedBox}>
          <Flex spacing={1.5}>
            {sets.map((s) => (
              <Flex key={s.name} direction="row" spacing={2} alignItems="center">
                <Archive size={16} style={{ flexShrink: 0 }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" noWrap title={s.name} sx={{ fontWeight: 600 }}>
                    {s.name}
                  </Typography>
                  <Typography variant="caption" color={s.missing.length ? 'warning.main' : 'text.secondary'} component="div">
                    {s.missing.length
                      ? t('{count} parts · part {parts} is missing from the links', { count: s.links.length, parts: s.missing.slice(0, 5).join(', ') })
                      : t('{count} parts, one archive', { count: s.links.length })}
                  </Typography>
                </Box>
              </Flex>
            ))}
            <FormControlLabel
              control={<Checkbox size="small" checked={extractSets} onChange={(e) => setExtractSets(e.target.checked)} />}
              label={t('Extract when every part is in')}
              sx={{ m: 0 }}
            />
          </Flex>
        </Box>
      )}

      {/* link: file name and size */}
      {mode === 'link' && single && !browsing && (
        <Flex direction="row" spacing={3} alignItems="center">
          <Box sx={(th) => ({ width: 40, height: 40, borderRadius: '10px', bgcolor: th.vars.palette.background.muted, display: 'grid', placeItems: 'center', color: th.vars.palette.primary.main, flexShrink: 0 })}>
            <CatIcon size={20} />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <TextField
              id="add-name"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder={t('From the server')}
              variant="standard"
              fullWidth
              slotProps={{ htmlInput: { 'aria-label': t('File name'), spellCheck: false, style: { fontWeight: 600, fontSize: 15 } } }}
            />
            <Typography variant="body2" color="text.secondary" className="tabular-nums" noWrap sx={{ mt: 0.5 }}>
              {probing ? t('Checking the link…') : [probe ? size ?? t('Size unknown') : null, probe?.service ?? (hostOf(single) || single)].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </Flex>
      )}

      {mode === 'link' && single && browsing && (
        <ArchiveBrowser url={single} referrer={referrer.trim() || extra.referrer || null} cookies={extra.cookies ?? []} onChange={setArchive} onClose={() => setBrowsing(false)} />
      )}

      {/* media */}
      {mode === 'media' && (
        <>
          {mediaError && (
            <Alert severity="warning" variant="outlined" sx={{ whiteSpace: 'pre-wrap' }}>
              {mediaError}
            </Alert>
          )}
          {media ? (
            <Flex direction="row" spacing={3} sx={mutedBox}>
              {media.thumbnail && <Box component="img" src={media.thumbnail} alt="" sx={{ width: 120, height: 68, borderRadius: '8px', objectFit: 'cover', flexShrink: 0 }} />}
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" noWrap title={media.title}>
                  {media.title}
                </Typography>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {[media.site, media.uploader, media.duration ? duration(media.duration) : null, media.isPlaylist ? t('{n} items', { n: media.entries ?? '?' }) : null].filter(Boolean).join(' · ')}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {[t(QUALITIES.find((q) => q.id === quality)?.label ?? 'Best'), quality.startsWith('audio') ? null : CONTAINERS.find((c) => c.id === container)?.label].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
            </Flex>
          ) : (
            <Flex direction="row" spacing={2} alignItems="center" sx={mutedBox}>
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                {mediaLoading ? t('Asking yt-dlp… (the first run downloads yt-dlp from GitHub)') : t('Video or audio')}
              </Typography>
              <Button size="small" variant="outlined" disabled={mediaLoading || !trimmed} onClick={() => fetchMedia(trimmed)} sx={{ flexShrink: 0 }}>
                {mediaLoading ? '…' : t('Fetch info')}
              </Button>
            </Flex>
          )}
        </>
      )}

      {/* torrent */}
      {mode === 'torrent' && (
        <>
          {torrentFile && (
            <Flex direction="row" spacing={2} alignItems="center">
              <FileText size={16} style={{ flexShrink: 0 }} />
              <Typography variant="body2" noWrap title={torrentFile} sx={{ flex: 1 }}>
                {torrentFile}
              </Typography>
              <IconButton
                size="small"
                aria-label={t('Clear')}
                onClick={() => {
                  setTorrentFile(null);
                  setPreview(null);
                }}
              >
                <X size={14} />
              </IconButton>
            </Flex>
          )}
          {torrentError && (
            <Alert severity="warning" variant="outlined">
              {torrentError}
            </Alert>
          )}
          {preview ? (
            <Flex direction="row" spacing={3} alignItems="center" justifyContent="space-between" sx={mutedBox}>
              <Typography variant="subtitle2" noWrap title={preview.name}>
                {preview.name}
              </Typography>
              <Typography variant="body2" color="text.secondary" className="tabular-nums" sx={{ flexShrink: 0 }}>
                {picked.size}/{preview.files.length} · {bytes(pickedSize)}
                {preview.private ? ` · ${t('private')}` : ''}
              </Typography>
            </Flex>
          ) : (
            (inspecting || (!torrentFile && trimmed)) && (
              <Flex direction="row" spacing={2} alignItems="center" sx={mutedBox}>
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                  {inspecting ? t('Fetching metadata from peers… (magnet links can take a moment)') : t('Torrent')}
                </Typography>
                <Button size="small" variant="outlined" disabled={inspecting || !trimmed} onClick={() => inspectTorrent(trimmed, null)} sx={{ flexShrink: 0 }}>
                  {inspecting ? '…' : t('Fetch info')}
                </Button>
              </Flex>
            )
          )}
          {programWarning}
        </>
      )}

      {/* where */}
      <Flex direction="row" alignItems="center" spacing={2} sx={(th) => ({ py: 1.5, pl: 3, pr: 1.5, borderRadius: '12px', bgcolor: th.vars.palette.background.muted })}>
        <FolderOpen size={16} style={{ flexShrink: 0 }} />
        <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap title={dir || placeholderDir}>
          {dir || placeholderDir}
        </Typography>
        <Button size="small" onClick={pickFolder}>
          {t('Change')}
        </Button>
      </Flex>

      {diskWarning && (
        <Alert severity="warning" variant="outlined" icon={<AlertTriangle size={16} />}>
          {diskWarning}
        </Alert>
      )}

      {duplicate && (
        <Alert
          severity="warning"
          action={
            <DuplicateActions
              d={duplicate.d}
              onSkip={() => duplicate.resolve(false)}
              onAgain={() => duplicate.resolve(true)}
              onShow={
                windowed
                  ? undefined
                  : () => {
                      selectDownload(duplicate.d.id);
                      duplicate.resolve(false);
                      onCancel();
                    }
              }
            />
          }
        >
          <Typography variant="subtitle2">{duplicateTitle(duplicate.d)}</Typography>
          <DuplicateText d={duplicate.d} />
        </Alert>
      )}
      {error && !duplicate && (
        <Alert severity="warning" variant="outlined">
          {error}
        </Alert>
      )}

      {/* ================= everything else ================= */}
      <Collapse in={more} unmountOnExit>
        <Flex spacing={4} id="add-more" sx={(th) => ({ pt: 4, borderTop: `1px solid ${th.vars.palette.line.main}` })}>
          <Tabs value={mode} onChange={(_, v) => setMode(v as AddMode)} aria-label={t('Download kind')} sx={{ minHeight: 40 }}>
            <Tab value="link" icon={<Link2 size={15} />} iconPosition="start" label={t('Link')} sx={{ minHeight: 40 }} />
            <Tab value="media" icon={<Film size={15} />} iconPosition="start" label={t('Media')} sx={{ minHeight: 40 }} />
            <Tab value="torrent" icon={<Magnet size={15} />} iconPosition="start" label={t('Torrent')} sx={{ minHeight: 40 }} />
          </Tabs>
          {mode === 'link' && !single && (
            <Typography variant="caption" color="text.secondary">
              {t('HTTP(S), FTP or magnet. Paste several links on separate lines to add them together. A number range like file[01-20].zip adds every number.')}
            </Typography>
          )}

          {/* media */}
          {mode === 'media' && (
            <>
              <Flex direction="row" spacing={3}>
                <Box sx={{ flex: 1 }}>
                  <Field label={t('Quality')}>
                    <Select value={quality} onChange={(e) => setQuality(e.target.value)}>
                      {qualities.map((q) => {
                        const sz = media?.sizes?.[q.id];
                        return (
                          <MenuItem key={q.id} value={q.id}>
                            {t(q.label)}
                            {q.id === 'best' && topHeight ? ` (${topHeight}p)` : ''}
                            {sz ? ` · ${sz.exact ? '' : '~'}${bytes(sz.size)}` : ''}
                          </MenuItem>
                        );
                      })}
                    </Select>
                  </Field>
                </Box>
                <Box sx={{ flex: 1 }}>
                  <Field label={t('Video format')}>
                    <Select value={container} disabled={quality.startsWith('audio')} onChange={(e) => setContainer(e.target.value)}>
                      {CONTAINERS.map((c) => (
                        <MenuItem key={c.id} value={c.id}>
                          {c.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </Field>
                </Box>
              </Flex>
              {media && media.heights.length > 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ mt: -2 }}>
                  {t('Available qualities: {list}', { list: media.heights.map((h) => h + 'p').join(', ') })}
                </Typography>
              )}
              <Flex>
                <FormControlLabel control={<Checkbox size="small" checked={playlist} onChange={(e) => setPlaylist(e.target.checked)} />} label={t('Download whole playlist')} />
                <FormControlLabel control={<Checkbox size="small" checked={keepQuality} onChange={(e) => setKeepQuality(e.target.checked)} />} label={<Typography variant="body2" color="text.secondary">{t('Use this quality and format for the next videos too')}</Typography>} />
              </Flex>
            </>
          )}

          {/* torrent */}
          {mode === 'torrent' && (
            <>
              <Flex direction="row" spacing={2} alignItems="center">
                <Button variant="outlined" startIcon={<FileText size={15} />} onClick={chooseTorrent} sx={{ flexShrink: 0 }}>
                  {t('Open .torrent file')}
                </Button>
              </Flex>
              {preview && (
                <Box sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '12px', overflow: 'hidden' })}>
                  <Flex direction="row" justifyContent="space-between" spacing={2} sx={(th) => ({ px: 3, py: 2, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
                    <Typography variant="subtitle2" noWrap>
                      {preview.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                      {bytes(pickedSize)} / {bytes(preview.total)}
                    </Typography>
                  </Flex>
                  <Flex direction="row" spacing={1} sx={(th) => ({ px: 2, py: 0.5, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
                    <Button size="small" variant="text" onClick={() => setPicked(new Set(preview.files.map((_, i) => i)))}>
                      {t('Select all')}
                    </Button>
                    <Button size="small" variant="text" onClick={() => setPicked(new Set())}>
                      {t('Select none')}
                    </Button>
                  </Flex>
                  {junkInTorrent > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={(th) => ({ display: 'block', px: 3, py: 1.5, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
                      {t('{count} extra files (samples, .nfo, .txt, …) were left unticked. Settings → Torrent.', { count: junkInTorrent })}
                    </Typography>
                  )}
                  <Box sx={{ maxHeight: 200, overflowY: 'auto' }}>
                    {preview.files.map((f, i) => (
                      <Flex
                        key={i}
                        component="label"
                        direction="row"
                        alignItems="center"
                        spacing={1.5}
                        sx={(th) => ({ px: 2, minHeight: 30, cursor: 'pointer', '&:hover': { bgcolor: th.vars.palette.action.hover } })}
                      >
                        <Checkbox
                          size="small"
                          checked={picked.has(i)}
                          onChange={() =>
                            setPicked((cur) => {
                              const next = new Set(cur);
                              if (next.has(i)) next.delete(i);
                              else next.add(i);
                              return next;
                            })
                          }
                          sx={{ p: 0.5 }}
                        />
                        <Typography variant="body2" noWrap title={f.name} sx={{ flex: 1, ...(PROGRAM_FILE.test(f.name) ? { color: 'warning.main' } : {}) }}>
                          {f.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ flexShrink: 0 }}>
                          {bytes(f.length)}
                        </Typography>
                      </Flex>
                    ))}
                  </Box>
                </Box>
              )}
              <Field
                label={t('Extra trackers (one per line)')}
                help={
                  <Link component="button" type="button" underline="hover" onClick={addPublicTrackers}>
                    + {t('public trackers')}
                  </Link>
                }
              >
                <TextField multiline minRows={2} maxRows={6} value={trackersText} onChange={(e) => setTrackersText(e.target.value)} placeholder="udp://tracker.example.org:1337/announce" slotProps={{ htmlInput: { spellCheck: false } }} />
              </Field>
            </>
          )}

          {/* where, and how */}
          <Field
            label={t('Save to')}
            help={dir ? t('Only this download goes to the chosen folder.') : t('Category folder under {dir}', { dir: settings?.downloadDir ?? '' })}
          >
            <Flex direction="row" spacing={2}>
              <TextField fullWidth value={dir} placeholder={placeholderDir} onChange={(e) => setDir(e.target.value)} />
              <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={pickFolder} sx={{ flexShrink: 0, minWidth: 'max-content' }}>
                {t('Browse')}
              </Button>
            </Flex>
            <FormControlLabel
              sx={{ mt: 1 }}
              control={<Checkbox size="small" checked={rememberDir} onChange={(e) => setRememberDir(e.target.checked)} />}
              label={<Typography variant="body2" color="text.secondary">{t('Remember this folder for the next downloads')}</Typography>}
            />
          </Field>

          <Field label={t('Start')}>
            <RadioGroup row value={when} onChange={(e) => setWhen(e.target.value as When)}>
              <FormControlLabel value="now" control={<Radio size="small" />} label={t('Now')} />
              <FormControlLabel value="later" control={<Radio size="small" />} label={t('With the scheduler')} />
              <FormControlLabel value="paused" control={<Radio size="small" />} label={t('Add paused')} />
            </RadioGroup>
            {when === 'later' && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
                {t('Adds it to the queue without starting; the scheduler starts it (Settings → Scheduler).')}
              </Typography>
            )}
          </Field>

          {(settings?.queues?.length ?? 0) > 0 && (
            <Field label={t('Queue')} help={t('Each queue has its own number of downloads at the same time and its own schedule.')}>
              <Select value={settings?.queues?.some((q) => q.id === queue) ? queue : 'main'} onChange={(e) => setQueue(e.target.value)} inputProps={{ 'aria-label': t('Queue') }}>
                <MenuItem value="main">{t('Main queue')}</MenuItem>
                {settings?.queues?.map((q) => (
                  <MenuItem key={q.id} value={q.id}>
                    {q.name}
                  </MenuItem>
                ))}
              </Select>
            </Field>
          )}

          <Field label={t('Category')} help={t('Automatic picks the category from the file type.')}>
            <Select displayEmpty value={category} onChange={(e) => setCategory(e.target.value)} renderValue={(v) => (v ? catOptions.find((c) => c.key === v)?.label : t('Automatic'))}>
              <MenuItem value="">{t('Automatic')}</MenuItem>
              {catOptions.map((c) => (
                <MenuItem key={c.key} value={c.key}>
                  {c.label}
                </MenuItem>
              ))}
            </Select>
          </Field>

          {mode === 'link' && canBrowse && !browsing && (
            <Box>
              <Button size="small" variant="outlined" startIcon={<Archive size={14} />} onClick={() => setBrowsing(true)}>
                {t('Browse archive contents')}
              </Button>
            </Box>
          )}

          {mode === 'link' && !browsing && (
            <Flex spacing={2}>
              <FormControlLabel control={<Checkbox size="small" checked={useLogin} onChange={(e) => setUseLogin(e.target.checked)} />} label={t('Use authorization')} />
              {savedLogin && !useLogin && (
                <Typography variant="caption" sx={(th) => ({ color: th.vars.palette.status.success.fg })}>
                  {t('A saved login for {site} ({user}) is used automatically.', { site: savedLogin.host, user: savedLogin.user || '—' })}
                </Typography>
              )}
              {useLogin && (
                <>
                  <Flex direction="row" spacing={2}>
                    <TextField fullWidth placeholder={t('User name')} autoComplete="username" value={loginUser} onChange={(e) => setLoginUser(e.target.value)} />
                    <TextField fullWidth type="password" placeholder={t('Password')} autoComplete="current-password" value={loginPass} onChange={(e) => setLoginPass(e.target.value)} />
                  </Flex>
                  <FormControlLabel
                    control={<Checkbox size="small" checked={rememberLogin} onChange={(e) => setRememberLogin(e.target.checked)} />}
                    label={<Typography variant="body2" color="text.secondary">{t('Remember for this site, so its other downloads log in by themselves')}</Typography>}
                  />
                </>
              )}
            </Flex>
          )}

          {mode === 'link' && single && !browsing && (
            <Field
              label={`${t('Expected SHA-256')}${settings?.askSha256 ? '' : ` (${t('optional')})`}`}
              htmlFor="add-sha"
              error={shaInvalid ? t('SHA-256 must be 64 hexadecimal characters.') : null}
              help={shaSource ? `${t('Auto-detected from')} ${shaSource}` : t('64 hex characters — the file is verified automatically when it finishes')}
            >
              <TextField
                id="add-sha"
                value={sha256}
                error={shaInvalid}
                onChange={(e) => setSha256(e.target.value)}
                slotProps={{ input: { startAdornment: <ShieldCheck size={14} style={{ marginRight: 8, flexShrink: 0 }} />, sx: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } } }}
              />
            </Field>
          )}

          {mode === 'link' && single && !browsing && (
            <Field label={t('Mirror links')} help={t('One per line. If the download fails, it continues from the next mirror by itself.')}>
              <TextField multiline minRows={2} maxRows={5} value={mirrorsText} onChange={(e) => setMirrorsText(e.target.value)} placeholder="https://mirror.example.com/file.zip" slotProps={{ htmlInput: { spellCheck: false } }} />
            </Field>
          )}

          {mode !== 'torrent' && (
            <Field label={t('Referrer')} help={cookieCount ? t('{n} cookies from your browser are sent with this download.', { n: cookieCount }) : t('Some sites only serve the file when they see the page it came from.')}>
              <TextField value={referrer} onChange={(e) => setReferrer(e.target.value)} placeholder="https://example.com/page" slotProps={{ htmlInput: { spellCheck: false } }} />
            </Field>
          )}

          <Field label={t('Tags')} help={t('Comma separated, for example work, photos')}>
            <TextField value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
          </Field>

          <Flex direction="row" spacing={3}>
            {mode !== 'torrent' && (
              <Box sx={{ flex: 1 }}>
                <Field label={`${t('Connections')} (1–100)`} help={t('Automatic picks the number from the file size and how the server behaves.')}>
                  <TextField
                    type="number"
                    value={threads}
                    onChange={(e) => setThreads(e.target.value)}
                    placeholder={t('Automatic ({n})', { n: settings?.threads ?? 8 })}
                    slotProps={{ htmlInput: { min: 1, max: 100 } }}
                  />
                </Field>
              </Box>
            )}
            <Box sx={{ flex: 1 }}>
              <Field label={`${t('Speed limit')} — ${t('KB/s (0 = unlimited)')}`}>
                <TextField type="number" disabled={mode === 'torrent'} value={speedLimit} onChange={(e) => setSpeedLimit(e.target.value)} slotProps={{ htmlInput: { min: 0 } }} />
              </Field>
            </Box>
          </Flex>
        </Flex>
      </Collapse>

      <Flex direction="row" alignItems="center" spacing={2} sx={(th) => ({ position: 'sticky', bottom: 0, zIndex: 1, py: 3, mt: -1, bgcolor: th.vars.palette.background.paper })}>
        <Button size="small" variant="text" onClick={() => setMore((m) => !m)} aria-expanded={more} aria-controls="add-more" sx={{ mr: 'auto', px: 1, color: 'text.secondary' }}>
          {t('More options')}
        </Button>
        <Button variant="text" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        {when === 'now' && (
          <Button variant="outlined" disabled={!canSubmit} onClick={() => submit('later')} title={t('Adds it to the queue without starting')}>
            {t('Later')}
          </Button>
        )}
        <Button type="submit" variant="contained" disabled={!canSubmit}>
          {primaryLabel}
        </Button>
      </Flex>
    </Box>
  );
}
