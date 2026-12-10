pub mod limiter;

use std::fs::{File, OpenOptions};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Context, Result};
use futures_util::StreamExt;
use parking_lot::Mutex;
use reqwest::header::{
    HeaderMap, CONTENT_DISPOSITION, CONTENT_RANGE, CONTENT_TYPE, ETAG, IF_RANGE, LAST_MODIFIED,
    RANGE,
};
use reqwest::{Client, StatusCode};
use tokio::io::AsyncWriteExt;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

use crate::model::SegmentState;
use crate::util;
use limiter::Limiter;

const MIN_SPLIT: u64 = 256 * 1024;
const MIN_STEAL: u64 = 64 * 1024;
const RATE_AFTER: f64 = 1.0;
const MIN_GAIN_SECS: f64 = 0.5;
const STALL_AFTER: Duration = Duration::from_secs(3);
const MIN_INITIAL_SEGMENT: u64 = 1024 * 1024;
const FLUSH_AT: usize = 1024 * 1024;
const SLOW_AFTER: f64 = 6.0;
const SLOW_SHARE: f64 = 0.3;
const SLOW_MIN_LEFT: u64 = 4 * 1024 * 1024;
const SLOW_CHECK_EVERY: Duration = Duration::from_secs(2);
const GROW_WINDOW: Duration = Duration::from_millis(1500);
const GROW_SETTLE: Duration = Duration::from_millis(500);
const GROW_WARMUP: u32 = 2;
const GROW_SHARE: f64 = 0.5;
const GROW_MIN_GAIN: f64 = 1.1;
const GROW_DOUBLE_BELOW: u32 = 16;
const KEEP_TRYING_AFTER: u64 = 4 * 1024 * 1024;
const GROW_MIN_LEFT: u64 = 32 * 1024 * 1024;
pub const GROW_CAP: u32 = 64;
pub const FAST_START: u32 = 16;
/// After a site refused a connection (429/503), one connection is tried again after this long;
/// the wait doubles while the site keeps refusing, up to REGAIN_MAX. A site that limits
/// requests per second refills its allowance within about a second.
const REGAIN_AFTER: Duration = Duration::from_secs(1);
const REGAIN_MAX: Duration = Duration::from_secs(30);
/// A regained connection counts as accepted once it streams, or when it was not refused
/// within REGAIN_SETTLE. After an accepted one the next is tried REGAIN_NEXT later.
const REGAIN_SETTLE: Duration = Duration::from_secs(3);
const REGAIN_NEXT: Duration = Duration::from_millis(200);
const REGAIN_MIN_LEFT: u64 = 4 * 1024 * 1024;

pub static REPLACE_SLOW: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

pub struct SpreadResolver {
    turn: std::sync::atomic::AtomicUsize,
    spread: bool,
    servers: Arc<Vec<std::net::IpAddr>>,
}

impl Default for SpreadResolver {
    fn default() -> Self {
        Self::new(true, Vec::new())
    }
}

impl SpreadResolver {
    pub fn new(spread: bool, servers: Vec<std::net::IpAddr>) -> Self {
        Self {
            turn: std::sync::atomic::AtomicUsize::new(0),
            spread,
            servers: Arc::new(servers),
        }
    }
}

impl reqwest::dns::Resolve for SpreadResolver {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let turn = self.turn.fetch_add(1, Ordering::Relaxed);
        let host = name.as_str().to_string();
        let spread_on = self.spread;
        let servers = self.servers.clone();
        Box::pin(async move {
            let mut addrs = crate::net::lookup(&host, &servers)
                .await
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error + Send + Sync>)?;
            if spread_on {
                spread(&mut addrs, turn);
            }
            Ok(Box::new(addrs.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

fn spread(addrs: &mut [std::net::SocketAddr], turn: usize) {
    let Some(first) = addrs.first().map(|a| a.is_ipv4()) else {
        return;
    };
    let same = addrs.iter().take_while(|a| a.is_ipv4() == first).count();
    if same > 1 {
        addrs[..same].rotate_left(turn % same);
    }
}

#[derive(Clone, Copy, Debug)]
struct Seg {
    start: u64,
    end: u64,
    pos: u64,
    written: u64,
    busy: bool,
    since: Option<(Instant, u64)>,
}

fn seg_rate(s: &Seg, now: Instant, after: f64) -> Option<f64> {
    let (at, from) = s.since?;
    let secs = now.duration_since(at).as_secs_f64();
    (secs >= after).then(|| s.pos.saturating_sub(from) as f64 / secs)
}

fn split_plan(segs: &[Seg], now: Instant, thief: Option<f64>) -> Option<(usize, u64)> {
    let measured: Vec<f64> = segs
        .iter()
        .filter(|s| s.busy)
        .filter_map(|s| seg_rate(s, now, RATE_AFTER))
        .collect();
    let typical =
        (!measured.is_empty()).then(|| measured.iter().sum::<f64>() / measured.len() as f64);
    let taker = thief.or(typical);
    segs.iter()
        .enumerate()
        .filter(|(_, s)| s.busy)
        .filter_map(|(i, s)| {
            let remaining = s.end.saturating_sub(s.pos);
            let own = seg_rate(s, now, RATE_AFTER).or(typical);
            let keep = match (own, taker) {
                (Some(v), Some(t)) if v + t > 0.0 => {
                    if remaining < 2 * MIN_STEAL || remaining as f64 / v.max(1.0) < MIN_GAIN_SECS {
                        return None;
                    }
                    ((remaining as f64 * v / (v + t)) as u64)
                        .clamp(MIN_STEAL, remaining - MIN_STEAL)
                }
                _ if remaining >= 2 * MIN_SPLIT => remaining / 2,
                _ => return None,
            };
            let eta = remaining as f64 / own.unwrap_or(1.0).max(1.0);
            Some((i, s.pos + keep, eta))
        })
        .max_by(|a, b| a.2.total_cmp(&b.2))
        .map(|(i, at, _)| (i, at))
}

/// A free segment nobody has touched; a connection streaming right before it may take it over.
fn untouched(s: &Seg) -> bool {
    !s.busy && s.end > s.start && s.pos == s.start && s.written == s.start
}

/// The non-empty segment that ends where `s` starts.
fn before<'a>(segs: &'a [Seg], s: &Seg) -> Option<&'a Seg> {
    segs.iter().find(|b| b.end == s.start && b.end > b.start)
}

/// The free segment a new connection should start on. A connection that reaches the end of its
/// segment carries on into the untouched one behind it (`extend`), so a run of untouched free
/// segments behind a busy or free one will be read without a new request. A segment nothing
/// leads into is taken first; otherwise the new connection starts halfway into the longest run,
/// leaving its first half to the connection already headed there. Starting right behind a
/// streaming connection would cut it short and cost one more request for every segment, which
/// a site that limits requests per second answers with 429.
fn pick_free(segs: &[Seg]) -> Option<usize> {
    let free = |s: &Seg| !s.busy && s.pos < s.end;
    let fed = |s: &Seg| untouched(s) && before(segs, s).is_some_and(|b| b.busy || free(b));
    let heads = segs.iter().enumerate().filter(|(_, s)| free(s) && !fed(s));
    if let Some((i, _)) = heads.min_by_key(|(_, s)| s.start) {
        return Some(i);
    }
    let mut best: Option<(u64, usize)> = None;
    for (i, s) in segs.iter().enumerate() {
        if !(free(s) && before(segs, s).is_some_and(|b| b.busy)) {
            continue;
        }
        let mut run = vec![i];
        let mut end = s.end;
        while let Some(j) = segs.iter().position(|n| n.start == end && untouched(n)) {
            run.push(j);
            end = segs[j].end;
        }
        let bytes = end - s.start;
        if best.is_none_or(|(b, _)| bytes > b) {
            best = Some((bytes, run[run.len() / 2]));
        }
    }
    best.map(|(_, i)| i)
        .or_else(|| segs.iter().position(free))
}

pub struct Progress {
    segs: Mutex<Vec<Seg>>,
    total: AtomicU64,
    pub received: AtomicU64,
    single_pos: AtomicU64,
    pub connections: AtomicU32,
    pub target: AtomicU32,
    ceiling: AtomicU32,
    working: AtomicU32,
    proven: AtomicU32,
    /// Connections the download had before the site first refused one (0 = never refused).
    wanted: AtomicU32,
    /// How many connections the site has refused so far.
    refusals: AtomicU32,
    /// Connections whose response is open and streaming right now.
    streaming: AtomicU32,
    /// Segment offsets known to be on disk (taken before the last `sync_data`).
    /// While a download runs, these are what gets saved, so a power cut never
    /// leaves saved offsets ahead of the data. `None` = the live offsets are safe.
    durable: Mutex<Option<Vec<SegmentState>>>,
}

impl Progress {
    pub fn new(total: Option<u64>, saved: &[SegmentState], threads: u32) -> Arc<Self> {
        let segs = saved
            .iter()
            .filter(|s| s.end > s.start)
            .map(|s| Seg {
                start: s.start,
                end: s.end,
                pos: s.pos.clamp(s.start, s.end),
                written: s.pos.clamp(s.start, s.end),
                busy: false,
                since: None,
            })
            .collect();
        Arc::new(Self {
            segs: Mutex::new(segs),
            total: AtomicU64::new(total.unwrap_or(0)),
            received: AtomicU64::new(0),
            single_pos: AtomicU64::new(0),
            connections: AtomicU32::new(0),
            target: AtomicU32::new(threads.max(1)),
            ceiling: AtomicU32::new(0),
            working: AtomicU32::new(0),
            proven: AtomicU32::new(0),
            wanted: AtomicU32::new(0),
            refusals: AtomicU32::new(0),
            streaming: AtomicU32::new(0),
            durable: Mutex::new(None),
        })
    }

    pub fn total(&self) -> Option<u64> {
        match self.total.load(Ordering::Relaxed) {
            0 => None,
            t => Some(t),
        }
    }

    pub fn set_target(&self, threads: u32) {
        self.ceiling.store(0, Ordering::Relaxed);
        self.wanted.store(0, Ordering::Relaxed);
        self.target.store(
            threads.clamp(1, crate::settings::MAX_THREADS),
            Ordering::Relaxed,
        );
    }

    /// How many connections the site took after refusing more; `None` when it refused none.
    pub fn accepted_after_refusals(&self) -> Option<u32> {
        (self.refusals.load(Ordering::Relaxed) > 0).then(|| self.target.load(Ordering::Relaxed).max(1))
    }

    pub fn allow_growth(&self, up_to: u32) {
        self.ceiling
            .store(up_to.min(crate::settings::MAX_THREADS), Ordering::Relaxed);
    }

    fn give_way(&self) -> bool {
        let busy = self.segs.lock().iter().filter(|s| s.busy).count() as u32;
        if busy == 0 {
            return false;
        }
        self.ceiling.store(0, Ordering::Relaxed);
        let floor = busy.max(self.proven.load(Ordering::Relaxed));
        let mut t = self.target.load(Ordering::Relaxed);
        while t > floor {
            match self
                .target
                .compare_exchange_weak(t, t - 1, Ordering::Relaxed, Ordering::Relaxed)
            {
                Ok(_) => {
                    let _ = self.wanted.compare_exchange(0, t, Ordering::Relaxed, Ordering::Relaxed);
                    self.refusals.fetch_add(1, Ordering::Relaxed);
                    return true;
                }
                Err(now) => t = now,
            }
        }
        false
    }

    fn started_working(&self) {
        let now = self.working.fetch_add(1, Ordering::Relaxed) + 1;
        self.proven.fetch_max(now, Ordering::Relaxed);
    }

    fn stopped_working(&self) {
        self.working.fetch_sub(1, Ordering::Relaxed);
    }

    pub fn downloaded(&self) -> u64 {
        let segs = self.segs.lock();
        if segs.is_empty() {
            return self.single_pos.load(Ordering::Relaxed);
        }
        segs.iter().map(|s| s.pos - s.start).sum()
    }

    /// The offsets to save: the last ones flushed to disk while the download
    /// runs, the live ones once it has stopped and synced.
    pub fn segments(&self) -> Vec<SegmentState> {
        if let Some(d) = self.durable.lock().clone() {
            return d;
        }
        self.live_segments()
    }

    fn set_durable(&self, segs: Option<Vec<SegmentState>>) {
        *self.durable.lock() = segs;
    }

    fn live_segments(&self) -> Vec<SegmentState> {
        let mut segs: Vec<SegmentState> = self
            .segs
            .lock()
            .iter()
            .map(|s| SegmentState {
                start: s.start,
                end: s.end,
                pos: s.written,
            })
            .collect();
        segs.sort_by_key(|s| s.start);
        segs
    }

    fn init_segments(&self, total: u64) {
        let mut segs = self.segs.lock();
        let covered: u64 = segs.iter().map(|s| s.end - s.start).sum();
        if !segs.is_empty() && covered == total {
            return;
        }
        segs.clear();
        let wanted = self.target.load(Ordering::Relaxed).max(1) as u64;
        let count = wanted.min((total / MIN_INITIAL_SEGMENT).max(1));
        let size = total / count;
        for i in 0..count {
            let start = i * size;
            let end = if i == count - 1 { total } else { start + size };
            segs.push(Seg {
                start,
                end,
                pos: start,
                written: start,
                busy: false,
                since: None,
            });
        }
    }

    fn is_complete(&self) -> bool {
        self.segs
            .lock()
            .iter()
            .all(|s| s.written >= s.end && s.pos >= s.end)
    }

    fn has_work(&self) -> bool {
        let segs = self.segs.lock();
        segs.iter().any(|s| !s.busy && s.pos < s.end)
            || split_plan(&segs, Instant::now(), None).is_some()
    }

    fn claim(&self, speed: Option<f64>) -> Option<usize> {
        let mut segs = self.segs.lock();
        let now = Instant::now();
        if let Some(i) = pick_free(&segs) {
            segs[i].busy = true;
            segs[i].since = Some((now, segs[i].pos));
            return Some(i);
        }
        let (victim, at) = split_plan(&segs, now, speed)?;
        let end = segs[victim].end;
        segs[victim].end = at;
        segs.push(Seg {
            start: at,
            end,
            pos: at,
            written: at,
            busy: true,
            since: Some((now, at)),
        });
        Some(segs.len() - 1)
    }

    /// Lets the connection of segment `idx`, which reached its end, carry on into the segment
    /// right behind it when nobody has started that one: same response, no new request. On
    /// servers that limit requests this keeps the few accepted connections streaming instead of
    /// asking again (and being refused) for every segment.
    fn extend(&self, idx: usize) -> bool {
        let mut segs = self.segs.lock();
        let end = segs[idx].end;
        let next = segs.iter().position(|s| {
            s.start == end && s.end > s.start && !s.busy && s.pos == s.start && s.written == s.start
        });
        let Some(j) = next else {
            return false;
        };
        let to = segs[j].end;
        segs[j].end = segs[j].start;
        segs[idx].end = to;
        true
    }

    /// Gives the untouched segment `idx`, whose request the site refused, to the busy
    /// connection right before it, which reads on into it without a new request. Otherwise a
    /// refused steal leaves a gap that nobody reads until the refused worker asks again.
    fn hand_back(&self, idx: usize) {
        let mut segs = self.segs.lock();
        let s = segs[idx];
        if !untouched(&s) {
            return;
        }
        if let Some(j) = segs.iter().position(|b| b.busy && b.end == s.start) {
            segs[j].end = s.end;
            segs[idx].end = s.start;
        }
    }

    fn release(&self, idx: usize) -> Option<f64> {
        let mut segs = self.segs.lock();
        let s = &mut segs[idx];
        let speed = seg_rate(s, Instant::now(), MIN_GAIN_SECS);
        s.busy = false;
        s.since = None;
        s.pos = s.written;
        speed
    }

    fn lagging(&self, idx: usize) -> bool {
        let mut segs = self.segs.lock();
        let now = Instant::now();
        let mut rates: Vec<f64> = segs
            .iter()
            .filter(|s| s.busy)
            .filter_map(|s| seg_rate(s, now, SLOW_AFTER))
            .collect();
        if rates.len() < 3 {
            return false;
        }
        rates.sort_by(f64::total_cmp);
        let typical = rates[rates.len() / 2];
        let seg = &segs[idx];
        let Some(own) = seg_rate(seg, now, SLOW_AFTER) else {
            return false;
        };
        if typical < 64.0 * 1024.0
            || own >= typical * SLOW_SHARE
            || seg.end.saturating_sub(seg.pos) < SLOW_MIN_LEFT
        {
            return false;
        }
        segs[idx].since = Some((now, segs[idx].pos));
        true
    }
}

#[derive(Debug, Clone)]
pub struct ProbeResult {
    pub final_url: String,
    pub total: Option<u64>,
    pub resumable: bool,
    pub filename: Option<String>,
    pub content_type: Option<String>,
    pub validator: Option<String>,
}

fn validator(headers: &HeaderMap) -> Option<String> {
    let get = |name| {
        headers
            .get(name)
            .and_then(|v: &reqwest::header::HeaderValue| v.to_str().ok())
            .map(str::trim)
            .filter(|v| !v.is_empty())
    };
    get(ETAG)
        .filter(|e| !e.starts_with("W/"))
        .or_else(|| get(LAST_MODIFIED))
        .map(str::to_string)
}

pub async fn probe(client: &Client, url: &str, headers: &HeaderMap) -> Result<ProbeResult> {
    let resp = client
        .get(url)
        .headers(headers.clone())
        .header(RANGE, "bytes=0-0")
        .send()
        .await
        .with_context(|| format!("could not connect to {url}"))?;
    let status = resp.status();
    // An empty file has no byte 0: servers answer the probe's range with 416
    // and `Content-Range: bytes */0`. That is a file, not an error.
    let empty_file = status == StatusCode::RANGE_NOT_SATISFIABLE
        && resp
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.trim().ends_with("/0"));
    if !status.is_success() && !empty_file {
        if let Some(wait) = host_wait(status, resp.headers()) {
            bail!("server answered HTTP {status}; the site asks to wait {wait} s");
        }
        bail!("server answered HTTP {status}");
    }
    let final_url = resp.url().to_string();
    let validator = validator(resp.headers());
    let content_type = resp
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or(s).trim().to_string());
    let mut filename = resp
        .headers()
        .get(CONTENT_DISPOSITION)
        .and_then(|v| v.to_str().ok())
        .and_then(util::filename_from_disposition)
        .or_else(|| util::filename_from_url(&final_url))
        .or_else(|| util::filename_from_url(url));

