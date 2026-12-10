export type Status = 'queued' | 'active' | 'paused' | 'completed' | 'failed';
export type Kind = 'http' | 'media' | 'torrent';
export type Category = 'video' | 'music' | 'documents' | 'archives' | 'programs' | 'images' | 'other';
export type HashState = 'none' | 'pending' | 'verifying' | 'ok' | 'mismatch' | 'computed';

export type StatusFilter = 'all' | Status;
export type KindFilter = 'all' | Kind;
export type CategoryFilter = 'all' | Category | `custom:${string}`;

export interface Segment {
  start: number;
  end: number;
  pos: number;
}

export interface TorrentFile {
  name: string;
  length: number;
  included: boolean;
}

export interface Download {
  id: string;
  kind: Kind;
  url: string;
  name: string;
  dir: string;
  category: Category;
  status: Status;
  total: number | null;
  downloaded: number;
  threads: number;
  resumable: boolean;
  segments: Segment[];
  createdAt: number;
  completedAt: number | null;
  error: string | null;
  referrer: string | null;
  speedLimit: number;
  queueOrder: number;
  queuePos: number | null;
  /** 1 high, 0 normal, -1 low */
  priority: number;
  /** Named queue id; absent = main queue. */
  queue?: string | null;
  /** Browser that sent the download (chrome, edge, firefox, brave, opera, operagx). */
  browser?: string | null;
  media: {
    quality: string;
    playlist: boolean;
    thumbnail: string | null;
    files: string[];
  } | null;
  torrent: {
    infoHash: string | null;
    source: string;
    torrentFile: string | null;
    onlyFiles: number[] | null;
    files: TorrentFile[];
    uploaded: number;
    trackers: string[];
    userPaused: boolean;
  } | null;
  sha256Expected: string | null;
  sha256Actual: string | null;
  hashState: HashState;
  archive?: ArchivePick | null;
  scanState: '' | 'scanning' | 'clean' | 'threat' | 'skipped' | 'marked';
  scanDetail?: string | null;
  typeMismatch?: boolean;
  later?: boolean;
  loginUser?: string;
  tags?: string[];
  note?: string;
  categoryOverride?: string | null;
  /** The link expired and no fresh one was found: starting the download again in the browser continues it. */
  linkExpired?: boolean;
  mirrors?: string[];
  signature?: string;
  extractState?: '' | 'waiting' | 'extracting' | 'done' | 'password' | 'choose' | 'failed';
  extractDetail?: string | null;
  speed: number;
  eta: number | null;
  connections: number;
  uploadSpeed: number;
  peers: number;
  seeding: boolean;
  phase: string | null;
  itemIndex: number | null;
  itemCount: number | null;
  toolName: string | null;
  toolDownloaded: number;
  toolTotal: number | null;
  extractDone?: number;
  extractTotal?: number;
  extractFiles?: number;
  extractFilesTotal?: number;
  extractFile?: string | null;
  extractSpeed?: number;
  extractEta?: number | null;
  extractIndex?: number;
  extractCount?: number;
}

/** A named download queue (the main queue is implicit and uses the global queue settings). */
export interface QueueDef {
  id: string;
  name: string;
  maxConcurrent: number;
  scheduleEnabled: boolean;
  start: string;
  stopEnabled: boolean;
  stop: string;
  days: number[];
}

