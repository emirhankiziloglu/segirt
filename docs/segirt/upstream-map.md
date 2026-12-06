# Segirt (Multron fork) recon map

All paths are relative to `C:\Users\Emirhan\Documents\segirt-download-manager\segirt`. Read-only; nothing was modified.

Headline findings for the React rewrite:
- There are about 150 Tauri commands, all in `src-tauri/src/commands.rs` and registered at `src-tauri/src/lib.rs:259-406`.
- The same `index.html` is loaded by 4 kinds of webview, chosen by URL hash (`frontend/src/main.ts`). The React app must handle all four:
  - `main` (no hash).
  - `#notice`, the corner toast window with label `notice`.
  - `#ask=<key>`, the add-confirm and progress windows with label `ask-<key>`.
  - `#confirm=<key>`, also with label `ask-<key>`.
- The browser extension talks to the app over HTTP, not native messaging:
  - Address is `http://127.0.0.1:6801/api/*`.
  - Trust is based on the extension's `Origin` header plus a user "pair" approval. There is no token.
  - Native messaging is only used to launch the app.
- The Windows installer is Inno Setup (`installer/windows/multron.iss`), not NSIS or WiX.

---

## 1. Tauri commands (the frontend API contract)

Conventions:
- `R<T>` is `Result<T, String>`. A JS `invoke` rejects with a plain string.
- `Mgr`, `AppHandle` and `WebviewWindow` arguments are injected by Tauri, not sent from JS.
- Rust arg names are snake_case and JS sends camelCase. Examples: `delete_files` becomes `deleteFiles`, `user_agent` becomes `userAgent`, `piece_kib` becomes `pieceKib`, `save_to` becomes `saveTo`, `skip_scan` becomes `skipScan`.
- Struct payloads (`AddRequest`, `Settings`, and so on) use serde `rename_all="camelCase"`.
- The Svelte wrapper that lists every call with its TS type is `frontend/src/lib/api.ts:1-200`. It is the best template to port.

### Bootstrap, stats, window and app
- `get_bootstrap() -> Bootstrap` (`commands.rs:42`). It returns `{settings, downloads, version, platform, arch, dataDir, toolsDir}`, with camelCase keys.
- `get_downloads() -> Vec<DownloadView>`.
- `get_global_stats() -> GlobalStats`.
- `quit_app()`.
- `disk_space(path: Option<String>) -> R<{free, total}>`.
- `appearance_support() -> {materials: string[]}`.
- `apply_appearance(window, theme: String, transparency: bool, material: String, tint: Option<[u8;4]>) -> bool`. It applies the Windows Mica/Acrylic backdrop. JS passes `{theme, transparency, material, tint}`.
- `background_store(path: String) -> R<String>`. It copies a wallpaper into the data dir.
- `background_data(path: String) -> Option<String>`. It returns a data URL.
- `qr_svg(text: String) -> R<String>`.
- `network_adapters() -> Vec<{name, ip}>`.

### Downloads and queue
- `add_download(request: AddRequest) -> R<String>`. It returns the new id.
- `find_duplicate(request: AddRequest) -> Option<Duplicate>`.
- `pause_download(id)`, `resume_download(id) -> R<()>`. `resume_download` also retries a Failed download.
- `remove_download(id: String, delete_files: bool, shred: Option<bool>) -> R<()>`.
- `remove_downloads(ids: Vec<String>, delete_files: bool, shred: Option<bool>) -> R<usize>`.
- `pause_all()`, `resume_all()`, `stop_all()`, `clear_finished()`. `stop_all` is implemented in `manager.rs:1600`.
- `move_in_queue(id: String, to: String) -> R<()>`. `to` is one of `up`, `down`, `top`, `bottom`.
- `set_threads(id: String, threads: u32)`.
- `set_speed_limit(id: String, kib: u64)`.
- `set_expected_hash(id: String, hash: Option<String>)`. It takes a SHA-256.
- `set_download_meta(id: String, tags: Vec<String>, note: String)`.
- `set_download_category(ids: Vec<String>, category: Option<String>)`. The category is a built-in key or `custom:<name>`. `None` clears the override.
- `set_download_mirrors(id: String, mirrors: Vec<String>)`.
- `set_download_login(id: String, user: String, password: String, remember: bool)`.
- `open_file(id: String, confirmed: Option<bool>, skip_scan: Option<bool>) -> R<()>`. It can reject with `rescan_needed` or `in_quarantine` style strings.
- `show_in_folder(id)`, `open_path(path)`, `open_url(url)` (http/https only), `reveal_downloaded_file(id: String, path: String)`.
- `drag_out(window, ids: Vec<String>) -> R<usize>`, `drag_out_supported() -> bool`. Drag-out is OS-level file drag.
- `shred_drive(dir: String) -> Option<bool>`. It reports whether the drive is an SSD.
- `extract_download(id)`, `extract_with_password(id: String, password: Option<String>)`.
- `download_history() -> Vec<HistoryItem>`, `download_history_remove(id)`, `download_history_clear()`.

### Probing and link discovery
- `probe_url(url: String, referrer: Option<String>, cookies: Option<Vec<BrowserCookie>>) -> R<ProbeInfo>`.
- `check_link(...)`, same args as `probe_url`.
- `scan_page(url: String, referrer: Option<String>, cookies: Option<Vec<BrowserCookie>>, timeout: Option<u64>) -> R<PageScan>`. The timeout defaults to 25.
- `site_rule_test(rule: SiteRule, url: String) -> R<PageScan>`.
- `archive_list(url: String, referrer: Option<String>, cookies: Option<Vec<BrowserCookie>>) -> R<Listing>`. It lists a remote zip, rar, 7z, iso or tar without downloading it.
- `find_sha256(url: String, filename: Option<String>) -> R<Option<{hash, source}>>`.

### Media (yt-dlp, ffmpeg, deno)
- `media_probe(url: String, cookies: Option<Vec<BrowserCookie>>, referrer: Option<String>, user_agent: Option<String>) -> R<MediaInfo>`.
- `tools_status() -> R<ToolStatus>`.
- `update_ytdlp() -> R<String>`, `install_ffmpeg() -> R<()>`, `install_deno() -> R<String>`. All three emit `tools://progress`.
- `check_component(id: String) -> R<ComponentUpdate>`. `id` is `ytdlp`, `ffmpeg` or `deno`.
- `check_updates() -> R<UpdateReport>`.
- `playback_start(request: PlaybackRequest) -> R<PlaybackView>`.
- `playback_status(id) -> Option<PlaybackView>`.
- `playback_cancel(id)`, `playback_open(id)`, `playback_reveal(id)`.

### Torrent and search
- `torrent_inspect(source: String, file: Option<String>) -> R<TorrentPreview>`.
- `torrent_details(id) -> R<TorrentDetails>`.
- `torrent_set_files(id: String, files: Vec<usize>)`.
- `torrent_recheck(id)`.
- `torrent_export(id: String, dest: String)`.
- `create_torrent(source: String, trackers: Vec<String>, piece_kib: Option<u32>, save_to: String, seed: bool) -> R<String>`.
- `torrent_stream_url(id: String, file: usize) -> R<String>`. It needs the bridge to be running.
- `torrent_session_status() -> R<{status, error}>`.
- `start_torrent_engine()`.
- `public_trackers() -> R<Vec<String>>`.
- `search_sites() -> Vec<SiteView>`.
- `torrent_search(query: String, sites: Option<Vec<String>>) -> R<SearchOutcome>`.
- `tracker_access() -> Vec<AccessView>`.
- `tracker_check(site: String) -> R<AccessView>`.
- `tracker_torrent(site: String, url: String) -> R<String>`.
- `tracker_open(site: String)`.