    let (total, resumable) = if empty_file {
        (None, false)
    } else if status == StatusCode::PARTIAL_CONTENT {
        let total = resp
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit('/').next())
            .and_then(|v| v.trim().parse::<u64>().ok());
        (total, total.is_some())
    } else {
        (resp.content_length().filter(|l| *l > 0), false)
    };

    if let (Some(name), Some(ct)) = (filename.as_mut(), content_type.as_deref()) {
        if util::extension(name).is_empty() {
            if let Some(ext) = mime_guess::get_mime_extensions_str(ct).and_then(|e| e.first()) {
                name.push('.');
                name.push_str(ext);
            }
        }
    }
    if status == StatusCode::PARTIAL_CONTENT
        && resp.content_length().is_some_and(|l| l <= 64 * 1024)
    {
        let _ = tokio::time::timeout(Duration::from_secs(2), resp.bytes()).await;
    } else {
        drop(resp);
    }
    Ok(ProbeResult {
        final_url,
        total,
        resumable,
        filename,
        content_type,
        validator,
    })
}

pub trait ChunkTransform: Send + Sync {
    fn apply(&self, data: &mut [u8], offset: u64);
}

pub const APP_USER_AGENT: &str = concat!("Segirt/", env!("CARGO_PKG_VERSION"));

/// True when `next` is another origin than `first` (host, port or scheme differ),
/// the same rule reqwest uses to drop credentials on redirects.
pub fn cross_origin(first: &str, next: &str) -> bool {
    match (url::Url::parse(first), url::Url::parse(next)) {
        (Ok(a), Ok(b)) => {
            a.host_str() != b.host_str()
                || a.port_or_known_default() != b.port_or_known_default()
                || a.scheme() != b.scheme()
        }
        _ => true,
    }
}

/// Browser cookies and logins belong to the origin they were given for. Segment
/// requests go straight to the redirect target, so drop them when it is another origin.
pub fn keep_credentials_on_origin(headers: &mut HeaderMap, first: &str, next: &str) {
    if cross_origin(first, next) {
        headers.remove(reqwest::header::COOKIE);
        headers.remove(reqwest::header::AUTHORIZATION);
        headers.remove(reqwest::header::PROXY_AUTHORIZATION);
    }
}

/// Whether a download may continue into its existing `.part` file. The saved parts
/// are only reused when the server still describes the same file: same size, a
/// resumable answer and an unchanged validator. A validator that disappears counts
/// as a change, so old parts are never stitched onto new content.
pub fn can_resume(
    stored_validator: Option<&str>,
    stored_total: Option<u64>,
    part_len: Option<u64>,
    probe: &ProbeResult,
) -> bool {
    let validator_ok = match (stored_validator, probe.validator.as_deref()) {
        (Some(a), Some(b)) => a == b,
        (Some(_), None) => false,
        // The server gives a validator now but gave none for the saved parts:
        // nothing shows the parts belong to this version of the file.
        (None, Some(_)) => false,
        (None, None) => true,
    };
    probe.resumable
        && probe.total.is_some()
        && stored_total == probe.total
        && part_len == probe.total
        && validator_ok
}

/// Probe answers kept for a short time, so the request the add window already
/// made (or the browser hand-off check) is not repeated when the download starts.
/// This saves one round trip before the first byte. Entries are used once.
const PROBE_TTL: Duration = Duration::from_secs(90);
const PROBE_CACHE_MAX: usize = 64;

struct CachedProbe {
    key: u64,
    at: Instant,
    result: ProbeResult,
    app_user_agent: bool,
}

static PROBE_CACHE: Mutex<Vec<CachedProbe>> = Mutex::new(Vec::new());

fn probe_key(url: &str, headers: &HeaderMap) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    url.hash(&mut h);
    for name in [reqwest::header::COOKIE, reqwest::header::AUTHORIZATION, reqwest::header::USER_AGENT] {
        headers.get(&name).map(|v| v.as_bytes()).hash(&mut h);
    }
    h.finish()
}