export interface Settings {
  queues: QueueDef[];
  /** Look of the download windows: the user's browser, or Segirt's own. */
  windowStyle: 'browser' | 'segirt';
  language: string;
  theme: 'system' | 'dark' | 'light';
  accentColor: string;
  transparency: boolean;
  backdropMaterial: string;
  transparencyLevel: number;
  downloadDir: string;
  organizeByCategory: boolean;
  accentCustom: string;
  accentContrast: 'auto' | 'exact';
  accentText: string;
  buttonColor: string;
  glassEffect: boolean;
  hoverGlow: boolean;
  clickRipple: boolean;
  stateGlow: boolean;
  motion: 'on' | 'system' | 'off';
  effectsOff: string[];
  headingColor: string;
  lightBrightness: number;
  darkBrightness: number;
  torrentDir: string;
  torrentStartPaused: boolean;
  torrentSkipEnabled: boolean;
  torrentSkipPatterns: string;
  torrentDeleteWatched: boolean;
  preventSleep: boolean;
  openFolderWhenDone: boolean;
  autoRetryMinutes: number;
  autoRetryMax: number;
  autoClearDays: number;
  minFreeGb: number;
  backgroundImage: string;
  backgroundOpacity: number;
  backgroundBlur: number;
  backgroundBlurOn: boolean;
  mediaAvailableQualities: boolean;
  mediaPreloadSizes: boolean;
  mediaReuseInfo: boolean;
  replaceSlowConnections: boolean;
  spreadConnections: boolean;
  autoConnections: boolean;
  fastStartBigFiles: boolean;
  fastStartMinMb: number;
  quickSmallFiles: boolean;
  clickNLoad: boolean;
  clickNLoadKnownOnly: boolean;
  checkRealType: boolean;
  askForPrograms: boolean;
  torEnabled: boolean;
  torProxy: string;
  torBlockTorrents: boolean;
  proxyMode: 'off' | 'system' | 'manual';
  proxyType: 'http' | 'https' | 'socks4' | 'socks5' | 'socks5h';
  proxyHost: string;
  proxyPort: number;
  proxyUser: string;
  proxyPassword: string;
  proxyBypass: string;
  dnsMode: 'system' | 'custom';
  dnsProvider: string;
  dnsCustom: DnsEntry[];
  bindAddress: string;
  remoteEnabled: boolean;
  remotePort: number;
  remotePassword: string;
  remoteLan: boolean;
  remoteAllowAdd: boolean;
  remoteAllowDelete: boolean;
  privacyNoReferrer: boolean;
  privacyClearFinishedOnExit: boolean;
  privacyClearCookiesOnExit: boolean;
  privacyForgetLinkgrabber: boolean;
  captchaOpenBrowser: boolean;
  virustotalKey: string;
  schedulerEnabled: boolean;
  soundOnComplete: boolean;
  soundOnFail: boolean;
  schedulerStart: string;
  schedulerStopEnabled: boolean;
  schedulerStop: string;
  schedulerDays: number[];
  schedulerScope: 'later' | 'all';
  siteLogins: SiteLogin[];
  siteLimits: SiteLimit[];
  serverExceptions: ServerException[];
  fileRules: FileRule[];
  /** Leave just enough of the line for calls, music, videos and games. */
  smartShare: boolean;
  /** The line's learned top download rate, bytes per second. */
  lineCapacity: number;
  /** Per game exe: "pause", "slow" or "keep". */
  shareGameChoices: Record<string, string>;
  /** Library rule suggestions the user turned down ("host:example.com", "ext:pdf"). */
  ruleHintsDismissed?: string[];
  historyEnabled: boolean;
  historyWarn: boolean;
  showStats: boolean;
  showHistory: boolean;
  showTags: boolean;
  sidebarLayout: SidebarGroup[];
  sidebarHidden: string[];
  sidebarContextMenu: boolean;
  rememberDir: boolean;
  rememberedDir: string;
  askRememberFinish: boolean;
  askOpenFile: boolean;
  askOpenFolder: boolean;
  askCloseWindow: boolean;
  progressWindow: boolean;
  siteOptions: boolean;
  siteRules: SiteRule[];
  autoBackup: boolean;
  autoBackupCount: number;
  autoBackupUnit: 'day' | 'week' | 'month' | 'year';
  autoBackupDir: string;
  autoBackupKeep: number;
  shortcutsEnabled: boolean;
  privacyGpc: boolean;
  privacyHideNames: boolean;
  privacyClearHistoryOnExit: boolean;
  checkSignatures: boolean;
  loginsAuto: boolean;
  virustotalButton: boolean;
  captchaSound: boolean;
  captchaNotice: boolean;
  captchaAutoRetry: boolean;
  captchaRetrySecs: number;
  captchaTimeoutSecs: number;
  autoExtract: boolean;
  extractSubfolder: boolean;
  extractDeleteArchives: boolean;
  archiveAfterExtract: 'keep' | 'recycle' | 'delete' | 'shred';
  extractPasswords: string[];
  extractAskPassword: boolean;
  httpsOnly: boolean;
  blockInsecurePrograms: boolean;
  blockPrivateLinks: boolean;
  askBeforeOpeningFiles: boolean;
  skipTorrentPrograms: boolean;
  warnDisguisedNames: boolean;
  sidebarShortcuts: 'list' | 'tiles';
  roundedCorners: boolean;
  deleteFilesByDefault: boolean;
  shredDownloads: boolean;
  shredPasses: number;
  clipboardMonitor: boolean;
  categoryFolders: Record<string, string>;
  customCategories: CustomCategory[];
  categoryExtensions: Record<string, string[]>;
  categoryOrder: string[];
  categoryFolderLanguage: string;
  categoryLanguageAsked: string;
  closeToTray: boolean;
  startMinimized: boolean;
  launchAtStartup: boolean;
  notifications: boolean;
  resumeOnStartup: boolean;
  checkUpdatesOnStartup: boolean;
  autoUpdate: boolean;
  threads: number;
  maxConcurrent: number;
  sequential: boolean;
  speedLimit: number;
  fullSpeedWhenAway: boolean;
  pauseOnBattery: boolean;
  pauseOnMetered: boolean;
  dataCapGb: number;
  awayMinutes: number;
  retries: number;
  userAgent: string;
  askSha256: boolean;
  autoDetectSha256: boolean;
  bridgeEnabled: boolean;
  bridgePort: number;
  confirmBrowserDownloads: boolean;
  ytdlpAutoUpdate: boolean;
  ffmpegAutoUpdate: boolean;
  denoAutoUpdate: boolean;
  mediaQuality: string;
  mediaContainer: string;
  cookiesFromBrowser: string;
  embedMetadata: boolean;
  embedThumbnail: boolean;
  torrentPort: number;
  torrentDht: boolean;
  torrentUpnp: boolean;
  torrentUtp: boolean;
  torrentPeerLimit: number;
  torrentPublicTrackers: boolean;
  torrentDownloadLimit: number;
  torrentUploadLimit: number;
  seedAfterComplete: boolean;
  seedRatio: number;
  seedTimeLimit: number;
  seedLimitAction: 'pause' | 'remove' | 'delete';
  torrentMaxActiveDownloads: number;
  torrentMaxActiveSeeds: number;
  altSpeedEnabled: boolean;
  /** Slow mode ends by itself at this time (ms); 0 = until turned off. */
  altSpeedUntil: number;
  altDownloadLimit: number;
  altUploadLimit: number;
  altScheduleEnabled: boolean;
  altScheduleFrom: string;
  altScheduleTo: string;
  altScheduleDays: number[];
  watchFolderEnabled: boolean;
  watchFolder: string;
  rssEnabled: boolean;
  rssInterval: number;
  rssFeeds: RssFeed[];
  rssRules: RssRule[];
  onCompleteCommand: string;
  markDownloads: boolean;
  askBeforeStartingPrograms: boolean;
  fullscreenVideoButton: boolean;
  downloadNotices: boolean;
  inAppNotices: boolean;
  whenDone: 'nothing' | 'sleep' | 'shutdown' | 'restart' | 'quit';
  extraTrackers: string[];
  torrentProxy: string;
  torrentBindInterface: string;
  torrentIpv4Only: boolean;
  torrentLsd: boolean;
  torrentDisableTrackers: boolean;
  torrentHideClient: boolean;
  torrentScrape: boolean;
  ipFilterEnabled: boolean;
  ipFilterAllowMode: boolean;
  ipFilterSource: string;
  ipFilterSourceV6: string;
  ipFilterManual: string;
  ipFilterReloadDays: number;
  torrentEnabled: boolean;
  mediaEnabled: boolean;
  tlsAcceptInvalidCerts: boolean;
  blockInsecureRedirects: boolean;
  bridgeRequirePairing: boolean;
  trustedExtensions: string[];
  extensionSetupDone: boolean;
}