### RSS and podcasts
- `rss_feeds() -> Vec<FeedView>`.
- `rss_refresh() -> R<usize>`.
- `rss_resolve(url) -> R<{url, name}>`.
- `discover_feeds(url) -> R<Vec<{url, title}>>`.
- `podcast_search(term) -> R<Vec<Podcast>>`.
- `rss_download(feed: String, item: String) -> R<String>`.
- `rss_mark(feed: String, item: String)`.

### Settings, backup and languages
- `get_settings() -> Settings`.
- `save_settings(settings: Settings) -> R<Settings>`. It returns the normalized settings. Also use `app.state.settings` as the source of truth.
- `reset_settings() -> R<Settings>`. It keeps `trustedExtensions` and `bridgePort`.
- `apply_category_language(rename: bool) -> R<usize>`.
- `backup_export(path: String, secrets: bool)`.
- `backup_import(path: String) -> R<(usize, Settings)>`.
- `auto_backups() -> (String, Vec<BackupFile>)`.
- `auto_backup_now() -> R<BackupFile>`.
- `language_list() -> Vec<{code, name, english, strings}>`.
- `language_strings(code: String) -> HashMap<String, String>`.
- `language_reload() -> Vec<LanguageInfo>`.
- `language_folder() -> R<String>`. It opens the folder.
- `check_app_update() -> R<AppUpdate>`.
- `download_app_update() -> R<Option<ReadyUpdate>>`.
- `app_update_ready() -> Option<ReadyUpdate>`.
- `mandatory_update_status() -> Option<MandatoryStatus>`.
- `retry_mandatory_update()`.
- `install_app_update() -> R<()>`. It shuts down the manager, runs the installer and exits.

### Browser integration
- `bridge_status() -> BridgeStatus {running, port, error}`.
- `take_pending() -> Vec<Pending>`. The pending queue is drained after an `app://pending` event.
- `approve_extension(origin: String, allow: bool) -> R<Settings>`.
- `remove_extension(origin: String) -> R<Settings>`.
- `remove_extension_everywhere() -> R<Settings>`.
- `clear_cookies() -> R<usize>`.
- `extension_dir(firefox: Option<bool>) -> R<String>`.
- `browser_list() -> Vec<Browser>`. The code that detects them is `browsers.rs:546`.
- `setup_extension(browser: String, store: Option<bool>) -> R<String>`. It opens the browser's extensions page, or the store page when `store` is true, and returns the extension folder.
- `install_firefox_xpi(browser: String) -> R<String>`.

### Security, scanning and cloud
- `smartscreen_status() -> String`. The value is `on`, `off`, `missing` or `unsupported`.
- `cloud_scan_download(id)`, `cloud_scan_all() -> R<usize>`, `cloud_scan_stop(id)`, `cloud_scan_report(id) -> Option<CloudReport>`, `cloud_scan_with_password(id, password)`.
- `cloud_history() -> Vec<HistoryEntry>`, `cloud_history_clear()`.
- `quarantine_list()`, `quarantine_restore(id: u64)`, `quarantine_delete(id: u64)`.
- `virustotal_open(id) -> R<String>`, `virustotal_check(id: String, upload: bool) -> R<VtResult>`.
- `captcha_list() -> Vec<Request>`, `captcha_open(id: u64)`, `captcha_dismiss(id: u64)`.

### Network, remote and misc
- `ip_filter_status() -> FilterStatus`, `reload_ip_filter() -> R<FilterStatus>`.
- `tor_detect() -> Option<String>`, `tor_check(proxy: String) -> R<TorCheck>`.
- `dns_presets() -> Vec<DnsPresetView>`.
- `dns_test(targets: Vec<{id, servers}>) -> Vec<DnsTestResult>`.
- `proxy_test(settings: Settings) -> R<ProxyCheck>`.
- `remote_status() -> {running, port, addresses, error}`.
- `remote_new_password() -> String`.
- `login_test(login: SiteLogin) -> R<u16>`.

### Secondary-window helpers (used by the ask, notice and confirm windows)
- `ask_request(window) -> Option<(AddRequest, Settings)>`, `ask_progress(window) -> Option<(String, Settings)>`, `ask_confirm(window) -> Option<String>`, `ask_started(window)`. They derive the key from the window label `ask-<N>`.
- `open_confirm_window(id) -> R<()>`.
- `notice_list() -> Vec<Notice>`, `notice_dismiss(id: u64)`, `notice_layout(height: f64)`.
- `notice_show_download(id: Option<String>, start: bool, report: Option<bool>)`. It shows the main window and emits `app://select`.

---

## 2. Events and serialized models

### Events emitted (global `app.emit`, except where noted)

| Event | Payload | Source |
|---|---|---|
| `downloads://changed` | full `Vec<DownloadView>` | `manager.rs:776` |
| `downloads://patch` | `Vec<DownloadView>` (changed items only; the client merges by id) | `manager.rs:780` |
| `stats://global` | `GlobalStats` | `manager.rs:792` |
| `app://pending` | `()`; the client then calls `take_pending` | `manager.rs:922` |
| `app://toast` | `{kind: "info"/"warning"/"error"..., message}` | `manager.rs:813` |
| `tools://progress` | `ToolProgress {tool, downloaded, total, speed, done}`. App self-update also uses it, with a tool name starting `"Multron Download Manager"` | `commands.rs:911` and others |
| `cloud://report` | `CloudReport` | `manager/automation.rs:1738` |
| `captcha://changed` | `()` | `captcha.rs:6` |
| `rss://changed` | `()` | `automation.rs:2442` |
| `app://clipboard-links` | `string[]` | `clipboard.rs:78` |
| `app://update` | `AppUpdate` | `lib.rs:224` |
| `app://update-ready` | `ReadyUpdate` | `selfupdate.rs:890` |
| `app://mandatory-update` | `MandatoryStatus` or null | `selfupdate.rs:721` |
| `main-visibility` | `bool` | `lib.rs:70` |
| `app://select` | `{id, start, report}`, sent with `emit_to("main", ...)` | `commands.rs:623`, `askwin.rs:130` |
| `notice://changed` | `()`, sent with `emit_to("notice", ...)` | `notice.rs:100` |

Pending serialization: `#[serde(tag="type", rename_all="camelCase")]` (`manager.rs:118`). The variants are:
- `{type:'add', request}`
- `{type:'duplicate', request, existing}`
- `{type:'batch', batch}`
- `{type:'pair', origin}`
- `{type:'openTorrent', path}`
- `{type:'setupExtensions'}`
- `{type:'categoryLanguage', from, to, folders:[string,string][]}`

Other payload shapes:
- `GlobalStats` (`manager.rs:172`) is `{downloadSpeed, uploadSpeed, active, queued, torrent: SessionStatus|null, altSpeed, away}`.
- `BridgeStatus` is `{running, port, error}`.

### Main download model (`src-tauri/src/model.rs`)

`DownloadView` is `DownloadRecord` flattened with `Live`, plus `queuePos`, all camelCase. The model is at `model.rs:229-237`.

Enums are `rename_all="lowercase"`:
- `status`: `queued | active | paused | completed | failed`.
- `kind`: `http | media | torrent`.
- `category`: `video | music | documents | archives | programs | images | other`.
- `hashState`: `none | pending | verifying | ok | mismatch | computed`.