fn cached_probe(key: u64) -> Option<(ProbeResult, bool)> {
    let mut cache = PROBE_CACHE.lock();
    cache.retain(|c| c.at.elapsed() < PROBE_TTL);
    let i = cache.iter().position(|c| c.key == key)?;
    let c = cache.swap_remove(i);
    Some((c.result, c.app_user_agent))
}

fn remember_probe(key: u64, result: &ProbeResult, app_user_agent: bool) {
    // Only answers that describe a file are worth reusing.
    if result.total.is_none() {
        return;
    }
    let mut cache = PROBE_CACHE.lock();
    cache.retain(|c| c.key != key && c.at.elapsed() < PROBE_TTL);
    if cache.len() >= PROBE_CACHE_MAX {
        cache.remove(0);
    }
    cache.push(CachedProbe { key, at: Instant::now(), result: result.clone(), app_user_agent });
}

pub async fn probe_with_fallback(
    client: &Client,
    url: &str,
    headers: &mut HeaderMap,
) -> Result<ProbeResult> {
    let key = probe_key(url, headers);
    let result = if let Some((p, app_ua)) = cached_probe(key) {
        if app_ua {
            headers.insert(
                reqwest::header::USER_AGENT,
                reqwest::header::HeaderValue::from_static(APP_USER_AGENT),
            );
        }
        Ok(p)
    } else {
        probe_with_fallback_inner(client, url, headers).await
    };
    if let Ok(p) = &result {
        keep_credentials_on_origin(headers, url, &p.final_url);
    }
    result
}

/// Probes before a download is added (add window, browser hand-off, add_download)
/// and keeps the answer so starting the download does not ask the server again.
pub async fn probe_and_remember(
    client: &Client,
    url: &str,
    headers: &mut HeaderMap,
) -> Result<ProbeResult> {
    let key = probe_key(url, headers);
    let before = headers.get(reqwest::header::USER_AGENT).cloned();
    let result = probe_with_fallback_inner(client, url, headers).await;
    if let Ok(p) = &result {
        let app_ua = headers.get(reqwest::header::USER_AGENT) != before.as_ref();
        remember_probe(key, p, app_ua);
        keep_credentials_on_origin(headers, url, &p.final_url);
    }
    result
}

async fn probe_with_fallback_inner(
    client: &Client,
    url: &str,
    headers: &mut HeaderMap,
) -> Result<ProbeResult> {
    match probe(client, url, headers).await {
        Ok(p) => Ok(p),
        Err(first) => {
            let mut alt = headers.clone();
            alt.insert(
                reqwest::header::USER_AGENT,
                reqwest::header::HeaderValue::from_static(APP_USER_AGENT),
            );
            match probe(client, url, &alt).await {
                Ok(p) => {
                    tracing::info!("{url} only accepts non-browser User-Agents");
                    *headers = alt;
                    Ok(p)
                }
                Err(_) => Err(first),
            }
        }
    }
}

pub struct Job {
    pub client: Client,
    pub url: String,
    pub headers: HeaderMap,
    pub part: PathBuf,
    pub resumable: bool,
    pub progress: Arc<Progress>,
    pub cancel: CancellationToken,
    pub limiters: Vec<Arc<Limiter>>,
    pub retries: u32,
    pub transform: Option<Arc<dyn ChunkTransform>>,
    pub if_range: Option<String>,
    pub max_request: Option<u64>,
    pub window: Option<(u64, u64)>,
}

impl Job {
    /// Waits for the speed limit, but not past a pause or cancel: at a very
    /// low limit the wait can be minutes long.
    async fn throttle(&self, n: usize) {
        tokio::select! {
            _ = self.cancel.cancelled() => {}
            _ = async {
                for l in &self.limiters {
                    l.acquire(n).await;
                }
            } => {}
        }
    }
}

pub fn ensure_space(part: &std::path::Path, total: u64) -> Result<()> {
    let have = std::fs::metadata(part).map(|m| m.len()).unwrap_or(0);
    let needed = total.saturating_sub(have);
    let dir = part.parent().unwrap_or(std::path::Path::new("."));
    if let Ok(free) = fs4::available_space(dir) {
        if needed > free {
            bail!(
                "not enough disk space: {} MB needed, {} MB free on this drive",
                needed.div_ceil(1 << 20),
                free >> 20
            );
        }
    }
    Ok(())
}

fn preallocate(f: &File, total: u64) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        util::make_sparse(f);
        f.set_len(total)
    }
    #[cfg(not(windows))]
    {
        if fs4::fs_std::FileExt::allocate(f, total).is_err() {
            f.set_len(total)?;
        }
        if f.metadata()?.len() != total {
            f.set_len(total)?;
        }
        Ok(())
    }
}

pub async fn run(job: Arc<Job>) -> Result<bool> {
    if let Some(total) = job.progress.total() {
        let part = job.part.clone();
        tokio::task::spawn_blocking(move || ensure_space(&part, total)).await??;
    }
    let result = match (job.resumable, job.progress.total()) {
        (true, Some(total)) => run_segmented(job.clone(), total).await,
        _ => run_single(job.clone()).await,
    };
    job.progress.connections.store(0, Ordering::Relaxed);
    result
}

async fn run_single(job: Arc<Job>) -> Result<bool> {
    let mut attempt = 0;
    loop {
        match single_attempt(&job).await {
            Ok(done) => return Ok(done),
            Err(e) if attempt < job.retries && !job.cancel.is_cancelled() => {
                attempt += 1;
                tracing::warn!("single-stream download failed (attempt {attempt}): {e:#}");
                let backoff = Duration::from_millis(500 * 2u64.pow(attempt.min(5)));
                tokio::select! {
                    _ = job.cancel.cancelled() => return Ok(false),
                    _ = tokio::time::sleep(backoff) => {}
                }
            }
            Err(e) => return Err(e),
        }
    }
}

async fn single_attempt(job: &Job) -> Result<bool> {
    job.progress.single_pos.store(0, Ordering::Relaxed);
    let resp = tokio::select! {
        _ = job.cancel.cancelled() => return Ok(false),
        r = job.client.get(&job.url).headers(job.headers.clone()).send() => r?,
    };
    let resp = resp.error_for_status()?;
    if job.progress.total().is_none() {
        if let Some(len) = resp.content_length() {
            job.progress.total.store(len, Ordering::Relaxed);
        }
    }
    let file = tokio::fs::File::create(&job.part)
        .await
        .with_context(|| format!("could not create {}", job.part.display()))?;
    let mut writer = tokio::io::BufWriter::with_capacity(FLUSH_AT, file);
    let mut stream = resp.bytes_stream();
    job.progress.connections.store(1, Ordering::Relaxed);
    loop {
        let next = tokio::select! {
            _ = job.cancel.cancelled() => {
                writer.flush().await?;
                return Ok(false);
            }
            n = stream.next() => n,
        };
        let Some(chunk) = next else { break };
        let chunk = chunk.context("connection interrupted")?;
        job.throttle(chunk.len()).await;
        if let Some(t) = &job.transform {
            let mut data = chunk.to_vec();
            t.apply(&mut data, job.progress.single_pos.load(Ordering::Relaxed));
            writer.write_all(&data).await?;
        } else {
            writer.write_all(&chunk).await?;
        }
        job.progress
            .single_pos
            .fetch_add(chunk.len() as u64, Ordering::Relaxed);
        job.progress
            .received
            .fetch_add(chunk.len() as u64, Ordering::Relaxed);
    }
    writer.flush().await?;
    writer.into_inner().sync_all().await?;
    let got = job.progress.single_pos.load(Ordering::Relaxed);
    if let Some(total) = job.progress.total() {
        if got < total {
            bail!("connection closed after {got} of {total} bytes");
        }
    }
    Ok(true)
}

/// Wins back connections a site refused (see `give_way`): one at a time, after a wait that
/// doubles while the site keeps refusing. A trial counts as accepted once its connection
/// streams, and the next follows REGAIN_NEXT later. With segment takeover each regained
/// connection is one request for a long stretch of the file, so asking again costs the site
/// little.
struct Regain {
    seen: u32,
    changed: Instant,
    /// Wait after a refusal; doubles while trials keep being refused.
    wait: Duration,
    /// Wait before the next trial: `wait` after a refusal, REGAIN_NEXT after an accepted trial.
    gap: Duration,
    /// When the trial connection was asked for and how many connections it makes.
    trial: Option<(Instant, u32)>,
}

impl Regain {
    fn new() -> Self {
        Self {
            seen: 0,
            changed: Instant::now(),
            wait: REGAIN_AFTER,
            gap: REGAIN_AFTER,
            trial: None,
        }
    }

    fn tick(&mut self, job: &Job, running: u32) {
        let p = &job.progress;
        let now = Instant::now();
        let refusals = p.refusals.load(Ordering::Relaxed);
        if refusals != self.seen {
            self.seen = refusals;
            self.changed = now;
            if self.trial.take().is_some() {
                self.wait = (self.wait * 2).min(REGAIN_MAX);
            }
            self.gap = self.wait;
            return;
        }
        if let Some((at, want)) = self.trial {
            // Accepted as soon as every connection asked for is streaming; a site that limits
            // how many requests it takes per second accepts the next one shortly after.
            let streaming = p.streaming.load(Ordering::Relaxed) >= want;
            if !streaming && now.duration_since(at) < REGAIN_SETTLE {
                return;
            }
            self.trial = None;
            self.wait = REGAIN_AFTER;
            self.gap = REGAIN_NEXT;
            self.changed = now;
        }
        let wanted = p.wanted.load(Ordering::Relaxed);
        let target = p.target.load(Ordering::Relaxed);
        if wanted == 0
            || target >= wanted
            || running < target
            || now.duration_since(self.changed) < self.gap
            || job.limiters.iter().any(|l| l.limited())
            || p.total().unwrap_or(0).saturating_sub(p.downloaded()) < REGAIN_MIN_LEFT
        {
            return;
        }
        if p.target
            .compare_exchange(target, target + 1, Ordering::Relaxed, Ordering::Relaxed)
            .is_ok()
        {
            self.trial = Some((now, target + 1));
            self.changed = now;
        }
    }
}

struct Grower {
    at: Instant,
    from: u64,
    windows: u32,
    step: Option<(f64, u32, u32, u32)>,
    settle: Option<Instant>,
}

pub fn fast_start(threads: u32, left: Option<u64>, min_size: u64) -> u32 {
    if threads > 1 && left.is_some_and(|l| l >= min_size) {
        threads.max(FAST_START)
    } else {
        threads
    }
}

fn grow_step(target: u32) -> u32 {
    if target < GROW_DOUBLE_BELOW {
        target.max(2)
    } else {
        (target / 2).max(2)
    }
}

fn grow_needed(was: u32, raised: u32) -> f64 {
    let added = raised.saturating_sub(was) as f64 / was.max(1) as f64;
    (1.0 + GROW_SHARE * added).max(GROW_MIN_GAIN)
}

impl Grower {
    fn new(received: u64) -> Self {
        Self {
            at: Instant::now(),
            from: received,
            windows: 0,
            step: None,
            settle: None,
        }
    }

