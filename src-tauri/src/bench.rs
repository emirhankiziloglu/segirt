//! Headless entry into the download engine for repeatable measurements
//! (`cargo run --release --example segirt-bench`). It follows the same path as a
//! normal HTTP download in the manager: probe, the resume rule, connection choice
//! with fast start and growth, then the segmented or single-stream run into one
//! preallocated file.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{bail, Context, Result};
use reqwest::header::HeaderMap;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use crate::engine::{self, Job, Progress};
use crate::model::SegmentState;
use crate::settings::Settings;

/// What the manager keeps in downloads.json to continue a download later.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SavedState {
    pub segments: Vec<SegmentState>,
    pub validator: Option<String>,
    pub total: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct BenchOptions {
    pub url: String,
    pub out: PathBuf,
    /// Connection cap, like Settings → Connections (default 8).
    pub threads: u32,
    /// Add connections while it helps (Settings.autoConnections).
    pub grow: bool,
    /// Start big files with more connections (Settings.fastStartBigFiles).
    pub fast_start: bool,
    /// Stop after this many bytes to simulate a pause (0 = run to the end).
    pub stop_after: u64,
    /// Continue from an earlier run's saved state.
    pub resume: Option<SavedState>,
    /// Write the state to this file periodically, like the manager persisting
    /// downloads.json, so a killed process can be resumed.
    pub state_file: Option<(PathBuf, Duration)>,
    /// Ask for closed ranges only (`bytes=a-b`), the engine before segment takeover; for A/B runs.
    pub closed_ranges: bool,
    /// Probe once before the timer starts, as the add window does, so the
    /// timed run can reuse that answer.
    pub prewarm: bool,
}

#[derive(Debug, Clone)]
pub struct BenchReport {
    pub probe_ms: f64,
    /// Time from start until the first payload byte was written.
    pub first_byte_ms: f64,
    pub total_ms: f64,
    pub bytes: u64,
    pub resumable: bool,
    pub peak_connections: u32,
    pub finished: bool,
    /// The saved parts could not be trusted and the download started over.
    pub restarted: bool,
    pub state: SavedState,
}

pub fn sha256_file(path: &Path) -> Result<String> {
    use sha2::Digest;
    use std::io::Read;
    let mut f = std::fs::File::open(path)?;
    let mut h = sha2::Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

fn write_state(path: &Path, state: &SavedState) {
    let tmp = path.with_extension("tmp");
    if let Ok(text) = serde_json::to_string(state) {
        if std::fs::write(&tmp, text).is_ok() {
            let _ = std::fs::rename(&tmp, path);
        }
    }
}

pub async fn download(opts: BenchOptions) -> Result<BenchReport> {
    let settings = Settings::default();
    let client = crate::manager::build_engine_client(&settings);
    if opts.prewarm {
        let mut warm = HeaderMap::new();
        engine::probe_and_remember(&client, &opts.url, &mut warm).await?;
    }
    let mut headers = HeaderMap::new();
    let started = Instant::now();
    let probe = engine::probe_with_fallback(&client, &opts.url, &mut headers).await?;
    let probe_ms = started.elapsed().as_secs_f64() * 1000.0;
    let part = crate::util::part_path(&opts.out);

    let mut restarted = false;
    let saved = match &opts.resume {
        Some(s) => {
            let part_len = std::fs::metadata(&part).map(|m| m.len()).ok();
            if engine::can_resume(s.validator.as_deref(), s.total, part_len, &probe) {
                s.segments.clone()
            } else {
                restarted = true;
                let _ = std::fs::remove_file(&part);
                Vec::new()
            }
        }
        None => {
            let _ = std::fs::remove_file(&part);
            Vec::new()
        }
    };

    let mut threads = opts.threads.max(1);
    let growing = opts.grow && threads > 1;
    if growing && opts.fast_start && probe.resumable {
        let done: u64 = saved.iter().map(|s| s.pos.saturating_sub(s.start)).sum();
        threads = engine::fast_start(
            threads,
            probe.total.map(|t| t.saturating_sub(done)),
            settings.fast_start_min_mb as u64 * 1024 * 1024,
        );
    }
    let progress = Progress::new(probe.total, &saved, threads);
    if growing {
        progress.allow_growth(engine::GROW_CAP.max(threads));
    }
    let cancel = CancellationToken::new();
    let job = Arc::new(Job {
        client,
        url: probe.final_url.clone(),
        headers,
        part: part.clone(),
        resumable: probe.resumable,
        progress: progress.clone(),
        cancel: cancel.clone(),
        limiters: Vec::new(),
        retries: settings.retries,
        transform: None,
        if_range: probe.validator.clone(),
        // A request cap no transfer reaches keeps the old closed ranges without limiting anything.
        max_request: opts.closed_ranges.then_some(u64::MAX / 4),
        window: None,
    });

    let state_of = {
        let validator = probe.validator.clone();
        let total = probe.total;
        move |p: &Progress| SavedState { segments: p.segments(), validator: validator.clone(), total }
    };
    let base = progress.downloaded();
    let watch = {
        let progress = progress.clone();
        let cancel = cancel.clone();
        let stop_after = opts.stop_after;
        let state_file = opts.state_file.clone();
        let state_of = state_of.clone();
        tokio::spawn(async move {
            let mut first: Option<f64> = None;
            let mut peak = 0u32;
            let mut last_save = Instant::now();
            loop {
                let now = progress.downloaded();
                if first.is_none() && now > base {
                    first = Some(started.elapsed().as_secs_f64() * 1000.0);
                }
                peak = peak.max(progress.connections.load(Ordering::Relaxed));
                if let Some((path, every)) = &state_file {
                    if last_save.elapsed() >= *every {
                        write_state(path, &state_of(&progress));
                        last_save = Instant::now();
                    }
                }
                if stop_after > 0 && now.saturating_sub(base) >= stop_after {
                    cancel.cancel();
                }
                if cancel.is_cancelled() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
            (first, peak)
        })
    };
    let finished = engine::run(job).await.context("download failed")?;
    let total_ms = started.elapsed().as_secs_f64() * 1000.0;
    cancel.cancel();
    let (first, peak) = watch.await.unwrap_or((None, 0));
    let bytes = progress.downloaded();
    let state = state_of(&progress);
    if let Some((path, _)) = &opts.state_file {
        write_state(path, &state);
    }
    if finished {
        if let Some(t) = probe.total {
            let len = std::fs::metadata(&part)?.len();
            if len != t {
                bail!("file length {len} differs from the reported size {t}");
            }
        }
        std::fs::rename(&part, &opts.out)?;
    }
    Ok(BenchReport {
        probe_ms,
        first_byte_ms: first.unwrap_or(f64::NAN),
        total_ms,
        bytes,
        resumable: probe.resumable,
        peak_connections: peak,
        finished,
        restarted,
        state,
    })
}