`DownloadRecord` fields (`model.rs:113-201`):
- Core fields:
  - `id`, `kind`, `url`, `name`, `dir`, `category`, `status`
  - `total` (nullable), `downloaded`, `threads`, `resumable`
  - `segments: [{start,end,pos}]` (these three keys are not renamed)
  - `createdAt` and `completedAt` (ms, i64)
  - `error`, `referrer`, `userAgent`, `cookieHeader`, `speedLimit`
- Scan and file-state fields:
  - `scanState`, `scanDetail`, `cloudScannedAt`, `quarantined`, `typeMismatch`
  - `later` (the "download later" flag)
- Optional fields, omitted from JSON when empty:
  - `tags`, `note`, `mirrors`, `signature`
  - `autoExtract`, `extractWith`
  - `loginUser` (`loginSecret` is DPAPI-sealed)
  - `validator`, `archive`
  - `cloudBefore`
  - `categoryOverride`
- Optional fields that are always present:
  - `mirrorTries`, `extractState`, `extractDetail`
  - `cloudState`, `cloudDetail`
  - `queueOrder`
  - `media: MediaOptions|null`, `torrent: TorrentOptions|null`
  - `sha256Expected`, `sha256Actual`, `hashState`

`Live` fields:
- Transfer: `speed`, `eta`, `connections`, `uploadSpeed`, `peers`, `seeding`
- Phase and item: `phase`, `itemIndex`, `itemCount`, `toolName`, `toolDownloaded`, `toolTotal`
- Extract progress: `extractDone`, `extractTotal`, `extractFiles`, `extractFilesTotal`, `extractFile`, `extractSpeed`, `extractEta`, `extractIndex`, `extractCount`

Request and batch types (all camelCase, `default` on missing fields):
- `AddRequest` (`model.rs:259-298`) has these fields:
  - `url`
  - `kind` (a string: `auto`, `http`, `media` or `torrent`)
  - `dir`, `filename`, `threads`, `quality`, `playlist`
  - `referrer`, `userAgent`, `cookies: BrowserCookie[]`
  - `startPaused`, `speedLimit`, `sha256`
  - `torrentFile`, `onlyFiles`
  - `pageTitle`, `thumbnail`, `total`, `infoHash`, `trackers`
  - `allowDuplicate`, `later`, `mirrors`, `tags`
  - `loginUser`, `loginPassword`, `rememberLogin`
  - `audioUrl`, `container`, `note`
  - `autoExtract`, `extractPassword`
  - `stream`, `archive`, `archiveFolders`
  - `browserFallback`
- `BrowserCookie` is `{name, value, domain, path, secure, httpOnly, expirationDate}`.
- `PageBatch` is `{pageUrl, pageTitle, items:[BatchItem], userAgent, cookies}`.
- `BatchItem` is `{url, kind, mediaType, name, filename, thumbnail, referrer}`.
- `Duplicate` is `{id, name, status, previous, at}`.
- `TorrentOptions` and `MediaOptions` are camelCase. Their fields are listed at `model.rs:54-109`.

The TS mirror of every type is `frontend/src/types.ts` (966 lines). Reuse it directly, for example `Download` at `types.ts:22`, `Settings` at `types.ts:101` and `Pending` at `types.ts:789`.

### Settings (`src-tauri/src/settings.rs:10-273`)

- `Settings` is camelCase with `#[serde(default)]`, with roughly 245 fields. Persistence is `settings.json`.
- `normalized()` at about `settings.rs:593` clamps values, for example `maxConcurrent` to 1..32 and `threads` to 1..100.
- Secrets (proxy and remote passwords, VirusTotal key, site logins) are DPAPI-sealed on disk (`secret.rs`) and plain in memory.
- Sub-structs, all camelCase:
  - `CustomCategory {name, extensions, folder, icon}`
  - `FileRule {enabled, field, pattern, action, target}`
  - `SiteLimit {host, speedKb, maxConnections, enabled}`
  - `ServerException {host, connections, enabled}`
  - `SiteLogin {host, user, password, kind, subdomains, enabled}`
  - `SiteRule {enabled, name, host, pattern, onlyRule, follow, onAdd}`
  - `RssFeed`, `RssRule`, `SearchSite`, `SidebarGroup {id, title, items, collapsed}`, `DnsEntry`

---

## 3. Frontend today (Svelte 5, `frontend/src`)

Stack:
- Svelte 5, Vite 8, Tailwind 4, `@tauri-apps/api`, `@tauri-apps/plugin-dialog`.
- `frontend/package.json` has no router.
- Build is `scripts/build-frontend.mjs`. It runs vite into `.build-out`, then syncs to `frontend/dist` (`frontendDist: ../frontend/dist`).
- Dev server is `http://localhost:5173` (`strictPort`).
- The CSP in `tauri.conf.json` is `default-src 'self'; img-src 'self' data: blob: https: http:; style-src 'self' 'unsafe-inline'; connect-src 'self' ipc: http://ipc.localhost`. MUI/Emotion inline styles are allowed by `style-src 'unsafe-inline'`.
- `vite.config.ts` has a custom plugin, `virtual:settings-index`. It builds a settings-search index by regex-parsing `SettingsView.svelte`. React needs its own approach for settings search.

Entry (`main.ts`): a context-menu suppressor, then it picks the root component by hash:
- `#notice` loads `NoticeApp`.
- `#ask=` loads `AskApp`.
- `#confirm=` loads `ConfirmApp`.
- Anything else loads `App`.

State: `lib/store.svelte.ts` (781 lines, `class AppState`) holds all state. Its `init()` at lines 314-492 does the following:
1. Registers listeners before bootstrap and buffers early events.
2. Calls `get_bootstrap`.
3. Calls `setLanguage`.
4. Calls `applyAppearance`.
5. Registers the remaining listeners and drains pending.
6. Opens the extension-setup wizard if `!extensionSetupDone && trustedExtensions.length==0`.
7. Polls `disk_space` every 15 seconds.
- It also keeps `speedHistory` (120 samples), per-item speed history, per-item logs, toasts and in-app notices.
- The `view` values are `downloads | settings | rss | search | grabber | stats | history`.

Components:

| Component | What it shows | Commands it uses |
|---|---|---|
| `App.svelte` | Shell: Sidebar, Header, DownloadList, DetailsPane, StatusBar, modals, wallpaper layer, OS file drag-drop via `getCurrentWebview().onDragDropEvent`. Lazy views at `App.svelte:31-38` | `backgroundData`, `retryMandatoryUpdate` |
| `Sidebar` | Status, kind, category and tag filters, custom categories, shortcuts, layout groups | none |
| `Header` | Search box and bulk actions | `clearFinished`, `pauseAll`, `resumeAll`, `stopAll`, `removeMany` |
| `DownloadList`, `DownloadItem` | Rows with progress, pause/resume, queue move, open and folder | `pause`, `resume`, `moveInQueue`, `setSpeedLimit`, `extractDownload`, `showInFolder`, `openPath`, `openUrl` |
| `DetailsPane`, `TorrentTabs`, `NotesPanel`, `SpeedGraph` | Details, torrent files, peers, trackers, notes, tags, mirrors | `setThreads`, `setSpeedLimit`, `setExpectedHash`, `torrentDetails`, `torrentSetFiles`, `torrentRecheck`, `torrentExport`, `setDownloadMeta`, `setDownloadMirrors` |
| `StatusBar` | Speeds, alt-speed, when-done and sequential toggles | `bridgeStatus` |
| `NewTaskModal` | Add dialog for URL, media quality or torrent | `probeUrl`, `mediaProbe`, `torrentInspect`, `publicTrackers`, plus `add` via the store |
| `BatchModal`, `LinkGrabberView` (`lib/grabber.svelte.ts`) | Page-batch picker and link grabber | `add`, `scanPage`, `moveInQueue` |
| `ArchiveBrowser` | Remote archive listing and pick | `archiveList` |
| `CreateTorrentModal` | Create a torrent | `createTorrent` |
| `Dialogs.svelte` | Many modal flows: remove confirm, extension pair, captcha, login/password prompts, category-language rename, and cloud EULA and password | `remove`, `removeMany`, `approveExtension`, `captcha*`, `setDownloadLogin`, `extractWithPassword`, `cloudScan*`, `saveSettings`, `applyCategoryLanguage` |
| `CategoryDialog` | Custom category editor | uses the store (`saveSettings`) |
| `ExtensionSetup` | Browser-extension wizard | `extensionDir`, `setupExtension`, `installFirefoxXpi`, `openPath` |
| `CloudScanWindow`, `StartConfirm`, `PlaybackDialog` | Cloud scan report, pre-run confirm, torrent playback | `cloudScanStop`, `revealDownloadedFile`, `playbackOpen`, `playbackReveal` |
| `SettingsView` (2875 lines) | All settings sections; it uses nearly every settings, network, backup, security and tool command (full list in the `grep` of `api.` in that file) | many |
| `RssView`, `SearchView`, `StatsView`, `HistoryView` | Feeds, torrent search and tracker access, stats from `downloadHistory`, history | `rss*`, `discoverFeeds`, `podcastSearch`, `searchSites`, `torrentSearch`, `tracker*`, `downloadHistory*` |
| `CommandPalette`, `Icon` | Ctrl+K palette, icons | `pause`, `resume`, `pauseAll`, `resumeAll`, `stopAll` |
| `AskApp` | Add-confirm window, plus a progress mini-window | `askRequest`, `askStarted`, `askProgress`, `openFile`, `pause`, `resume`, `remove`, `setThreads`, `setSpeedLimit`, `showInFolder`; it also calls `invoke('open_confirm_window')` and `invoke('notice_show_download')` |
| `ConfirmApp` | Open-file / malware confirm | `ask_confirm`, `bootstrap`, `cloudScan`, `openFile` |
| `NoticeApp` | Corner notification cards | `notice_list`, `notice_layout`, `notice_dismiss`, `notice_show_download`, `open_file`, `open_confirm_window`, `show_in_folder`, `get_settings`; listens to `notice://changed` |

i18n:
- Source files are `lang/*.ini`, 36 languages. The format is `[language]` meta (`code`, `name`, `english`) and `[strings]` as `English source text=translation`. Escapes are `\=`, `\n`, `\t`, `\s`. A `context|key` form exists.
- The English text itself is the key. Missing keys fall back to the key.
- `i18n.rs` loads the files from the resource dir `lang/` (bundled via `tauri.conf.json` resources `../lang/` to `lang/`), the exe-dir `lang/`, and `../lang` in debug builds.
- The frontend (`lib/i18n.svelte.ts`) calls `language_list` once, then `language_strings(code)` per language, cached in a Map.
- It exposes `t(key, vars)` with `{var}` substitution and `tc(context, key)`. `setting='auto'` resolves from `navigator.languages` (`systemLanguage()`). The RTL set is `fa, ar, he, ur, ps, ckb, yi`; it sets `document.documentElement.lang` and `dir`. It also supports `language_reload` and `language_folder` for user-edited files.
- Rust-side strings use keyed English in `i18n.rs` (`t(lang,"quit")`, for example for the tray). `scripts/i18n-check.mjs` and `scripts/add-language.mjs` validate the files.

Theme and appearance:
- `lib/theme.ts` (403 lines) defines `PALETTES` for dark and light as CSS variables set on `:root`. `dataset.theme` is set to `dark` or `light`, and `colorScheme` is set.
- It computes the accent (preset names plus custom hex), contrast adjustment (`accentContrast` of `auto` or `exact`), button and heading colors, light and dark brightness shift (-30 to 30), rounded corners, motion (`on`, `system`, `off`), and effects toggles.
- `effectsOff` can contain `aurora`, `spotlight`, `cards`, `progress`, `live`, `accents`, `transitions`, `state`, `fill`.
- Theme preference is `system | dark | light`. Window transparency and a Mica/Acrylic backdrop go through `apply_appearance`.
- Wallpaper: `backgroundImage` is a built-in image (`lib/backgrounds.ts`, `public/backgrounds/karem-adem-*.jpg`) or a user path stored via `background_store` and read via `background_data`. There are `backgroundOpacity`, `backgroundBlur` and `backgroundBlurOn` settings, and a canvas blur in `lib/wallpaper.ts`.
- The app shows live preview through `appearancePreview`. The extension is also themed from the `/api/ping` response (`theme`, `appearance.accent`).
- Rust-side `appearance.rs` applies a window backdrop and `appearance::apply_settings` runs at startup.
- Window config: `transparent: true` on Windows (`tauri.windows.conf.json`), a native title bar (no custom decorations), min size 900x560, and the window starts hidden (`visible: false`).

---

## 4. Queue system (`src-tauri/src/manager.rs` and `manager/automation.rs`)

- Concurrency:
  - `settings.maxConcurrent` defaults to 4 and is clamped 1..32 (`settings.rs:915`).
  - `sequential=true` forces 1.
  - `quickSmallFiles` (default true) adds `SMALL_FILE_SLOTS = 4` extra slots for HTTP files of 10 MB or less (`manager.rs:25-52`, `2093-2121`). The decision logic is `pick_queued()`.
  - Torrents are scheduled separately, through the librqbit engine: `torrentMaxActiveDownloads` (5) and `torrentMaxActiveSeeds`.
- Order and priority:
  - There is no priority field. The only ordering is `queueOrder: i64`, which defaults to `now_ms`, so new items go last.
  - `move_in_queue(id, up|down|top|bottom)` renumbers (`manager.rs:729`).
  - `views()` computes `queuePos` (1-based) for waiting items (`manager.rs:709`).
- Status flow:
  - `queued`, then `active` via `schedule()` and `start()`, then `completed` or `failed`.
  - `pause` cancels the run token. `resume` moves Paused or Failed to Queued and clears `error`, so retry equals resume (`manager.rs:3722`).
  - `stop_all` is at `manager.rs:1600`.
  - Cancel/remove is `remove_download(s)`.
- Retry:
  - `settings.retries` (6) retries per connection inside the engine.
  - `run_resilient` allows `MAX_RECOVERIES = 8`.
  - `autoRetryMinutes` and `autoRetryMax` (default 0 means off and 3) drive `auto_retry_tick` (`automation.rs:446`) for failed items.
  - Captcha auto-retry exists separately.
  - Mirrors are tried via `mirrorTries`.
- Scheduling:
  - `schedulerEnabled`, `schedulerStart` ("02:00"), `schedulerStopEnabled`, `schedulerStop`, `schedulerDays` (0..6, Monday = 0) and `schedulerScope` (`later` or `all`) live in `scheduler_tick` (`automation.rs:545`). It starts Paused items that have `later=true` (the "download later" flag, via `AddRequest.later`), or all of them.
  - Alt-speed: `altSpeedEnabled`, `altDownloadLimit` (1024 KiB), `altUploadLimit` (256), plus `altSchedule*`.
  - `pauseOnBattery` and `fullSpeedWhenAway` (`awayMinutes`) apply.
  - `minFreeGb` (1) acts as a disk guard.
  - `preventSleep` (true) keeps the machine awake while downloading.
  - There is also a watch folder (`watchFolderEnabled` and `watchFolder`) and an RSS auto-download.