    fn tick(&mut self, job: &Job, running: u32, failures: u32) {
        let now = Instant::now();
        if let Some(until) = self.settle {
            if now < until {
                return;
            }
            self.settle = None;
            self.at = now;
            self.from = job.progress.received.load(Ordering::Relaxed);
            return;
        }
        let secs = now.duration_since(self.at).as_secs_f64();
        if secs < GROW_WINDOW.as_secs_f64() {
            return;
        }
        let p = &job.progress;
        let received = p.received.load(Ordering::Relaxed);
        let rate = received.saturating_sub(self.from) as f64 / secs;
        self.at = now;
        self.from = received;
        self.windows += 1;
        if p.ceiling.load(Ordering::Relaxed) == 0 {
            self.step = None;
            return;
        }
        if let Some((before, was, raised, failed)) = self.step.take() {
            if rate < before * grow_needed(was, raised) || failures > failed {
                let _ =
                    p.target
                        .compare_exchange(raised, was, Ordering::Relaxed, Ordering::Relaxed);
                p.ceiling.store(0, Ordering::Relaxed);
                return;
            }
        }
        let target = p.target.load(Ordering::Relaxed);
        if self.windows < GROW_WARMUP
            || target >= p.ceiling.load(Ordering::Relaxed)
            || running < target
            || job.limiters.iter().any(|l| l.limited())
        {
            return;
        }
        let left = p.total().unwrap_or(0).saturating_sub(p.downloaded());
        if left < GROW_MIN_LEFT {
            return;
        }
        let next = (target + grow_step(target)).min(p.ceiling.load(Ordering::Relaxed));
        if p.target
            .compare_exchange(target, next, Ordering::Relaxed, Ordering::Relaxed)
            .is_ok()
        {
            self.step = Some((rate, target, next, failures));
            self.settle = Some(now + GROW_SETTLE);
        }
    }
}

async fn run_segmented(job: Arc<Job>, total: u64) -> Result<bool> {
    let part = job.part.clone();
    let file = tokio::task::spawn_blocking(move || -> std::io::Result<File> {
        let f = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(&part)?;
        if f.metadata()?.len() != total {
            preallocate(&f, total)?;
        }
        Ok(f)
    })
    .await?
    .with_context(|| format!("could not open {}", job.part.display()))?;
    let file = Arc::new(file);
    job.progress.init_segments(total);
    job.progress.set_durable(Some(job.progress.live_segments()));
    let mut ticks = 0u32;

    let workers_cancel = job.cancel.child_token();
    let mut set: JoinSet<Result<()>> = JoinSet::new();
    let mut failures = 0u32;
    let mut gave_up = 0u32;
    let mut failed_at = 0u64;
    let mut last_error: Option<anyhow::Error> = None;
    let mut tick = tokio::time::interval(Duration::from_millis(200));
    let mut grower = Grower::new(job.progress.received.load(Ordering::Relaxed));
    let mut regain = Regain::new();

    loop {
        let target = job.progress.target.load(Ordering::Relaxed).max(1);
        let fail_limit = (target * 2).max(4);
        let mut spawned = 0;
        while (set.len() as u32) < target
            && spawned < target
            && failures < fail_limit
            && job.progress.has_work()
        {
            set.spawn(worker(job.clone(), file.clone(), workers_cancel.clone()));
            spawned += 1;
        }
        let running = set.len() as u32;
        job.progress.connections.store(running, Ordering::Relaxed);
        grower.tick(&job, running, gave_up);
        regain.tick(&job, running);
        if job.progress.target.load(Ordering::Relaxed) > target {
            // Open the added connection now rather than on the next tick.
            continue;
        }

        if set.is_empty() {
            if job.progress.is_complete() {
                break;
            }
            if job.cancel.is_cancelled() {
                return Ok(false);
            }
            return Err(last_error.unwrap_or_else(|| anyhow!("download stalled")));
        }

        tokio::select! {
            _ = job.cancel.cancelled() => {
                while set.join_next().await.is_some() {}
                let f = file.clone();
                if let Ok(Ok(())) = tokio::task::spawn_blocking(move || f.sync_data()).await {
                    job.progress.set_durable(None);
                }
                return Ok(false);
            }
            Some(res) = set.join_next() => {
                match res {
                    Ok(Ok(())) => {}
                    Ok(Err(e)) if e.is::<DiskError>() => {
                        workers_cancel.cancel();
                        while set.join_next().await.is_some() {}
                        return Err(e);
                    }
                    Ok(Err(e)) => {
                        tracing::warn!("connection gave up: {e:#}");
                        let received = job.progress.received.load(Ordering::Relaxed);
                        if received >= failed_at + KEEP_TRYING_AFTER {
                            failures = 0;
                        }
                        failed_at = received;
                        failures += 1;
                        gave_up += 1;
                        last_error = Some(e);
                    }
                    Err(join) => {
                        failures += 1;
                        gave_up += 1;
                        last_error = Some(anyhow!("worker crashed: {join}"));
                    }
                }
            }
            _ = tick.tick() => {
                ticks += 1;
                if ticks % SYNC_EVERY_TICKS == 0 {
                    // Offsets first, then flush: everything up to them is on disk afterwards.
                    let snap = job.progress.live_segments();
                    let f = file.clone();
                    if let Ok(Ok(())) = tokio::task::spawn_blocking(move || f.sync_data()).await {
                        job.progress.set_durable(Some(snap));
                    }
                }
            }
        }
    }

    workers_cancel.cancel();
    let f = file.clone();
    tokio::task::spawn_blocking(move || f.sync_all()).await??;
    job.progress.set_durable(None);
    Ok(true)
}

enum SegEnd {
    Done,
    More,
    Cancelled,
    Retired,
}

/// Counts a connection in `Progress::streaming` while its response is open.
struct Streaming<'a>(&'a Progress, bool);

impl<'a> Streaming<'a> {
    fn new(p: &'a Progress) -> Self {
        p.streaming.fetch_add(1, Ordering::Relaxed);
        Self(p, true)
    }

    /// True when more connections stream than the download wants (the user lowered the count,
    /// or growing was undone); this connection then stops. Only streaming connections count:
    /// workers whose request is still waiting, and may yet be refused, are never retired for.
    fn retire(&mut self) -> bool {
        let p = self.0;
        let target = p.target.load(Ordering::Relaxed).max(1);
        let mut now = p.streaming.load(Ordering::Relaxed);
        while now > target {
            match p.streaming.compare_exchange_weak(now, now - 1, Ordering::Relaxed, Ordering::Relaxed) {
                Ok(_) => {
                    self.1 = false;
                    return true;
                }
                Err(actual) => now = actual,
            }
        }
        false
    }
}

impl Drop for Streaming<'_> {
    fn drop(&mut self) {
        if self.1 {
            self.0.streaming.fetch_sub(1, Ordering::Relaxed);
        }
    }
}

struct Working<'a>(&'a Progress, bool);

impl Drop for Working<'_> {
    fn drop(&mut self) {
        if self.1 {
            self.0.stopped_working();
        }
    }
}

async fn worker(job: Arc<Job>, file: Arc<File>, cancel: CancellationToken) -> Result<()> {
    let mut errors = 0u32;
    let mut speed = None;
    let mut worked = Working(&job.progress, false);
    loop {
        if cancel.is_cancelled() {
            return Ok(());
        }
        let Some(idx) = job.progress.claim(speed) else {
            return Ok(());
        };
        let started_at = job.progress.segs.lock()[idx].pos;
        let outcome = loop {
            let outcome = fetch_segment(&job, &file, idx, &cancel).await;
            if matches!(outcome, Ok(SegEnd::More)) && !cancel.is_cancelled() {
                continue;
            }
            break outcome;
        };
        let moved = job.progress.segs.lock()[idx].pos.saturating_sub(started_at);
        speed = job.progress.release(idx).or(speed);
        if matches!(&outcome, Err(e) if e.is::<Refused>()) {
            job.progress.hand_back(idx);
        }
        if moved > 0 && !worked.1 {
            worked.1 = true;
            job.progress.started_working();
        }
        match outcome {
            Ok(SegEnd::Done) | Ok(SegEnd::More) => errors = 0,
            Ok(SegEnd::Cancelled) | Ok(SegEnd::Retired) => return Ok(()),
            Err(e) if e.is::<Refused>() && !worked.1 && job.progress.give_way() => {
                tracing::debug!("the site refused one more connection: {e:#}");
                return Ok(());
            }
            Err(e) if e.is::<DiskError>() => return Err(e),
            Err(e) => {
                if moved >= MIN_SPLIT {
                    errors = 0;
                }
                errors += 1;
                if errors > job.retries {
                    return Err(e);
                }
                tracing::debug!("segment error (retry {errors}): {e:#}");
                let mut backoff = Duration::from_millis(400 * 2u64.pow(errors.min(5)));
                // A server that said how long to wait gets that wait, not a
                // fresh request a second later that it refuses again.
                if let Some(r) = e.downcast_ref::<Refused>() {
                    backoff = backoff.max(Duration::from_secs(r.1.min(MAX_IN_RUN_WAIT)));
                }
                tokio::select! {
                    _ = cancel.cancelled() => return Ok(()),
                    _ = tokio::time::sleep(backoff) => {}
                }
            }
        }
    }
}

/// How often (in 200 ms ticks) a running download flushes its `.part` to disk.
const SYNC_EVERY_TICKS: u32 = 10;

struct SegWriter<'a> {
    job: &'a Job,
    file: &'a File,
    idx: usize,
    buf: Vec<u8>,
    offset: u64,
}

impl SegWriter<'_> {
    fn flush(&mut self) -> std::io::Result<()> {
        if self.buf.is_empty() {
            return Ok(());
        }
        tokio::task::block_in_place(|| util::write_all_at(self.file, &self.buf, self.offset))?;
        self.offset += self.buf.len() as u64;
        self.buf.clear();
        self.job.progress.segs.lock()[self.idx].written = self.offset;
        Ok(())
    }
}