export interface BrowserCookie {
  name: string;
  value: string;
  domain: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  expirationDate?: number;
}

export interface VtResult {
  state: 'found' | 'not_found' | 'queued';
  name: string;
  sha256: string;
  link: string;
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
  engines: number;
  label: string | null;
}

export interface CaptchaRequest {
  id: number;
  url: string;
  site: string;
  kind: string;
  download: string | null;
  createdAt: number;
}

export interface DnsEntry {
  name: string;
  servers: string;
}

export interface DnsPreset {
  id: string;
  name: string;
  servers: string;
  note: string;
}

export interface DnsTestResult {
  id: string;
  ms: number | null;
  answered: number;
  asked: number;
}

export interface ServerException {
  host: string;
  connections: number;
  enabled: boolean;
}

export interface SiteLimit {
  host: string;
  speedKb: number;
  maxConnections: number;
  enabled: boolean;
}

export interface FileRule {
  enabled: boolean;
  field: 'host' | 'ext' | 'name';
  pattern: string;
  action: 'move' | 'rename';
  target: string;
}

export interface HistoryItem {
  id: string;
  name: string;
  url: string;
  size: number | null;
  kind: string;
  host: string;
  dir: string;
  at: number;
  /** Page the download started from; empty when only the file link is known. */
  page?: string;
  category?: string;
  /** Category the user picked for it, if any. */
  custom?: string;
  /** Last known location of the file. */
  path?: string;
  thumbnail?: string | null;
}