- "Power action after queue" (`automation.rs:966-1005` and `367-383`):
  - `settings.whenDone` is one of `nothing | sleep | shutdown | quit` (`settings.rs:955`). There is no restart option.
  - It arms when the list was busy, and fires when no item is Active or Queued. Completed seeding torrents are ignored.
  - It then resets itself to `nothing`.
  - Windows `sleep` runs `rundll32 powrprof.dll,SetSuspendState 0,1,0`.
  - Windows `shutdown` runs `shutdown /s /t 60 /c "Multron Download Manager: downloads finished"`, which is a 60 second delay.
  - The UI selectors are in `StatusBar.svelte:64`, `SettingsView.svelte:2337` and `AskApp.svelte:384`.
- Persistence:
  - `downloads.json` in the data dir holds a JSON array of `DownloadRecord`. It is written by `write_records` and `write_newer` (`manager.rs:288`), with `persist()` and a background writer, with an atomic sequence guard. `read_json_or_keep` is the loader.
  - On startup, `active` non-torrent items become `queued` (or `paused` when `resumeOnStartup` is false). `hashState` verifying becomes pending. Cloud scanning is ended.
  - Torrent session state lives in `data/torrent-session`.
  - Other files:
    - `settings.json` (config dir)
    - `download-history.json` (history, `extras.rs:42`)
    - `scan-history.json` and `quarantine/index.json` (`protection.rs`)
    - `rss.json`
    - `cloud-fingerprints.json`
    - `update-attempt.json`
    - `ipfilter.p2p`
    - `cookies/`, `tools/`, `torrents/`, `backups/`, `native-host/`

## 5. Categories and folders

- Auto-category from extension happens in `util.rs:117 category_for`:
  - video: mp4, mkv, avi, mov, webm, flv, wmv, m4v, ts, 3gp, mpg, mpeg
  - music: mp3, flac, wav, aac, m4a, ogg, opus, wma, alac
  - documents: pdf, doc(x), xls(x), ppt(x), txt, epub, odt, ods, rtf, csv, md
  - archives: zip, rar, 7z, tar, gz, xz, bz2, zst, iso, dmg, img, tgz
  - programs: exe, msi, apk, deb, rpm, appimage, pkg, msix, flatpak
  - images: png, jpg, jpeg, gif, webp, bmp, svg, heic, avif
  - everything else is `other`
- Media downloads are `music` if the quality starts with `audio`, otherwise `video`. Torrents are `other` and go to the base dir.
- `rec.category` is set in `add_inner` (`manager.rs:1832-1880`).
- Folder choice is `target_dir()` (`manager.rs:1967`). Order:
  1. If `organizeByCategory` is false, use the base dir (`req.dir`, otherwise `downloadDir`, with `rememberDir` and `rememberedDir` support).
  2. If the extension is in a `customCategories[].extensions`, use that category's `folder`, or `<base>/<safe name>` if the folder is empty.
  3. If `categoryFolders[builtinKey]` is set, use that folder.
  4. Otherwise use `<base>/<localized name>`, for example "Video", "Music". The name comes from `i18n::text(settings.categoryFolderLanguage, "Video")`.
- Changing the app language raises a `Pending::CategoryLanguage` offer to rename the folders, and `apply_category_language(rename)` does it.
- `categoryOverride` is a manual per-item category (`set_download_category`, `manager.rs:1347`). It is a label and does not move the file by itself.
- Post-download rules:
  - `fileRules` (`field` defaults to `ext`, `pattern`, `action` defaults to `move`, `target`) are applied after completion by `apply_file_rules` (`manager.rs:1306`, `extras.rs`). The templates `{name}`, `{ext}`, `{date}`, `{host}` and `{category}` are supported.
  - `siteRules` can run on add.
- Name collisions: `util::unique_path(dir, name)` (`util.rs:101`) checks both the final name and its `.part`. It tries `name (1).ext`, `name (2).ext` up to 10000, then uses a timestamp. It is used at add time, again at finalize if the final path already exists (`manager.rs:2599`), and in `manager/inside.rs`.
- Filename sanitizing is `util::sanitize_filename`: it replaces `<>:"/\|?*` and control characters with `_`, strips bidi spoof characters, handles Windows reserved names (CON, PRN, COM1 and similar) with a `_` prefix, and caps length at 200. A missing extension is guessed from the Content-Type.

## 6. Browser integration

Extension (`extension/manifest.json`):
- Manifest V3 with a service worker, `background.js` (1027 lines).
- Permissions: `contextMenus, downloads, storage, cookies, tabs, notifications, nativeMessaging, alarms, webRequest`, plus `<all_urls>` hosts.
- Content scripts are `appearance.js` and `content.js` on http(s) pages. It also has a popup and `preview.html`.
- `version` is 1.1.0. A `"key"` field pins the Chromium extension id. The name and description use `__MSG_extName__`, with `_locales` for 36 languages.
- `homepage_url` points at the Multron-Community GitHub.
- The Firefox build is generated by `scripts/extension-builds.mjs` into `extension-build/firefox/`:
  - It deletes `key`.
  - It sets `background.scripts`.
  - It sets `browser_specific_settings.gecko = {id: "multron-dm@multron.community", strict_min_version: "121.0", data_collection_permissions: {required:["none"]}}`.
  - It also writes `build.json`, a content-hash used for `extensionBuild` in the ping.

IDs hardcoded (`nativehost.rs:7-9`):
- `HOST_NAME = "com.multron.downloadmanager"`
- `CHROMIUM_ID = "ielbgieljlboakmkjbcclbbcdamibmed"` (derived from the manifest `key`)
- `FIREFOX_ID = "multron-dm@multron.community"`

How the extension reaches the app:
- It does `fetch http://127.0.0.1:${port}/api/<path>` (`background.js:3` default `port: 6801`, `call()` at line 62). There is no token.
- The server is axum on `127.0.0.1:<bridgeEnabled, bridgePort=6801>` (`bridge.rs:53`).
- `guard` middleware (`bridge.rs:101`):
  - Any request with an `Origin` that is not `chrome-extension://`, `moz-extension://`, `safari-web-extension://` or `extension://` gets 403. Requests with no Origin (curl) pass.
  - It echoes CORS headers.
- Pairing: `bridgeRequirePairing` (default true). `paired()` checks that the `Origin` is in `settings.trustedExtensions`.
  - An unpaired `/api/ping` or `/api/download` call pushes `Pending::Pair{origin}`. The user approves it via `approve_extension`, which adds the origin to the trusted list.
  - Trusted origins feed `nativehost::sync`, which allows more `chrome-extension://<id>/` entries in the host manifest.
- Routes (`bridge.rs:71-86`):
  - `GET|POST /api/ping`: returns `{name:"multron", version, uninstall, paired, askSha256, mediaEnabled, torrentEnabled, fullscreenButton, availableQualities, preloadSizes, siteOptions, language, theme, browserJobs, appearance:{theme,accent,revision}, extensionBuild}`.
  - `POST /api/pair`.
  - `POST /api/download`: body is an `AddRequest`.
    - Reply `{ok:false, browser:true}` means "let the browser download it".
    - `{ok:true, confirm:true}` means an ask window was opened.
    - `{ok:true, id}` means it started.
    - `401 pairing_required` means the origin is not trusted.
    - 403 means a private-network link is blocked.
  - `POST /api/sizes`, `POST /api/batch` (pushes `Pending::Batch`), `POST /api/play`, `GET /api/play/{id}`, `POST /api/play/{id}/cancel`.
  - `GET /api/jobs/next` (long-poll) and `POST /api/jobs/result` (24 MB limit). These are browser jobs used for protected trackers (rutracker and nnmclub).
  - `GET /stream/{token}/{hash}/{file}` and `GET /play/{token}` serve torrent bytes with Range support.