async fn fetch_segment(
    job: &Job,
    file: &File,
    idx: usize,
    cancel: &CancellationToken,
) -> Result<SegEnd> {
    let (start, end) = {
        let segs = job.progress.segs.lock();
        (segs[idx].pos, segs[idx].end)
    };
    if start >= end {
        return Ok(SegEnd::Done);
    }
    let request_end = job
        .max_request
        .map_or(end, |m| end.min(start + m.max(MIN_STEAL)));
    let (base, remote_total) = match job.window {
        Some((base, size)) => (base, Some(size)),
        None => (0, job.progress.total()),
    };
    // An open-ended range lets the connection continue into the next free segment (`extend`).
    // A window or a per-request cap keeps the closed range the server or the caller asked for.
    let open_ended = job.window.is_none() && job.max_request.is_none();
    let range = if open_ended {
        format!("bytes={}-", base + start)
    } else {
        format!("bytes={}-{}", base + start, base + request_end - 1)
    };
    let mut request = job
        .client
        .get(&job.url)
        .headers(job.headers.clone())
        .header(RANGE, range);
    if let Some(v) = &job.if_range {
        request = request.header(IF_RANGE, v.as_str());
    }
    let request = request.send();
    let resp = tokio::select! {
        _ = cancel.cancelled() => return Ok(SegEnd::Cancelled),
        r = request => r?,
    };
    let status = resp.status();
    if status != StatusCode::PARTIAL_CONTENT {
        if status.is_success() {
            if job.if_range.is_some() {
                bail!("the file changed on the server; restart the download");
            }
            bail!("server ignored the range request (HTTP {status})");
        }
        if let Some(wait) = host_wait(status, resp.headers()) {
            return Err(Refused(format!("HTTP {status}; the site asks to wait {wait} s"), wait).into());
        }
        bail!("HTTP {status}");
    }
    let served = resp
        .headers()
        .get(CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_content_range);
    match (served, remote_total) {
        // 206 without saying which bytes: they cannot be placed safely.
        (None, _) => bail!("the server sent part of the file without saying which part (no Content-Range)"),
        (Some((s, _, _)), _) if s != base + start => {
            bail!("server sent bytes from {s} instead of {}", base + start)
        }
        (Some((_, _, Some(t))), Some(total)) if t != total => {
            bail!("the file size changed on the server ({total} → {t} bytes)")
        }
        _ => {}
    }
    let mut streaming = Streaming::new(&job.progress);

    let mut writer = SegWriter {
        job,
        file,
        idx,
        buf: Vec::with_capacity(FLUSH_AT + 64 * 1024),
        offset: start,
    };
    let mut stream = resp.bytes_stream();
    let replace_slow =
        REPLACE_SLOW.load(Ordering::Relaxed) && !job.limiters.iter().any(|l| l.limited());
    let mut slow_check = Instant::now();
    let result: Result<SegEnd> = async {
        let mut quiet_since = Instant::now();
        let mut others = job.progress.received.load(Ordering::Relaxed);
        loop {
            let item = tokio::select! {
                biased;
                _ = cancel.cancelled() => return Ok(SegEnd::Cancelled),
                i = stream.next() => i,
                _ = tokio::time::sleep_until((quiet_since + STALL_AFTER).into()) => {
                    let now = job.progress.received.load(Ordering::Relaxed);
                    if now > others {
                        bail!("connection stalled while the others kept downloading");
                    }
                    quiet_since = Instant::now();
                    continue;
                }
            };
            let Some(chunk) = item else {
                let segs = job.progress.segs.lock();
                if segs[idx].pos >= segs[idx].end {
                    return Ok(SegEnd::Done);
                }
                if segs[idx].pos >= request_end {
                    return Ok(SegEnd::More);
                }
                bail!("connection closed early");
            };
            let chunk = chunk.context("connection interrupted")?;
            job.throttle(chunk.len()).await;
            let mut rest: &[u8] = &chunk;
            loop {
                let (take, chunk_offset, reached_end) = {
                    let mut segs = job.progress.segs.lock();
                    let seg = &mut segs[idx];
                    let take = (rest.len() as u64).min(seg.end.saturating_sub(seg.pos)) as usize;
                    let offset = seg.pos;
                    seg.pos += take as u64;
                    (take, offset, seg.pos >= seg.end)
                };
                let appended_at = writer.buf.len();
                writer.buf.extend_from_slice(&rest[..take]);
                if let Some(t) = &job.transform {
                    t.apply(&mut writer.buf[appended_at..], chunk_offset);
                }
                others = job
                    .progress
                    .received
                    .fetch_add(take as u64, Ordering::Relaxed)
                    + take as u64;
                rest = &rest[take..];
                if !reached_end {
                    break;
                }
                if open_ended && job.progress.extend(idx) {
                    if rest.is_empty() {
                        break;
                    }
                    continue;
                }
                writer.flush().map_err(DiskError)?;
                return Ok(SegEnd::Done);
            }
            quiet_since = Instant::now();
            if writer.buf.len() >= FLUSH_AT {
                writer.flush().map_err(DiskError)?;
            }
            if streaming.retire() {
                return Ok(SegEnd::Retired);
            }
            if replace_slow && slow_check.elapsed() >= SLOW_CHECK_EVERY {
                slow_check = Instant::now();
                if job.progress.lagging(idx) {
                    tracing::debug!(
                        "connection {idx} is much slower than the others; reconnecting it"
                    );
                    return Ok(SegEnd::More);
                }
            }
        }
    }
    .await;
    writer.flush().map_err(DiskError)?;
    result
}

pub const MAX_HOST_WAIT: u64 = 900;

/// Longest Retry-After a running download waits out per connection; longer
/// waits end the run and the download waits as a whole (`host_wait`).
const MAX_IN_RUN_WAIT: u64 = 120;

/// The server refused a connection (429/503); the number is how many
/// seconds it asked to wait (Retry-After).
#[derive(Debug)]
struct Refused(String, u64);

#[derive(Debug)]
pub struct DiskError(pub std::io::Error);

impl std::fmt::Display for DiskError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.0.kind() == std::io::ErrorKind::StorageFull {
            f.write_str("the drive is full; free some space and resume the download")
        } else {
            write!(f, "could not write the file: {}", self.0)
        }
    }
}

impl std::error::Error for DiskError {}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn host_wait(status: StatusCode, headers: &HeaderMap) -> Option<u64> {
    if status != StatusCode::TOO_MANY_REQUESTS && status != StatusCode::SERVICE_UNAVAILABLE {
        return None;
    }
    let asked = headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(retry_after_secs);
    Some(asked.unwrap_or(30).clamp(1, MAX_HOST_WAIT))
}

/// `Retry-After` is either seconds (`120`) or an HTTP date
/// (`Wed, 21 Oct 2026 07:28:00 GMT`).
fn retry_after_secs(v: &str) -> Option<u64> {
    let v = v.trim();
    if let Ok(secs) = v.parse::<u64>() {
        return Some(secs);
    }
    let at = chrono::DateTime::parse_from_rfc2822(v).ok()?;
    let secs = (at.timestamp() - chrono::Utc::now().timestamp()).max(0);
    Some(secs as u64)
}