/** A library file that can probably go, and why. */
export interface CleanupItem {
  id: string;
  name: string;
  path: string;
  size: number;
  at: number;
  /** installed: its program is on this PC; extracted: its contents sit next to it; old: big and months old. */
  reason: 'installed' | 'extracted' | 'old';
  /** The installed program, or the folder the archive was extracted to. */
  detail: string;
}

/** A file rule the library suggests after seeing where the user moves files. */
export interface RuleHint {
  key: string;
  field: 'host' | 'ext';
  pattern: string;
  target: string;
  count: number;
}

/** Where a library file is now: "moved" means it was just found in another folder. */
export interface LibraryFileState {
  id: string;
  state: 'here' | 'moved' | 'missing' | 'trashed';
  path: string;
}

export interface SiteLogin {
  host: string;
  user: string;
  password: string;
  kind: 'basic' | 'bearer';
  subdomains: boolean;
  enabled: boolean;
}

export interface AddRequest {
  /** Browser the extension runs in (sent by the extension). */
  browser?: string | null;
  /** Named queue id (settings.queues); absent = main queue. */
  queue?: string | null;
  allowDuplicate?: boolean;
  later?: boolean;
  mirrors?: string[];
  tags?: string[];
  loginUser?: string | null;
  loginPassword?: string | null;
  rememberLogin?: boolean;
  url: string;
  kind?: string | null;
  dir?: string | null;
  filename?: string | null;
  threads?: number | null;
  quality?: string | null;
  container?: string | null;
  playlist?: boolean;
  stream?: boolean;
  referrer?: string | null;
  userAgent?: string | null;
  cookies?: BrowserCookie[];
  startPaused?: boolean;
  speedLimit?: number | null;
  sha256?: string | null;
  torrentFile?: string | null;
  onlyFiles?: number[] | null;
  pageTitle?: string | null;
  thumbnail?: string | null;
  total?: number | null;
  infoHash?: string | null;
  trackers?: string[];
  note?: string;
  autoExtract?: boolean | null;
  extractPassword?: string | null;
  archive?: ArchivePick | null;
  archiveFolders?: boolean;
}

export type ArchiveFormat = 'zip' | 'iso' | 'udf' | 'tar' | 'rar' | 'sevenzip';

export interface ArchiveEntry {
  path: string;
  dir: boolean;
  size: number;
  modified: number | null;
  method: 'stored' | 'deflate' | 'deflate64' | 'sevenzip' | 'unsupported';
  offset: number;
  fetch: number;
  crc: number | null;
  localHeader: boolean;
  block: number | null;
  index: number | null;
  shared: number;
  problem: 'encrypted' | 'solid' | 'method' | 'fragmented' | 'link' | null;
}