- Native messaging (`nativehost.rs`):
  - The same exe is the host. `main.rs` checks `nativehost::is_invocation(args)`, which is true when an arg starts with `chrome-extension://` or ends with `com.multron.downloadmanager.json` or equals the Firefox id. It then runs `serve()`, which reads one 4-byte-length-prefixed JSON message.
  - Only `{action:"launch"}` is supported. It spawns the exe with `--minimized`, detached, with `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB`.
  - The extension calls `chrome.runtime.sendNativeMessage(NATIVE_HOST, {action:'launch'})` inside `ensureRunning()` (`background.js:196`) if the ping fails, then polls the ping for up to 20 s.
- Windows registration (`nativehost.rs:294-331`, run from `Manager::new` through `nativehost::sync`):
  - Manifests are written to `<data>/native-host/chromium/com.multron.downloadmanager.json` and `<data>/native-host/firefox/com.multron.downloadmanager.json`. A `registered` stamp file sits next to them.
  - Manifest fields are `{name, description, path:<exe>, type:"stdio", allowed_origins | allowed_extensions}`.
  - The registry keys written with `reg add ... /ve /d <file>` (HKCU) are:
    - `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.multron.downloadmanager`
    - `HKCU\Software\Chromium\NativeMessagingHosts\com.multron.downloadmanager`
    - `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.multron.downloadmanager`
    - `HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.multron.downloadmanager`
    - `HKCU\Software\Vivaldi\NativeMessagingHosts\com.multron.downloadmanager`
    - `HKCU\Software\Mozilla\NativeMessagingHosts\com.multron.downloadmanager`
  - `register()` runs when `trustedExtensions` is non-empty. `unregister()` removes the keys and the `native-host` dir when it is empty.
  - `installer/windows/multron.iss` also deletes these keys on uninstall, using the `dontcreatekey` + `uninsdeletekey` flags.
- Auto-capture and fallback:
  - `chrome.downloads.onDeterminingFilename` (or `onCreated` followed by pause, where that API is missing) calls `takeOver()` (`background.js:540-757`).
  - It skips when `intercept` is off, or the host is in `skipDomains`, or the file type is in `skipExtensions`, or the size is below `minSizeKB`, or the URL is the app's own stream.
  - Otherwise it ensures the app is running, waits up to 60 s for pairing approval, cancels and erases the browser download, then `send({... browserFallback:true})`.
  - If `send` does not return `true` (app not running, rejected, or `browser:true`), it re-adds the URL to `ownDownloads` and calls `chrome.downloads.download({url})` so the browser downloads it itself.
  - The server side is `check_browser_link` (`manager.rs:1065`) with `LinkCheck::Browser`. When the app's probe fails and `browserFallback` is set, it tells the browser to handle the download.
- Cookies and headers:
  - `cookiesFor([url, referrer, ...])` (`background.js:376`) uses `chrome.cookies.getAll({url})`. It is gated by the `sendCookies` option, and the setting is also skipped for magnet links. It is sent as `cookies: BrowserCookie[]`.
  - It sends `userAgent: navigator.userAgent` and `referrer` (page URL or `item.referrer`).
  - Instagram and YouTube media add extra cookie URLs.
  - On the app side, these become `rec.cookieHeader`, `referrer` and `userAgent`. Media cookies are written as a Netscape cookie file in `data/cookies/<id>.txt`.
- Context-menu ids all start with `multron-` (`multron-link`, `multron-link-media`, `multron-media`, `multron-page`, `multron-grab`, `multron-selection`, `multron-torrent*`). Alarms: `multron-jobs`, `multron-ping`.
- Other listeners:
  - `click_n_load` listens on `127.0.0.1:9666` (`clicknload.rs:15`).
  - The remote web UI (`remote.rs`, port `remotePort` default 6810, password, optional LAN, UI files in `src-tauri/src/remote_ui/`) is a separate HTML and JS UI, not the Svelte app.
- Extension install: `setup_extension` opens the browser's extension page. The user loads the unpacked folder `<install>/browser-extension` (or `browser-extension-firefox`). `install_firefox_xpi` downloads the AMO-signed XPI from `https://addons.mozilla.org/api/v5/addons/addon/multron-download-manager`.

## 7. Windows packaging, data dirs and tray

- Installer is Inno Setup:
  - File: `installer/windows/multron.iss` (428 lines), with extra language `.isl` files in `installer/windows/languages/`. 38 `[Languages]` entries plus `[CustomMessages]`.
  - `AppId={{7E3C2B1A-4D5F-4B8E-9C1A-6F2D3E4B5A61}`.
  - Per-user by default (`PrivilegesRequired=lowest`, with a dialog override). `{autopf}\Multron Download Manager`.
  - Output file is `Multron-Download-Manager-<ver>-x64-Setup.exe`.
  - Tasks: desktop icon, `.torrent` association, magnet association (unchecked), `extensionall` (runs `app.exe --setup-extensions` as the original user), autostart (unchecked).
  - Files: exe, LICENSE, `lang\*.ini`, `extension\*` to `browser-extension`, `extension-build\firefox\*` to `browser-extension-firefox`, and an optional WebView2 bootstrapper (`/DWebView2Bootstrapper`).
  - Registry: ProgID `Multron.Torrent`, the `magnet` protocol, the `HKCU\...\Run` value named `Multron Download Manager` with `--minimized`, and the NativeMessagingHosts cleanup keys.
  - Uninstall: `taskkill /IM multron-download-manager.exe /F`, and it deletes `{userappdata}\com.multron.downloadmanager` and `{localappdata}\com.multron.downloadmanager`.
- `scripts/build-windows.mjs` flow:
  1. Runs `extension-builds.mjs`.
  2. Unless `--skip-build`, runs `tauri build --no-bundle` (fast profile without LTO, or `--full`/`CI` for the real build). This in turn triggers `beforeBuildCommand` (`extension-builds.mjs` plus `build-frontend.mjs`).
  3. Locates `ISCC.exe` (Inno Setup 6 or 7, or the `ISCC` env var). It passes `/DAppVersion /DSourceExe /DOutputDir`.
  4. Writes the PAD file (`scripts/pad.mjs`).
  5. Builds a portable zip: a folder `Multron-Download-Manager/` containing the exe, license files, `lang`, extensions and a `portable.txt` marker. Output is `dist/Multron-Download-Manager-<ver>-x64-portable.zip` (uses `zipDirectory` from `scripts/lib.mjs`).
  - The binary path is hardcoded as `src-tauri/target/release/multron-download-manager.exe`, so a rename of `mainBinaryName` or the Cargo package name requires updating this script.
  - `tauri.conf.json` bundle targets list only deb, rpm, appimage, dmg, app. Windows output is created by the script above, not by Tauri.
- Portable mode (`portable.rs`):
  - `portable::dir()` returns the exe dir when `portable.txt` exists next to the exe. Windows only.
  - `data_dir()` is `<exe dir>/data`, and `Manager::new` uses it for both data and config.
  - It disables the autostart sync (`lib.rs:174`) and the autostart plugin sync.
  - It handles in-place update extraction and replacement (`replace_files`, with `.mdm-old` backups), skipping the `data` folder.