fn parse_content_range(v: &str) -> Option<(u64, u64, Option<u64>)> {
    let rest = v.trim().strip_prefix("bytes")?.trim_start();
    let (range, total) = rest.split_once('/')?;
    let (a, b) = range.trim().split_once('-')?;
    let total = match total.trim() {
        "*" => None,
        t => Some(t.parse().ok()?),
    };
    Some((a.trim().parse().ok()?, b.trim().parse().ok()?, total))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn reads_how_long_a_host_asks_to_wait() {
        let mut h = HeaderMap::new();
        assert_eq!(host_wait(StatusCode::NOT_FOUND, &h), None);
        assert_eq!(host_wait(StatusCode::TOO_MANY_REQUESTS, &h), Some(30));
        h.insert(reqwest::header::RETRY_AFTER, "120".parse().unwrap());
        assert_eq!(host_wait(StatusCode::SERVICE_UNAVAILABLE, &h), Some(120));
        h.insert(reqwest::header::RETRY_AFTER, "99999".parse().unwrap());
        assert_eq!(
            host_wait(StatusCode::TOO_MANY_REQUESTS, &h),
            Some(MAX_HOST_WAIT)
        );
    }

    #[test]
    fn parses_content_range() {
        assert_eq!(
            parse_content_range("bytes 100-199/1000"),
            Some((100, 199, Some(1000)))
        );
        assert_eq!(parse_content_range("bytes 0-9/*"), Some((0, 9, None)));
        assert_eq!(parse_content_range("items 0-9/10"), None);
    }

    #[test]
    fn prefers_strong_etags() {
        let mut h = HeaderMap::new();
        h.insert(
            LAST_MODIFIED,
            "Wed, 21 Oct 2015 07:28:00 GMT".parse().unwrap(),
        );
        h.insert(ETAG, "W/\"weak\"".parse().unwrap());
        assert_eq!(
            validator(&h).as_deref(),
            Some("Wed, 21 Oct 2015 07:28:00 GMT")
        );
        h.insert(ETAG, "\"strong\"".parse().unwrap());
        assert_eq!(validator(&h).as_deref(), Some("\"strong\""));
    }

    pub(crate) async fn range_server(data: Arc<Vec<u8>>, etag: &'static str) -> String {
        use axum::http::{HeaderMap as H, StatusCode as S};
        let app = axum::Router::new().route(
            "/file.bin",
            axum::routing::get(move |headers: H| {
                let data = data.clone();
                async move {
                    let total = data.len() as u64;
                    let range = headers
                        .get("range")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|v| v.strip_prefix("bytes="))
                        .and_then(|v| v.split_once('-'))
                        .and_then(|(a, b)| {
                            Some((
                                a.parse::<u64>().ok()?,
                                b.parse::<u64>().unwrap_or(total - 1),
                            ))
                        });
                    let if_range_ok = headers
                        .get("if-range")
                        .map(|v| v.to_str().unwrap_or("") == etag)
                        .unwrap_or(true);
                    match range {
                        Some((a, b)) if if_range_ok => {
                            let b = b.min(total - 1);
                            (
                                S::PARTIAL_CONTENT,
                                [
                                    ("content-range", format!("bytes {a}-{b}/{total}")),
                                    ("etag", etag.to_string()),
                                ],
                                data[a as usize..=b as usize].to_vec(),
                            )
                        }
                        _ => (
                            S::OK,
                            [
                                ("content-length", total.to_string()),
                                ("etag", etag.to_string()),
                            ],
                            data.to_vec(),
                        ),
                    }
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{addr}/file.bin")
    }

    #[tokio::test]
    async fn probe_hands_its_connection_to_the_first_request() {
        use std::net::SocketAddr;
        let peers = Arc::new(std::sync::Mutex::new(Vec::<SocketAddr>::new()));
        let seen = peers.clone();
        let app = axum::Router::new().route(
            "/file.bin",
            axum::routing::get(
                move |axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<SocketAddr>| {
                    let seen = seen.clone();
                    async move {
                        seen.lock().unwrap().push(peer);
                        let late = futures_util::stream::once(async {
                            tokio::time::sleep(Duration::from_millis(80)).await;
                            Ok::<_, std::io::Error>(bytes::Bytes::from_static(&[7]))
                        });
                        (
                            axum::http::StatusCode::PARTIAL_CONTENT,
                            [("content-range", "bytes 0-0/1000"), ("content-length", "1")],
                            axum::body::Body::from_stream(late),
                        )
                    }
                },
            ),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await
            .unwrap()
        });
        let url = format!("http://{addr}/file.bin");
        let client = Client::builder().http1_only().build().unwrap();
        let probe = probe(&client, &url, &HeaderMap::new()).await.unwrap();
        assert_eq!(probe.total, Some(1000));
        client
            .get(&url)
            .header(RANGE, "bytes=0-0")
            .send()
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap();
        let peers = peers.lock().unwrap();
        assert_eq!(peers.len(), 2);
        assert_eq!(peers[0], peers[1], "the probe connection was not reused");
    }

    fn local_job(url: &str, part: PathBuf, total: u64, if_range: Option<String>) -> Arc<Job> {
        Arc::new(Job {
            client: Client::new(),
            url: url.to_string(),
            headers: HeaderMap::new(),
            part,
            resumable: true,
            progress: Progress::new(Some(total), &[], 8),
            cancel: CancellationToken::new(),
            limiters: Vec::new(),
            retries: 0,
            transform: None,
            if_range,
            max_request: None,
            window: None,
        })
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn segmented_download_writes_every_byte_at_its_offset() {
        let data: Vec<u8> = (0..12 * 1024 * 1024u32)
            .map(|i| (i.wrapping_mul(2654435761) >> 13) as u8)
            .collect();
        let expected = {
            use sha2::Digest;
            hex::encode(sha2::Sha256::digest(&data))
        };
        let total = data.len() as u64;
        let url = range_server(Arc::new(data), "\"v1\"").await;
        let p = probe(&Client::new(), &url, &HeaderMap::new())
            .await
            .unwrap();
        assert!(p.resumable);
        assert_eq!(p.total, Some(total));
        assert_eq!(p.validator.as_deref(), Some("\"v1\""));

        let dir = std::env::temp_dir().join(format!("mdm-engine-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part = dir.join("file.bin.part");
        let job = local_job(&url, part.clone(), total, p.validator.clone());
        assert!(run(job.clone()).await.unwrap());
        assert!(job.progress.segments().len() >= 8);
        assert_eq!(sha256(&part), expected);

        let changed = local_job(&url, dir.join("changed.part"), total, Some("\"v0\"".into()));
        let err = run(changed).await.unwrap_err().to_string();
        assert!(err.contains("changed on the server"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn window_downloads_only_a_slice_of_the_remote_file() {
        let data: Vec<u8> = (0..6 * 1024 * 1024u32).map(|i| (i % 253) as u8).collect();
        let total = data.len() as u64;
        let (from, len) = (1_234_567u64, 3_000_001u64);
        let expected = data[from as usize..(from + len) as usize].to_vec();
        let url = range_server(Arc::new(data), "\"w1\"").await;
        let dir = std::env::temp_dir().join(format!("mdm-window-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part = dir.join("slice.part");
        let job = Arc::new(Job {
            window: Some((from, total)),
            if_range: Some("\"w1\"".into()),
            ..Arc::try_unwrap(local_job(&url, part.clone(), len, None))
                .ok()
                .unwrap()
        });
        assert!(run(job.clone()).await.unwrap());
        assert!(job.progress.segments().len() > 1);
        assert_eq!(std::fs::read(&part).unwrap(), expected);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn busy_and_expired_hosts_are_recognized_end_to_end() {
        use axum::http::StatusCode as S;
        let hits = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counter = hits.clone();
        let app = axum::Router::new().route(
            "/file.bin",
            axum::routing::get(move || {
                let n = counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                async move {
                    match n {
                        0 => (
                            S::TOO_MANY_REQUESTS,
                            [("retry-after", "7".to_string())],
                            Vec::new(),
                        ),
                        1 => (S::FORBIDDEN, [("x-n", "1".to_string())], Vec::new()),
                        _ => (
                            S::OK,
                            [("content-length", "4".to_string())],
                            b"done".to_vec(),
                        ),
                    }
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let url = format!("http://{addr}/file.bin");
        let client = Client::new();

        let busy = probe(&client, &url, &HeaderMap::new()).await.unwrap_err();
        assert_eq!(
            crate::media::classify_failure(&format!("{busy:#}")),
            crate::media::Failure::Wait(7)
        );
        let expired = probe(&client, &url, &HeaderMap::new()).await.unwrap_err();
        assert_eq!(
            crate::media::classify_failure(&format!("{expired:#}")),
            crate::media::Failure::Expired
        );
        let ok = probe(&client, &url, &HeaderMap::new()).await.unwrap();
        assert_eq!(ok.total, Some(4));
    }

    #[test]
    fn refuses_downloads_bigger_than_the_drive() {
        let part = std::env::temp_dir().join("mdm-space-check.part");
        assert!(ensure_space(&part, 1).is_ok());
        assert!(ensure_space(&part, u64::MAX / 2).is_err());
    }

    #[test]
    fn spreads_connections_over_the_addresses_of_one_family() {
        let a = |s: &str| s.parse::<std::net::SocketAddr>().unwrap();
        let mut addrs = vec![a("1.1.1.1:0"), a("2.2.2.2:0"), a("3.3.3.3:0"), a("[::1]:0")];
        spread(&mut addrs, 1);
        assert_eq!(
            addrs,
            [a("2.2.2.2:0"), a("3.3.3.3:0"), a("1.1.1.1:0"), a("[::1]:0")]
        );
        let mut one = vec![a("1.1.1.1:0")];
        spread(&mut one, 7);
        assert_eq!(one, [a("1.1.1.1:0")]);
        spread(&mut [], 3);
    }

    #[tokio::test]
    #[ignore = "needs network access"]
    async fn engine_network_spread_resolver_connects() {
        let client = reqwest::Client::builder()
            .dns_resolver(Arc::new(SpreadResolver::default()))
            .build()
            .unwrap();
        for _ in 0..3 {
            let r = client
                .get("https://github.com/robots.txt")
                .send()
                .await
                .unwrap();
            assert!(r.status().is_success());
            println!("{:?}", r.remote_addr());
        }
    }

    #[test]
    fn reconnects_only_a_connection_far_slower_than_the_others() {
        let mb = 1024 * 1024;
        let p = Progress::new(Some(400 * mb), &[], 4);
        let started = Instant::now() - Duration::from_secs(10);
        {
            let mut segs = p.segs.lock();
            for i in 0..4u64 {
                let start = i * 100 * mb;
                let done = if i == 3 { mb } else { 30 * mb };
                segs.push(Seg {
                    start,
                    end: start + 100 * mb,
                    pos: start + done,
                    written: start + done,
                    busy: true,
                    since: Some((started, start)),
                });
            }
        }
        assert!(!p.lagging(0));
        assert!(p.lagging(3));
        assert!(!p.lagging(3), "measured again after the reconnect");
    }

    #[test]
    fn a_finished_connection_carries_on_into_the_untouched_next_segment() {
        const M: u64 = 1024 * 1024;
        let p = Progress::new(Some(64 * M), &[], 4);
        p.init_segments(64 * M);
        let first = p.claim(None).unwrap();
        p.segs.lock()[first].pos = 16 * M;
        assert!(p.extend(first), "segment 2 is free and untouched");
        {
            let segs = p.segs.lock();
            assert_eq!(segs[first].end, 32 * M);
            assert_eq!(segs[1].end, segs[1].start, "the taken segment is empty, not counted twice");
            let covered: u64 = segs.iter().map(|s| s.end - s.start).sum();
            assert_eq!(covered, 64 * M);
        }
        let third = p.claim(None).unwrap();
        assert_eq!(
            p.segs.lock()[third].start,
            48 * M,
            "a new connection leaves the segment right behind a streaming one to it"
        );
        p.segs.lock()[first].pos = 32 * M;
        assert!(p.extend(first), "segment 3 is still free and untouched");
        p.segs.lock()[first].pos = 48 * M;
        assert!(!p.extend(first), "the next segment has its own connection");

        // A segment that already holds data (from a resumed download) is never streamed over.
        let q = Progress::new(Some(64 * M), &[], 4);
        q.init_segments(64 * M);
        let a = q.claim(None).unwrap();
        {
            let mut segs = q.segs.lock();
            segs[a].pos = 16 * M;
            segs[1].pos = 17 * M;
            segs[1].written = 17 * M;
        }
        assert!(!q.extend(a));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn one_connection_streams_through_free_segments_with_one_request() {
        let data: Vec<u8> = (0..8 * 1024 * 1024u32)
            .map(|i| (i.wrapping_mul(2654435761) >> 11) as u8)
            .collect();
        let expected = {
            use sha2::Digest;
            hex::encode(sha2::Sha256::digest(&data))
        };
        let total = data.len() as u64;
        let url = range_server(Arc::new(data), "\"v1\"").await;
        let dir = std::env::temp_dir().join(format!("mdm-engine-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part = dir.join("file.bin.part");
        let quarter = total / 4;
        let saved: Vec<SegmentState> = (0..4)
            .map(|i| SegmentState { start: i * quarter, end: (i + 1) * quarter, pos: i * quarter })
            .collect();
        let mut job = Arc::try_unwrap(local_job(&url, part.clone(), total, Some("\"v1\"".into()))).ok().unwrap();
        job.progress = Progress::new(Some(total), &saved, 1);
        let job = Arc::new(job);
        assert!(run(job.clone()).await.unwrap());
        assert_eq!(sha256(&part), expected);
        let segs = job.progress.segments();
        let used: Vec<_> = segs.iter().filter(|s| s.end > s.start).collect();
        assert_eq!(used.len(), 1, "one connection read the whole file in one response: {segs:?}");
        assert_eq!((used[0].start, used[0].end), (0, total));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn new_connections_start_where_no_stream_is_headed() {
        const M: u64 = 1024 * 1024;
        let p = Progress::new(Some(64 * M), &[], 16);
        p.init_segments(64 * M);
        let start = |i: usize| p.segs.lock()[i].start;
        let a = p.claim(None).unwrap();
        assert_eq!(start(a), 0, "nothing leads into the first segment");
        let b = p.claim(None).unwrap();
        assert_eq!(start(b), 32 * M, "halfway into the run the first connection streams into");
        let c = p.claim(None).unwrap();
        assert_eq!(start(c), 16 * M);
        // A segment that holds data from an earlier run is taken before any run is split.
        p.segs.lock()[13].pos = 52 * M + 1;
        p.segs.lock()[13].written = 52 * M + 1;
        let d = p.claim(None).unwrap();
        assert_eq!(d, 13);
    }

    #[test]
    fn a_refused_steal_goes_back_to_the_connection_before_it() {
        const M: u64 = 1024 * 1024;
        let p = Progress::new(Some(64 * M), &[], 4);
        p.init_segments(64 * M);
        for _ in 0..4 {
            p.claim(None).unwrap();
        }
        let stolen = p.claim(None).unwrap();
        let (from, to) = { let s = p.segs.lock()[stolen]; (s.start, s.end) };
        let victim = p.segs.lock().iter().position(|s| s.end == from).unwrap();
        p.release(stolen);
        p.hand_back(stolen);
        let segs = p.segs.lock();
        assert_eq!(segs[victim].end, to, "the connection before it reads on into it");
        assert_eq!(segs[stolen].end, segs[stolen].start);
        let covered: u64 = segs.iter().map(|s| s.end - s.start).sum();
        assert_eq!(covered, 64 * M);
    }

    #[test]
    fn only_connections_beyond_the_target_that_stream_retire() {
        let p = Progress::new(Some(64 * 1024 * 1024), &[], 2);
        let mut a = Streaming::new(&p);
        let mut b = Streaming::new(&p);
        assert!(!a.retire(), "two streaming, two wanted");
        let mut c = Streaming::new(&p);
        assert!(c.retire());
        assert!(!a.retire() && !b.retire(), "one excess retires one connection");
        drop(c);
        assert_eq!(p.streaming.load(Ordering::Relaxed), 2);
        drop((a, b));
        assert_eq!(p.streaming.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn claims_and_steals() {
        let p = Progress::new(Some(64 * 1024 * 1024), &[], 4);
        p.init_segments(64 * 1024 * 1024);
        assert_eq!(p.segs.lock().len(), 4);
        for _ in 0..4 {
            assert!(p.claim(None).is_some());
        }
        let stolen = p.claim(None).unwrap();
        let segs = p.segs.lock();
        assert_eq!(segs.len(), 5);
        assert_eq!(segs[stolen].end - segs[stolen].start, 8 * 1024 * 1024);
        let covered: u64 = segs.iter().map(|s| s.end - s.start).sum();
        assert_eq!(covered, 64 * 1024 * 1024);
    }

    #[test]
    fn slow_connections_hand_most_of_their_work_to_fast_ones() {
        let now = Instant::now();
        let started = now - Duration::from_secs(2);
        let seg = |start: u64, pos: u64, end: u64| Seg {
            start,
            end,
            pos,
            written: pos,
            busy: true,
            since: Some((started, start)),
        };
        let mb = 1024 * 1024;
        let segs = [
            seg(0, 4 * mb, 8 * mb),
            seg(8 * mb, 8 * mb + mb / 8, 16 * mb),
        ];
        let (victim, at) = split_plan(&segs, now, Some(4.0 * mb as f64)).unwrap();
        assert_eq!(victim, 1);
        let kept = at - segs[1].pos;
        assert!(kept < mb / 4, "slow connection kept {kept} bytes");

        let segs = [seg(0, 6 * mb, 8 * mb)];
        let (_, at) = split_plan(&segs, now, Some(64.0 * 1024.0)).unwrap();
        assert!(at - segs[0].pos > 2 * mb * 9 / 10);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_stalled_connection_does_not_hold_up_the_download() {
        let took = paced_download(4 << 20, |n| {
            if n == 2 {
                Pace::StallAfter(64 << 10)
            } else {
                Pace::Rate(0)
            }
        })
        .await;
        assert!(took < Duration::from_secs(15), "took {took:?}");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn caps_each_request_and_continues_on_the_same_connection() {
        let data: Vec<u8> = (0..6 * 1024 * 1024u32).map(|i| (i % 251) as u8).collect();
        let expected = {
            use sha2::Digest;
            hex::encode(sha2::Sha256::digest(&data))
        };
        let total = data.len() as u64;
        let url = range_server(Arc::new(data), "\"v1\"").await;
        let dir = std::env::temp_dir().join(format!("mdm-cap-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part = dir.join("file.bin.part");
        let mut job = local_job(&url, part.clone(), total, None);
        Arc::get_mut(&mut job).unwrap().max_request = Some(512 * 1024);
        assert!(run(job).await.unwrap());
        assert_eq!(sha256(&part), expected);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn small_files_get_one_segment() {
        let p = Progress::new(Some(1000), &[], 8);
        p.init_segments(1000);
        assert_eq!(p.segs.lock().len(), 1);
        assert!(p.claim(None).is_some());
        assert!(p.claim(None).is_none());
    }

    #[test]
    fn adds_connections_only_while_the_download_gets_faster() {
        let mb = 1024 * 1024;
        let job = local_job(
            "http://127.0.0.1:9/x",
            PathBuf::from("x.part"),
            400 * mb,
            None,
        );
        let p = &job.progress;
        p.set_target(4);
        p.allow_growth(16);
        let mut g = Grower::new(0);
        let window = |g: &mut Grower, bytes: u64| {
            let running = p.target.load(Ordering::Relaxed);
            if g.settle.is_some() {
                g.settle = Some(Instant::now() - Duration::from_millis(1));
                g.tick(&job, running, 0);
            }
            g.at -= GROW_WINDOW;
            p.received.fetch_add(bytes, Ordering::Relaxed);
            g.tick(&job, running, 0);
            p.target.load(Ordering::Relaxed)
        };
        assert_eq!(
            window(&mut g, 12 * mb),
            4,
            "waits while the connections start"
        );
        assert_eq!(window(&mut g, 12 * mb), 8, "doubles while there are few");
        assert_eq!(
            window(&mut g, 24 * mb),
            16,
            "8 connections were twice as fast, so try 16"
        );
        assert_eq!(
            window(&mut g, 30 * mb),
            8,
            "16 were not fast enough, so back to 8"
        );
        assert_eq!(window(&mut g, 60 * mb), 8, "and it stops trying");

        p.set_target(4);
        p.allow_growth(16);
        let mut g = Grower::new(p.received.load(Ordering::Relaxed));
        window(&mut g, 12 * mb);
        assert_eq!(window(&mut g, 12 * mb), 8);
        p.set_target(3);
        assert_eq!(
            window(&mut g, 40 * mb),
            3,
            "a change by hand ends the growth"
        );
    }

    #[test]
    fn big_files_start_with_more_connections() {
        let mb = 1024 * 1024;
        let min = 32 * mb;
        assert_eq!(fast_start(8, Some(200 * mb), min), FAST_START);
        assert_eq!(fast_start(8, Some(32 * mb), min), FAST_START);
        assert_eq!(fast_start(8, Some(31 * mb), min), 8);
        assert_eq!(fast_start(8, Some(31 * mb), 10 * mb), FAST_START);
        assert_eq!(fast_start(8, None, min), 8);
        assert_eq!(fast_start(1, Some(200 * mb), min), 1);
        assert_eq!(fast_start(32, Some(200 * mb), min), 32);
    }

    #[test]
    fn grows_in_big_steps_first_and_asks_for_a_fair_gain() {
        assert_eq!(grow_step(1), 2);
        assert_eq!(grow_step(8), 8);
        assert_eq!(grow_step(16), 8);
        assert_eq!(grow_step(40), 20);
        assert!((grow_needed(8, 16) - 1.5).abs() < 1e-9);
        assert!((grow_needed(16, 24) - 1.25).abs() < 1e-9);
        assert!((grow_needed(60, 64) - GROW_MIN_GAIN).abs() < 1e-9);
    }

    #[test]
    fn a_full_drive_is_named_in_plain_words() {
        let full = DiskError(std::io::Error::from(std::io::ErrorKind::StorageFull));
        assert!(full.to_string().contains("drive is full"));
        let other = DiskError(std::io::Error::other("locked"));
        assert!(other.to_string().contains("could not write the file"));
        let any: anyhow::Error = full.into();
        assert!(any.is::<DiskError>());
    }

    #[test]
    fn a_refused_connection_lowers_the_count_while_others_work() {
        let p = Progress::new(Some(64 * 1024 * 1024), &[], 6);
        p.init_segments(64 * 1024 * 1024);
        p.allow_growth(12);
        assert!(!p.give_way(), "nothing else is downloading");
        for _ in 0..3 {
            p.claim(None);
        }
        assert!(p.give_way());
        assert_eq!(p.target.load(Ordering::Relaxed), 5);
        assert_eq!(p.ceiling.load(Ordering::Relaxed), 0);
        p.target.store(3, Ordering::Relaxed);
        assert!(!p.give_way(), "the refused one tries again later");
        assert_eq!(
            p.target.load(Ordering::Relaxed),
            3,
            "never below the working ones"
        );
        p.target.store(5, Ordering::Relaxed);
        for _ in 0..4 {
            p.started_working();
        }
        p.stopped_working();
        assert!(p.give_way());
        assert_eq!(
            p.target.load(Ordering::Relaxed),
            4,
            "never below what already worked side by side"
        );
        assert!(!p.give_way());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_site_that_allows_fewer_connections_is_not_hammered() {
        let data: Vec<u8> = (0..4 * 1024 * 1024u32).map(|i| (i % 253) as u8).collect();
        let expected = {
            use sha2::Digest;
            hex::encode(sha2::Sha256::digest(&data))
        };
        let total = data.len() as u64;
        let url = paced_server(Arc::new(data), |n| {
            if (2..=4).contains(&n) {
                Pace::Refuse
            } else {
                Pace::Rate(2 << 20)
            }
        })
        .await;
        probe(&Client::new(), &url, &HeaderMap::new())
            .await
            .unwrap();
        let dir = std::env::temp_dir().join(format!("mdm-refuse-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part = dir.join("file.bin.part");
        let mut job = local_job(&url, part.clone(), total, None);
        Arc::get_mut(&mut job).unwrap().retries = 6;
        let progress = job.progress.clone();
        progress.set_target(4);
        let started = Instant::now();
        assert!(run(job).await.unwrap());
        assert_eq!(sha256(&part), expected);
        let target = progress.target.load(Ordering::Relaxed);
        assert!((1..=2).contains(&target), "{target}");
        assert!(
            started.elapsed() < Duration::from_secs(12),
            "{:?}",
            started.elapsed()
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[derive(Clone, Copy)]
    enum Pace {
        Rate(u64),
        StallAfter(u64),
        DropAfter(u64),
        Refuse,
    }

    async fn paced_server(data: Arc<Vec<u8>>, pace: fn(usize) -> Pace) -> String {
        use axum::http::{HeaderMap as H, StatusCode as S};
        use axum::response::IntoResponse;
        use std::sync::atomic::AtomicUsize;
        let requests = Arc::new(AtomicUsize::new(0));
        let app = axum::Router::new().route(
            "/file.bin",
            axum::routing::get(move |headers: H| {
                let data = data.clone();
                let n = requests.fetch_add(1, Ordering::SeqCst);
                async move {
                    let total = data.len() as u64;
                    let (a, b) = headers
                        .get("range")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|v| v.strip_prefix("bytes="))
                        .and_then(|v| v.split_once('-'))
                        .and_then(|(a, b)| {
                            Some((
                                a.parse::<u64>().ok()?,
                                b.parse::<u64>().unwrap_or(total - 1).min(total - 1),
                            ))
                        })
                        .unwrap_or((0, total - 1));
                    let pace = if n == 0 { Pace::Rate(0) } else { pace(n) };
                    if matches!(pace, Pace::Refuse) {
                        return (S::SERVICE_UNAVAILABLE, [("retry-after", "1")]).into_response();
                    }
                    const STEP: u64 = 16 * 1024;
                    let body = futures_util::stream::unfold(a, move |at| {
                        let data = data.clone();
                        async move {
                            if at > b {
                                return None;
                            }
                            let next = (at + STEP).min(b + 1);
                            match pace {
                                Pace::Rate(0) => {}
                                Pace::Rate(r) => {
                                    tokio::time::sleep(Duration::from_secs_f64(
                                        (next - at) as f64 / r as f64,
                                    ))
                                    .await
                                }
                                Pace::StallAfter(n) if at >= a + n => {
                                    std::future::pending::<()>().await
                                }
                                Pace::DropAfter(n) if at >= a + n => {
                                    return Some((Err(std::io::Error::other("dropped")), b + 1));
                                }
                                Pace::StallAfter(_) | Pace::DropAfter(_) | Pace::Refuse => {}
                            }
                            let chunk =
                                bytes::Bytes::copy_from_slice(&data[at as usize..next as usize]);
                            Some((Ok::<_, std::io::Error>(chunk), next))
                        }
                    });
                    (
                        S::PARTIAL_CONTENT,
                        [
                            ("content-range", format!("bytes {a}-{b}/{total}")),
                            ("content-length", (b + 1 - a).to_string()),
                        ],
                        axum::body::Body::from_stream(body),
                    )
                        .into_response()
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{addr}/file.bin")
    }

    async fn paced_download(total: usize, pace: fn(usize) -> Pace) -> Duration {
        paced_download_with(total, pace, 8, 0).await.0
    }

    async fn paced_download_with(
        total: usize,
        pace: fn(usize) -> Pace,
        threads: u32,
        grow_to: u32,
    ) -> (Duration, u32) {
        let data: Vec<u8> = (0..total as u32)
            .map(|i| (i.wrapping_mul(2654435761) >> 11) as u8)
            .collect();
        let expected = {
            use sha2::Digest;
            hex::encode(sha2::Sha256::digest(&data))
        };
        let url = paced_server(Arc::new(data), pace).await;
        let client = Client::builder()
            .http1_only()
            .read_timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let p = probe(&client, &url, &HeaderMap::new()).await.unwrap();
        let dir = std::env::temp_dir().join(format!("mdm-paced-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part = dir.join("file.bin.part");
        let mut job = local_job(&url, part.clone(), p.total.unwrap(), None);
        Arc::get_mut(&mut job).unwrap().client = client;
        Arc::get_mut(&mut job).unwrap().retries = 4;
        let progress = job.progress.clone();
        progress.set_target(threads);
        progress.allow_growth(grow_to);
        let started = std::time::Instant::now();
        assert!(run(job).await.unwrap());
        let took = started.elapsed();
        assert_eq!(sha256(&part), expected);
        let _ = std::fs::remove_dir_all(&dir);
        (took, progress.target.load(Ordering::Relaxed))
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_line_that_keeps_dropping_still_finishes() {
        let (took, _) = paced_download_with(16 << 20, |_| Pace::DropAfter(300 << 10), 8, 0).await;
        println!("16 MB with every connection dropped after 300 KB: {took:?}");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    #[ignore = "needs MDM_BENCH_URL, a server to measure against"]
    async fn bench_external_server() {
        let url = std::env::var("MDM_BENCH_URL").expect("MDM_BENCH_URL");
        let threads: u32 = std::env::var("MDM_BENCH_THREADS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8);
        let grow: u32 = std::env::var("MDM_BENCH_GROW")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(GROW_CAP);
        let client = Client::builder()
            .http1_only()
            .read_timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let started = std::time::Instant::now();
        let p = probe(&client, &url, &HeaderMap::new()).await.unwrap();
        let dir = std::env::temp_dir().join(format!("mdm-bench-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut job = local_job(&url, dir.join("file.part"), p.total.unwrap(), None);
        Arc::get_mut(&mut job).unwrap().client = client;
        let progress = job.progress.clone();
        progress.set_target(threads);
        progress.allow_growth(grow);
        assert!(run(job).await.unwrap());
        println!(
            "{url}: {:?}, ended with {} connections",
            started.elapsed(),
            progress.target.load(Ordering::Relaxed)
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    #[ignore = "timing benchmark"]
    async fn bench_like_the_readme_comparison() {
        let capped = |_| Pace::Rate(2 << 20);
        let (fixed, _) = paced_download_with(200 << 20, capped, 8, 0).await;
        println!("200 MB, 2 MB/s per connection, 8 connections: {fixed:?}");
        let (grown, reached) = paced_download_with(200 << 20, capped, 8, GROW_CAP).await;
        println!(
            "200 MB, starting with 8 and adding while it helps: {grown:?}, ended with {reached}"
        );
        assert!(grown < fixed);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    #[ignore = "timing benchmark"]
    async fn bench_growing_connections() {
        let capped = |_| Pace::Rate(512 << 10);
        let (fixed, _) = paced_download_with(48 << 20, capped, 4, 0).await;
        println!("4 connections, each capped by the site: {fixed:?}");
        let (grown, reached) = paced_download_with(48 << 20, capped, 4, 8).await;
        println!("starting with 4 and adding while it helps: {grown:?}, ended with {reached}");
        assert!(reached > 4);
        assert!(grown < fixed);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    #[ignore = "timing benchmark"]
    async fn bench_paced_connections() {
        let slow = paced_download(16 << 20, |n| {
            Pace::Rate(if n % 4 == 1 { 64 << 10 } else { 2 << 20 })
        })
        .await;
        println!("one slow connection in four: {slow:?}");
        let stalled = paced_download(16 << 20, |n| {
            if n == 2 {
                Pace::StallAfter(64 << 10)
            } else {
                Pace::Rate(2 << 20)
            }
        })
        .await;
        println!("one stalled connection: {stalled:?}");
        let even = paced_download(16 << 20, |_| Pace::Rate(2 << 20)).await;
        println!("even connections: {even:?}");
    }

    fn sha256(path: &std::path::Path) -> String {
        use sha2::Digest;
        hex::encode(sha2::Sha256::digest(std::fs::read(path).unwrap()))
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 8)]
    #[ignore = "needs network access"]
    async fn engine_network_segmented_matches_single() {
        let url = std::env::var("SEGIRT_TEST_URL")
            .unwrap_or_else(|_| "https://nbg1-speed.hetzner.com/100MB.bin".into());
        let client = reqwest::Client::builder()
            .http1_only()
            .user_agent(crate::settings::DEFAULT_USER_AGENT)
            .tcp_nodelay(true)
            .pool_max_idle_per_host(64)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let mut headers = HeaderMap::new();
        let probe = probe_with_fallback(&client, &url, &mut headers)
            .await
            .unwrap();
        println!("probe: {probe:?}");
        let total = probe.total.expect("server must report a size");
        assert!(probe.resumable, "server must support ranges");

        let dir = std::env::temp_dir().join(format!("multron-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut results = Vec::new();
        for (threads, resumable) in [(8u32, true), (1u32, false)] {
            let part = dir.join(format!("t{threads}.part"));
            let progress = Progress::new(Some(total), &[], threads);
            let job = Arc::new(Job {
                client: client.clone(),
                url: probe.final_url.clone(),
                headers: headers.clone(),
                part: part.clone(),
                resumable,
                progress: progress.clone(),
                cancel: CancellationToken::new(),
                limiters: Vec::new(),
                retries: 4,
                transform: None,
                if_range: probe.validator.clone(),
                max_request: None,
                window: None,
            });
            let started = std::time::Instant::now();
            assert!(run(job).await.unwrap(), "download did not complete");
            let secs = started.elapsed().as_secs_f64();
            let len = std::fs::metadata(&part).unwrap().len();
            assert_eq!(len, total);
            println!(
                "{threads} connection(s): {:.1} MB in {secs:.2}s = {:.2} MB/s",
                total as f64 / 1048576.0,
                total as f64 / 1048576.0 / secs
            );
            results.push(sha256(&part));
        }
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(
            results[0], results[1],
            "segmented and single downloads differ"
        );
        println!("sha256 {}", results[0]);
    }
}

#[cfg(test)]
mod origin_tests {
    use super::*;

    #[test]
    fn drops_credentials_for_another_origin_only() {
        let full = || {
            let mut h = HeaderMap::new();
            h.insert(reqwest::header::COOKIE, "sid=1".parse().unwrap());
            h.insert(reqwest::header::AUTHORIZATION, "Basic eA==".parse().unwrap());
            h.insert(reqwest::header::REFERER, "https://a.example/".parse().unwrap());
            h
        };
        let mut same = full();
        keep_credentials_on_origin(&mut same, "https://a.example/f?x=1", "https://a.example/cdn/f");
        assert!(same.contains_key(reqwest::header::COOKIE));
        assert!(same.contains_key(reqwest::header::AUTHORIZATION));
        for other in [
            "https://cdn.example/f",
            "http://a.example/f",
            "https://a.example:8443/f",
        ] {
            let mut h = full();
            keep_credentials_on_origin(&mut h, "https://a.example/f", other);
            assert!(!h.contains_key(reqwest::header::COOKIE), "{other}");
            assert!(!h.contains_key(reqwest::header::AUTHORIZATION), "{other}");
            assert!(h.contains_key(reqwest::header::REFERER));
        }
    }
}

#[cfg(test)]
mod resume_rule_tests {
    use super::*;

    fn probe(total: Option<u64>, resumable: bool, validator: Option<&str>) -> ProbeResult {
        ProbeResult {
            final_url: "https://a.example/f".into(),
            total,
            resumable,
            filename: None,
            content_type: None,
            validator: validator.map(str::to_string),
        }
    }

    #[test]
    fn reuses_parts_only_for_the_same_file() {
        let p = probe(Some(100), true, Some("\"v1\""));
        assert!(can_resume(Some("\"v1\""), Some(100), Some(100), &p));
        assert!(!can_resume(Some("\"v1\""), Some(100), Some(100), &probe(Some(100), true, Some("\"v2\""))));
        assert!(!can_resume(Some("\"v1\""), Some(100), Some(100), &probe(Some(100), true, None)));
        assert!(!can_resume(Some("\"v1\""), Some(90), Some(100), &p));
        assert!(!can_resume(Some("\"v1\""), Some(100), Some(50), &p));
        assert!(!can_resume(Some("\"v1\""), Some(100), None, &p));
        assert!(!can_resume(Some("\"v1\""), Some(100), Some(100), &probe(Some(100), false, Some("\"v1\""))));
        assert!(can_resume(None, Some(100), Some(100), &probe(Some(100), true, None)));
        // A validator that appears now cannot vouch for parts saved without one.
        assert!(!can_resume(None, Some(100), Some(100), &probe(Some(100), true, Some("\"v2\""))));
    }

    #[test]
    fn reads_retry_after_in_both_forms() {
        assert_eq!(retry_after_secs("120"), Some(120));
        assert_eq!(retry_after_secs(" 7 "), Some(7));
        let later = chrono::Utc::now() + chrono::Duration::seconds(90);
        let date = later.format("%a, %d %b %Y %H:%M:%S GMT").to_string();
        let secs = retry_after_secs(&date).unwrap();
        assert!((85..=91).contains(&secs), "{secs}");
        let past = "Wed, 21 Oct 2015 07:28:00 GMT";
        assert_eq!(retry_after_secs(past), Some(0));
        assert_eq!(retry_after_secs("soon"), None);
    }

    #[tokio::test]
    async fn lifting_the_limit_ends_a_long_wait() {
        let l = std::sync::Arc::new(limiter::Limiter::new(1));
        l.acquire(1).await;
        let waiting = {
            let l = l.clone();
            tokio::spawn(async move { l.acquire(1_000_000).await })
        };
        tokio::time::sleep(Duration::from_millis(100)).await;
        l.set_rate(0);
        tokio::time::timeout(Duration::from_secs(2), waiting)
            .await
            .expect("the wait did not end after the limit was lifted")
            .unwrap();
    }

    #[test]
    fn probe_cache_is_used_once_and_keyed_by_credentials() {
        let p = probe(Some(42), true, Some("\"x\""));
        let mut h = HeaderMap::new();
        h.insert(reqwest::header::COOKIE, "sid=1".parse().unwrap());
        let url = format!("https://cache.example/{}", uuid::Uuid::new_v4());
        remember_probe(probe_key(&url, &h), &p, false);
        let mut other = h.clone();
        other.insert(reqwest::header::COOKIE, "sid=2".parse().unwrap());
        assert!(cached_probe(probe_key(&url, &other)).is_none());
        assert_eq!(cached_probe(probe_key(&url, &h)).map(|(r, _)| r.total), Some(Some(42)));
        assert!(cached_probe(probe_key(&url, &h)).is_none());
        remember_probe(probe_key(&url, &h), &probe(None, false, None), false);
        assert!(cached_probe(probe_key(&url, &h)).is_none());
    }
}