export interface ArchiveListing {
  format: ArchiveFormat;
  url: string;
  size: number;
  entries: ArchiveEntry[];
  truncated: boolean;
  solid: boolean;
}

export interface ArchivePick {
  format: ArchiveFormat;
  archiveSize: number;
  entry: ArchiveEntry;
}

export interface FoundLink {
  url: string;
  tag: string;
  text: string | null;
}

export interface PageScan {
  url: string;
  title: string | null;
  isFile: boolean;
  contentType: string | null;
  links: FoundLink[];
}

export interface Podcast {
  name: string;
  author: string;
  feedUrl: string;
  artwork: string | null;
  episodes: number | null;
}

export interface BackupFile {
  path: string;
  name: string;
  created: number;
  size: number;
}

export interface SiteRule {
  enabled: boolean;
  name: string;
  host: string;
  pattern: string;
  onlyRule: boolean;
  follow: boolean;
  onAdd: boolean;
}

export interface SidebarGroup {
  id: string;
  title: string;
  items: string[];
  collapsed: boolean;
}

export interface ProbeInfo {
  kind: Kind;
  url: string;
  filename: string | null;
  total: number | null;
  resumable: boolean;
  service: string | null;
  contentType: string | null;
  sha256: string | null;
  sha256Source: string | null;
  error: string | null;
}

export interface MediaInfo {
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  site: string | null;
  heights: number[];
  audioOnly?: boolean;
  isPlaylist: boolean;
  entries: number | null;
  filesize: number | null;
  sizes: Record<string, { size: number; exact: boolean }>;
}

export interface TorrentPreview {
  infoHash: string;
  name: string;
  total: number;
  files: TorrentFile[];
  trackers: string[];
  private: boolean;
  pieceLength: number | null;
  comment: string | null;
}

export interface SourceRow {
  kind: string;
  details: string;
  status: string;
  peers: number | null;
  seeds: number | null;
  leechers: number | null;
  completed: number | null;
  next: number | null;
  interval: number | null;
  error?: string | null;
}

export interface PeerRow {
  addr: string;
  client: string | null;
  state: string;
  connection: string | null;
  downloaded: number;
  uploaded: number;
  errors: number;
}

export interface TorrentDetails {
  info: {
    infoHash: string;
    name: string;
    total: number;
    pieceLength: number | null;
    pieces: number;
    private: boolean;
    comment: string | null;
    createdBy: string | null;
    creationDate: number | null;
    savePath: string;
    magnet: string;
    trackers: string[];
  };
  files: { index: number; name: string; length: number; included: boolean; progress: number }[];
  peers: PeerRow[];
  pieces: { count: number; have: string } | null;
  sources: SourceRow[];
  state: string;
  error: string | null;
  downloadSpeed: number;
  uploadSpeed: number;
  uploaded: number;
  progress: number;
}

export interface SessionStatus {
  running: boolean;
  downloadSpeed: number;
  uploadSpeed: number;
  peers: number;
  dhtEnabled: boolean;
  dhtNodes: number | null;
  listenPort: number | null;
  warning: string | null;
}

export interface GlobalStats {
  downloadSpeed: number;
  uploadSpeed: number;
  active: number;
  queued: number;
  torrent: SessionStatus | null;
  altSpeed: boolean;
  away?: boolean;
  /** Bytes downloaded this month (approximate), for the monthly limit. */
  monthBytes?: number;
  /** Windows reports the connection as metered. */
  metered?: boolean;
  /** Room left on the line for what the user is doing (calls, music, video, a game). */
  share?: ShareView;
}

/** Something the user is doing that needs part of the line. */
export interface ShareActivity {
  kind: 'call' | 'music' | 'video';
  app: string;
  /** Bytes per second it needs. */
  need: number;
}

export interface ShareView {
  /** Downloads' and uploads' limits now, bytes per second; null = not held back. */
  limit: number | null;
  upLimit: number | null;
  /** The line's quiet round trip and the current one, milliseconds (while something needs the line). */
  baseMs: number | null;
  nowMs: number | null;
  activities: ShareActivity[];
  /** The running game and the choice for it ("pause", "slow", "keep"; "" = not answered). */
  game: [string, string] | null;
}