- App data dirs (Tauri `identifier = com.multron.downloadmanager`, `productName = "Multron Download Manager"`, `mainBinaryName = multron-download-manager`):
  - `app_data_dir` and `app_config_dir` both resolve to `%APPDATA%\com.multron.downloadmanager` on Windows. `settings.json`, `downloads.json` and the others are in that single folder.
  - The WebView2 profile lives in `%LOCALAPPDATA%\com.multron.downloadmanager\EBWebView`.
  - Update downloads go to `app_cache_dir()\update`, or `<portable data>\update` for portable copies.
  - `restrict_to_user()` locks down permissions.
- Single instance: `tauri_plugin_single_instance`. The callback shows the main window and runs `handle_args`: `--setup-extensions`, `magnet:`, `*.torrent` and http(s) links. The plugin's mutex and window names are derived from the app identifier.
- Autostart: `tauri_plugin_autostart` with `MacosLauncher::LaunchAgent` and args `["--minimized"]`. At startup it syncs the OS state back into `settings.launchAtStartup`. The Windows Run value name is the product name (matches the installer's `{#AppName}`).
- Tray (`tray.rs`):
  - Tray id `main`, tooltip is "Multron Download Manager".
  - Menu: show, pause_all, resume_all, quit (labels from `i18n::t`, refreshed on language change).
  - A left-click (button up) shows the window.
  - There is an animated spinner badge and tray icon (`spinner.rs`, with a Windows taskbar overlay icon set on the main window).
- Close to tray:
  - `settings.closeToTray` defaults to true.
  - `lib.rs:243`: `CloseRequested` calls `prevent_close()` and `window.hide()`. It also emits `main-visibility(false)`. Resize and focus events re-report visibility.
  - `RunEvent::ExitRequested` with no exit code also calls `prevent_exit()`.
  - The WebView2 is paused and set to a low memory target while hidden (`set_webview_active`, `lib.rs:76`).
  - Quit paths are the tray "quit" item, `quit_app`, and `whenDone=quit`. All call `app.exit(0)`. Then `RunEvent::Exit` runs `mgr.shutdown()` and installs a ready update.
  - `startMinimized` or `--minimized` starts hidden.
- Capabilities (`src-tauri/capabilities/default.json`): windows `main`, `notice`, `ask-*`. Permissions include core default, window show, hide, close, destroy, set-size and set-always-on-top, dialog, opener, notification and autostart. New window labels would need adding here.

## 8. Strings that collide with an installed Multron

Counts are case-insensitive "multron" matches per file, excluding `node_modules`, lockfiles and the generated extension locales. Notable counts:
- `extension/content.css` 157
- `README.md` and `README.tr.md` 102 each
- `installer/windows/multron.iss` 91
- `src-tauri/src/selfupdate.rs` 60
- `frontend/src/components/SettingsView.svelte` 56
- `extension/content.js` 46
- `extension/background.js` 37
- `src-tauri/src/media.rs` 23 (mostly tests and env vars)
- `src-tauri/src/cloudscan.rs` 19
- `src-tauri/src/sandbox.rs` 15
- `src-tauri/src/nativehost.rs` 13
- `src-tauri/src/portable.rs` 9
- `src-tauri/src/manager/automation.rs` 9
- `scripts/build-windows.mjs` 9
- `src-tauri/tauri.conf.json` 8
- `src-tauri/src/browsers.rs` 8
- `src-tauri/src/manager.rs` 7
- `frontend/src/components/Dialogs.svelte` 6, `CloudScanWindow.svelte` 6, `DownloadItem.svelte` 5, `App.svelte` 5, `ExtensionSetup.svelte` 8, `lib/cloud.ts` 10, `lib/store.svelte.ts` 4
- Also hits in `src-tauri/src/remote_ui` (about 8), `flatpak.rs` 5, `Cargo.toml` 5, `security.rs` 4, `updates.rs` 3, `tray.rs` 3, `main.rs` 3, `engine/mod.rs` 3, `askwin.rs` 3, `bridge.rs` 2, `i18n.rs` 2
- Packaging: `multron-download-manager.xml`, `snap/`, `flatpak/`, `packaging/` (flathub, aur), `release-notes/*` (many)
- `lang/*.ini`: about 3273 matches in 36 files (`en.ini` and the others; a rebrand is a bulk replace of values plus keys, because the English text is the key).
- `extension/_locales/*/messages.json`: about 2013 matches in 36 files.

The important collisions, verbatim:

| Where | Value |
|---|---|
| `src-tauri/tauri.conf.json` (identifier) | `"identifier": "com.multron.downloadmanager"`, which decides `%APPDATA%\com.multron.downloadmanager`, `%LOCALAPPDATA%\com.multron.downloadmanager`, and the single-instance mutex |
| `tauri.conf.json` | `productName` and window titles "Multron Download Manager", `mainBinaryName` "multron-download-manager", `publisher` "Multron Community", `homepage`/`longDescription` |
| `src-tauri/Cargo.toml` | package `multron-download-manager`, lib name `multron_lib` (`main.rs` calls `multron_lib::nativehost` and `multron_lib::run()`), repository `Multron-Community/Multron-Download-Manager` |
| root `package.json`, `frontend/package.json` | names `multron-download-manager`, `multron-frontend` |
| `nativehost.rs:7-9` | `HOST_NAME = "com.multron.downloadmanager"`, `CHROMIUM_ID = "ielbgieljlboakmkjbcclbbcdamibmed"`, `FIREFOX_ID = "multron-dm@multron.community"` (the host name collides with an installed Multron in the shared HKCU native-host keys; the `native-host` dir is inside the identifier dir) |
| `extension/manifest.json` | `"key": "MIIBIjANBg..."` (pins the same Chrome extension id as Multron; a new key is needed, then update `CHROMIUM_ID`), name and homepage |
| `scripts/extension-builds.mjs:39-44` | gecko id `multron-dm@multron.community` |
| `installer/windows/multron.iss` | `AppId={{7E3C2B1A-4D5F-4B8E-9C1A-6F2D3E4B5A61}` (same uninstall key as Multron; must be regenerated), `AppDataId "com.multron.downloadmanager"`, `AppExe multron-download-manager.exe`, `OutputBaseFilename=Multron-Download-Manager-...`, ProgID `Multron.Torrent`, Run value name, the 6 NativeMessagingHosts keys, `RunOnceId: StopMultron`, `taskkill /IM` |
| `selfupdate.rs` and `updates.rs` | `REPO = "Multron-Community/Multron-Download-Manager"` (update check at `https://api.github.com/repos/{REPO}/releases/latest`), `MANIFEST_APP = "multron-download-manager"`, signed `update.json` and `update.json.sig` verified with the pinned ed25519 key `src-tauri/update-key.pub` (`include_str!`), asset name patterns `Multron-Download-Manager-*-x64-Setup.exe` and `*-portable.zip`, release-page URL. Debug-only env vars `MULTRON_UPDATE_API` and `MULTRON_UPDATE_PUBKEY`. The updater only trusts official GitHub release URLs (`official_only`), so it must be re-keyed or disabled for the fork |
| `engine/mod.rs:469` and `manager.rs:397` | `APP_USER_AGENT = "Multron-Download-Manager/<ver>"`; `search.rs:341` uses `"MultronDM"` |
| `cloudscan.rs:19-23` | Cloud scan endpoint `SERVER = "wss://api.viruskov.com/ws"`, `CLIENT = "MultronDownloadManager"`, env `MULTRON_CLOUD_SERVER`, UI text "Multron Cloud" (so scans go to a third-party backend operated for Multron; it is a telemetry-like endpoint to decide on) |
| `browsers.rs:35-37` | AMO page `https://addons.mozilla.org/firefox/addon/multron-download-manager/`, AMO API `.../addon/multron-download-manager`, XPI name `multron-download-manager-firefox.xpi` |
| `bridge.rs:164` | the ping returns `"name": "multron"` (the extension and `remote_ui` may check it) |
| `manager.rs:1433,1471` | backup `app: "multron-download-manager"` check (imports from Multron backups are accepted or rejected on this value); `extras.rs:433` `AUTO_BACKUP_PREFIX = "multron-backup-"` |
| `automation.rs:373` | Windows shutdown comment "Multron Download Manager: downloads finished" |
| `flatpak.rs`, `sandbox.rs`, `snap/`, `flatpak/`, `packaging/` | `io.github.Multron_Community.MultronDownloadManager`, `data/multron-download-manager` and so on. Linux-only; the repo's first-pass target is Windows |
| `tray.rs` | tooltip "Multron Download Manager" |
| `askwin.rs` and `notice.rs` | window titles "Multron Download Manager". Window labels are `ask-`, `notice` and `main`, which do not collide across installs |
| `extension/background.js`, `content.js`, `popup.js` | `NATIVE_HOST = 'com.multron.downloadmanager'`, context-menu ids `multron-*`, alarm names `multron-jobs` and `multron-ping`, runtime message `multron-fetch`, many UI strings and CSS classes (`content.css`: 157 matches; likely class and id prefixes that need renaming together with `content.js`) |
| `lib/store.svelte.ts` | `e.payload.tool.startsWith('Multron Download Manager')` decides whether a `tools://progress` event is the app self-update or a tool (coupled to the Rust `label` format `"Multron Download Manager <ver>"` at `selfupdate.rs:862`), and `localStorage` key `mdm-linkgrabber` |

Ports (collision with a running Multron on the same machine): bridge 6801 (`DEFAULT_BRIDGE_PORT`, user-changeable in settings, also default `port` in the extension), Click'n'Load 9666 (hardcoded), remote UI 6810, torrent port 22155. There are no named pipes or Windows named mutexes in the code beyond the single-instance plugin. The URL scheme is `magnet:` and the `.torrent` association, which the installer owns (in Windows ProgID `Multron.Torrent`), and not a custom scheme.

## 9. Engine (`src-tauri/src/engine/mod.rs`, 1984 lines)

- Probe (`probe()`, line 398): a GET with `Range: bytes=0-0`.
  - A 206 gives `resumable = true`, and `total` comes from `Content-Range`. A 200 gives `total` from Content-Length and `resumable = false`.
  - It also captures the final URL, filename (Content-Disposition, then URL, then a MIME guess for the extension) and content type.
  - `validator` is the strong ETag, else Last-Modified, else None (weak `W/` ETags are ignored). `probe_with_fallback` is at line 471.
- Connection count (set up in `manager.rs:2518-2554` and the media path `4300-4360`):
  - Base is `rec.threads`, which defaults to `settings.threads` (default 8, clamped 1..100).
  - Per-host overrides are `serverExceptions[].connections` and `siteLimits[].maxConnections` (cap).
  - If `autoConnections` (default true) with no site cap or exception, the engine can grow. `Progress::allow_growth(GROW_CAP.max(threads))` with `GROW_CAP = 64`. The `Grower` (line 640) measures throughput every 1.5 s and raises the target by `grow_step` (doubling below 16, otherwise +50%) only if the gain is at least 10% (and grows toward 50% of the added share); otherwise it reverts and stops growing. It does not grow when limited by a speed limiter, or when less than 32 MB is left.
  - `fastStartBigFiles` (default true, `fastStartMinMb` 32) starts at `max(threads, FAST_START=16)` for large resumable files when connections are at default and no limiter is active (`fast_start()`, line 648).
  - `spreadConnections` spreads connections over resolved IPs through `SpreadResolver`. `replaceSlowConnections` drops a slow connection (`SLOW_*` constants).
- Single vs segmented (`run()`, line 554): `resumable && total known` runs `run_segmented`; otherwise `run_single`, which makes one connection with no resume, writing to a created `.part` file.
- Segmented path (`run_segmented`, line 737):
  - Opens (or creates) one `<final>.part` file (`util::part_path` adds `.part`) and preallocates it to `total`. On Windows it first marks it sparse then `set_len`; elsewhere `fs4 allocate` with a `set_len` fallback. `ensure_space` checks free disk first.
  - So it is a single preallocated file with positional writes (`SegWriter`, buffer `FLUSH_AT = 1 MiB`), not many temporary part files that get merged. The only exception is media format downloads, which use `.<id>.f<format>.mdmpart` scratch files that yt-dlp output then merges.
- Segment splitting and work stealing:
  - `Progress.segs` is a `Vec<Seg {start,end,pos,written,busy,since}>`. `init_segments` creates initial segments of at least `MIN_INITIAL_SEGMENT` (1 MiB).
  - When a worker is idle it steals work via `split_plan` (line 115): it picks the busy segment with the longest ETA and takes the tail share proportional to its own relative speed (min `MIN_STEAL` 64 KiB, `MIN_SPLIT` 256 KiB when speeds are unknown). The split is skipped if the remaining time is under `MIN_GAIN_SECS` (0.5 s).
  - `Progress::steal` is at line 295-306. Each worker fetches with `Range: bytes=start-end-1`, optionally capped by `max_request`.
- Range, ETag and If-Range handling (`fetch_segment`, line 929):
  - It sends `If-Range: <validator>` when known. A 200 response with `If-Range` set means "the file changed on the server; restart the download". A 200 without it means "server ignored the range request".
  - Responses are validated: `Content-Range` start must equal the requested offset, and if the total in `Content-Range` differs from the known total it fails with "the file size changed on the server".
  - 429/503-style statuses with Retry-After use `host_wait`, up to `MAX_HOST_WAIT = 900` s (the manager shows `phase = "waiting for host"`).
  - Retries per segment follow `settings.retries` (default 6). `STALL_AFTER` is 3 s.
- Resume persistence: `rec.segments` (`[{start,end,pos}]`) and `downloaded` are saved into `downloads.json`.
  - On resume (`manager.rs:2506-2530`), segments are reused only when the `.part` file exists with `len == total`, the stored `validator` matches the freshly probed one, `total` matches, and `probe.resumable` is true. Otherwise the `.part` file is deleted and the download restarts at 0.
- Other: speed limiting is `engine/limiter.rs`, a token bucket (`Limiter`). Global and per-download limiters are both in `Job.limiters`, so `speedLimit` KiB per download, `siteLimits[].speedKb`, and alt-speed apply together. A `ChunkTransform` hook (for example decryption) applies per chunk. After download, hash verification (`hashState`, `sha256Expected`) and finalizing renames `.part` to the final name through `unique_path`.

Key file index:
- Commands: `src-tauri/src/commands.rs` and `lib.rs:259-406`.
- Events and constants: `manager.rs:66-72`.
- Models: `model.rs`, `settings.rs`.
- Frontend API and types: `frontend/src/lib/api.ts`, `frontend/src/types.ts`.
- Bridge and extension: `bridge.rs`, `nativehost.rs`, `browsers.rs`, `extension/background.js`, `extension/manifest.json`.
- Installer and build: `installer/windows/multron.iss`, `scripts/build-windows.mjs`, `scripts/extension-builds.mjs`, `scripts/build-frontend.mjs`.