export interface ToolStatus {
  ytdlpInstalled: boolean;
  ytdlpVersion: string | null;
  ytdlpPath: string;
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  ffmpegManaged: boolean;
  ffmpegAutoInstall: boolean;
  denoAvailable: boolean;
  denoManaged: boolean;
  denoVersion: string | null;
  denoAutoInstall: boolean;
}

export interface ToolProgress {
  tool: string;
  downloaded: number;
  total: number | null;
  speed: number;
  done: boolean;
}

export interface ComponentUpdate {
  id: 'ytdlp' | 'ffmpeg' | 'deno';
  installed: string | null;
  latest: string | null;
  updateAvailable: boolean;
  managed: boolean;
  path: string | null;
  error: string | null;
}

export interface UpdateReport {
  components: ComponentUpdate[];
  checkedAt: number;
}

export interface FilterStatus {
  rules: number;
  loadedAt: number | null;
  error: string | null;
}

export interface BridgeStatus {
  running: boolean;
  port: number;
  error: string | null;
}

export interface CustomCategory {
  name: string;
  extensions: string[];
  folder: string;
  icon?: string;
}

export interface CategoryLanguage {
  from: string;
  to: string;
  folders: [string, string][];
}

export type Pending =
  | ({ type: 'categoryLanguage' } & CategoryLanguage)
  | { type: 'add'; request: AddRequest }
  | { type: 'duplicate'; request: AddRequest; existing: Duplicate }
  | { type: 'pair'; origin: string }
  | { type: 'openTorrent'; path: string }
  | { type: 'setupExtensions' }
  | { type: 'batch'; batch: PageBatch };

export interface Bootstrap {
  settings: Settings;
  downloads: Download[];
  version: string;
  platform: string;
  arch: string;
  dataDir: string;
  toolsDir: string;
}

export interface Browser {
  id: string;
  name: string;
  engine: 'chromium' | 'firefox';
  path: string;
  extensionsPage: string;
}

export interface BatchItem {
  url: string;
  kind: 'media' | 'auto' | 'torrent' | string;
  mediaType: 'video' | 'image' | 'audio' | 'file' | 'post' | string;
  name?: string | null;
  filename?: string | null;
  thumbnail?: string | null;
  referrer?: string | null;
}

/** A phone or tablet paired with the remote control (never carries its secret). */
export interface RemoteDevice {
  id: string;
  name: string;
  created: number;
  lastSeen: number | null;
  /** False until the pairing QR code was scanned; unused codes expire after 10 minutes. */
  used: boolean;
}

export interface PageBatch {
  pageUrl: string;
  pageTitle?: string | null;
  items: BatchItem[];
  userAgent?: string | null;
  cookies?: BrowserCookie[];
  /** Archive passwords the page sent along (Click'n'Load); saved only when the batch is added. */
  passwords?: string[];
}

export interface RssFeed {
  url: string;
  name: string;
  enabled: boolean;
}

export interface RssRule {
  name: string;
  enabled: boolean;
  mustContain: string;
  mustNotContain: string;
  useRegex: boolean;
  feeds: string[];
  saveDir: string;
  startPaused: boolean;
}

export interface RssItem {
  id: string;
  title: string;
  download: string;
  page?: string | null;
  published?: string | null;
  size?: number | null;
}

export interface FeedView {
  url: string;
  name: string;
  enabled: boolean;
  state: { title?: string | null; items: RssItem[]; error?: string | null; updated?: number | null };
  downloaded: string[];
}

export interface Duplicate {
  id: string;
  name: string;
  status: Status;
  previous?: boolean;
  at?: number | null;
}

export interface PowerCountdown {
  action: 'sleep' | 'shutdown' | 'restart' | 'quit' | string;
  deadlineMs: number;
  seconds: number;
  dryRun: boolean;
}

export interface Notice {
  id: number;
  kind: string;
  title: string;
  body: string;
  download: string | null;
  tone: 'accent' | 'ok' | 'warn' | 'bad';
}
