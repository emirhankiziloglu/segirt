use std::collections::{HashMap, HashSet};

use chrono::{Datelike, Local, Timelike};
use serde::Deserialize;

use super::*;
use crate::rss::{self, RssItem};
use crate::settings::parse_hhmm;

const RSS_KEEP_ITEMS: usize = 200;
const RSS_KEEP_DOWNLOADED: usize = 5000;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedState {
    pub title: Option<String>,
    pub items: Vec<RssItem>,
    pub error: Option<String>,
    pub updated: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
struct RssStore {
    feeds: HashMap<String, FeedState>,
    downloaded: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FeedView {
    pub url: String,
    pub name: String,
    pub enabled: bool,
    pub state: FeedState,
    pub downloaded: Vec<String>,
}

pub struct AutoState {
    applied: Option<(u64, u64, u64)>,
    when_done_armed: bool,
    power: PowerPlan,
    rss_last: Option<Instant>,
    rss_busy: bool,
    rss: Option<RssStore>,
}

impl Default for AutoState {
    fn default() -> Self {
        Self {
            applied: None,
            when_done_armed: false,
            power: PowerPlan::default(),
            rss_last: None,
            rss_busy: false,
            rss: None,
        }
    }
}

/// Scheduler events that already fired today ("<date> <queue> start <hh:mm>"), so a minute never fires twice.
static SCHEDULER_FIRED: parking_lot::Mutex<Vec<String>> = parking_lot::Mutex::new(Vec::new());
static RETRIES: parking_lot::Mutex<Option<HashMap<String, (u32, Instant)>>> =
    parking_lot::Mutex::new(None);
/// Matching items a feed may start on its first read (newest first).
const RSS_FIRST_READ: usize = 3;

static LOW_DISK: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// The archive each download is extracting right now, so removing the
/// download can stop it.
static EXTRACTING: parking_lot::Mutex<Option<HashMap<String, Arc<crate::unpack::Progress>>>> =
    parking_lot::Mutex::new(None);

/// Stops the extraction of a download that is being removed.
pub(crate) fn cancel_extract(id: &str) {
    if let Some(p) = EXTRACTING.lock().get_or_insert_with(HashMap::new).remove(id) {
        p.cancelled.store(true, Ordering::Relaxed);
    }
}
static OPENED_DIRS: parking_lot::Mutex<Option<HashMap<PathBuf, Instant>>> =
    parking_lot::Mutex::new(None);

static IDLE: parking_lot::Mutex<Option<(Instant, Option<u64>)>> = parking_lot::Mutex::new(None);

#[cfg(windows)]
fn read_idle_secs() -> Option<u64> {
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if !unsafe { GetLastInputInfo(&mut info) }.as_bool() {
        return None;
    }
    let now = unsafe { GetTickCount() };
    Some(u64::from(now.wrapping_sub(info.dwTime)) / 1000)
}

#[cfg(target_os = "macos")]
fn read_idle_secs() -> Option<u64> {
    let out = std::process::Command::new("ioreg")
        .args(["-c", "IOHIDSystem", "-d", "4"])
        .output()
        .ok()?;
    parse_ioreg_idle(&String::from_utf8_lossy(&out.stdout))
}

#[cfg(any(target_os = "macos", test))]
fn parse_ioreg_idle(text: &str) -> Option<u64> {
    let line = text.lines().find(|l| l.contains("\"HIDIdleTime\""))?;
    let nanos: u64 = line.rsplit('=').next()?.trim().parse().ok()?;
    Some(nanos / 1_000_000_000)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn read_idle_secs() -> Option<u64> {
    let gnome = std::process::Command::new("gdbus")
        .args([
            "call",
            "--session",
            "--dest",
            "org.gnome.Mutter.IdleMonitor",
            "--object-path",
            "/org/gnome/Mutter/IdleMonitor/Core",
            "--method",
            "org.gnome.Mutter.IdleMonitor.GetIdletime",
        ])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| parse_gdbus_idle(&String::from_utf8_lossy(&o.stdout)));
    if gnome.is_some() {
        return gnome;
    }
    let out = std::process::Command::new("xprintidle")
        .output()
        .ok()
        .filter(|o| o.status.success())?;
    let millis: u64 = String::from_utf8_lossy(&out.stdout).trim().parse().ok()?;
    Some(millis / 1000)
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn parse_gdbus_idle(text: &str) -> Option<u64> {
    let rest = text.trim().trim_start_matches('(').trim_start();
    let rest = rest.strip_prefix("uint64").unwrap_or(rest);
    let digits: String = rest
        .chars()
        .skip_while(|c| c.is_whitespace())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    Some(digits.parse::<u64>().ok()? / 1000)
}

static BATTERY_PAUSED: parking_lot::Mutex<Option<Vec<String>>> = parking_lot::Mutex::new(None);
static METERED_PAUSED: parking_lot::Mutex<Option<Vec<String>>> = parking_lot::Mutex::new(None);
static CAP_PAUSED: parking_lot::Mutex<Option<Vec<String>>> = parking_lot::Mutex::new(None);
/// The last metered check, for the status bar.
static METERED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn metered_now() -> bool {
    METERED.load(Ordering::Relaxed)
}

/// Whether Windows treats the internet connection as metered (it may cost money or have a limit).
#[cfg(windows)]
fn on_metered() -> Option<bool> {
    use windows::Networking::Connectivity::{NetworkCostType, NetworkInformation};
    let profile = NetworkInformation::GetInternetConnectionProfile().ok()?;
    let cost = profile.GetConnectionCost().ok()?;
    let kind = cost.NetworkCostType().ok()?;
    Some(
        matches!(kind, NetworkCostType::Fixed | NetworkCostType::Variable)
            || cost.OverDataLimit().unwrap_or(false)
            || cost.Roaming().unwrap_or(false),
    )
}

#[cfg(not(windows))]
fn on_metered() -> Option<bool> {
    None
}

#[cfg(all(test, windows))]
mod metered_tests {
    /// Reads the real connection cost from Windows; needs a network, so run by hand.
    #[test]
    #[ignore]
    fn windows_reports_the_connection_cost() {
        let m = super::on_metered();
        println!("metered: {m:?}");
        assert!(m.is_some());
    }
}

#[cfg(windows)]
fn on_battery() -> Option<bool> {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
        return None;
    }
    match status.ACLineStatus {
        0 => Some(true),
        1 => Some(false),
        _ => None,
    }
}

#[cfg(target_os = "macos")]
fn on_battery() -> Option<bool> {
    let out = std::process::Command::new("pmset")
        .args(["-g", "batt"])
        .output()
        .ok()?;
    parse_pmset(&String::from_utf8_lossy(&out.stdout))
}

#[cfg(any(target_os = "macos", test))]
fn parse_pmset(text: &str) -> Option<bool> {
    let first = text.lines().next()?;
    if first.contains("'Battery Power'") {
        Some(true)
    } else if first.contains("'AC Power'") {
        Some(false)
    } else {
        None
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn on_battery() -> Option<bool> {
    let read = |p: std::path::PathBuf| {
        std::fs::read_to_string(p)
            .map(|s| s.trim().to_string())
            .unwrap_or_default()
    };
    let supplies: Vec<(String, String)> = std::fs::read_dir("/sys/class/power_supply")
        .ok()?
        .flatten()
        .map(|d| {
            let dir = d.path();
            let kind = read(dir.join("type"));
            let state = if kind == "Mains" {
                read(dir.join("online"))
            } else {
                read(dir.join("status"))
            };
            (kind, state)
        })
        .collect();
    power_from_supplies(&supplies)
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn power_from_supplies(supplies: &[(String, String)]) -> Option<bool> {
    let batteries: Vec<&String> = supplies
        .iter()
        .filter(|(k, _)| k == "Battery")
        .map(|(_, s)| s)
        .collect();
    if batteries.is_empty() {
        return None;
    }
    let mains: Vec<&String> = supplies
        .iter()
        .filter(|(k, _)| k == "Mains")
        .map(|(_, s)| s)
        .collect();
    if !mains.is_empty() {
        return Some(!mains.iter().any(|s| s.as_str() == "1"));
    }
    Some(batteries.iter().any(|s| s.as_str() == "Discharging"))
}

fn idle_cache_for(value: Option<u64>) -> Duration {
    if cfg!(windows) {
        Duration::ZERO
    } else if value.is_some_and(|v| v >= 30) {
        Duration::from_secs(1)
    } else {
        Duration::from_secs(10)
    }
}

fn idle_secs() -> Option<u64> {
    let mut cached = IDLE.lock();
    if let Some((at, value)) = *cached {
        if at.elapsed() < idle_cache_for(value) {
            return value.map(|v| v + at.elapsed().as_secs());
        }
    }
    let value = read_idle_secs();
    *cached = Some((Instant::now(), value));
    value
}

fn retryable(error: Option<&str>) -> bool {
    let e = error.unwrap_or_default().to_ascii_lowercase();
    // Status codes only as status codes: "404" inside a byte count or a file
    // name must not stop retries.
    let refused = ["401", "403", "404", "410", "451"].iter().any(|code| {
        ["http ", "http error ", "status "]
            .iter()
            .any(|lead| e.contains(&format!("{lead}{code}")))
    });
    !refused
        && ![
        "captcha",
        "sha-256",
        "threat",
        "not encrypted",
        "blocked",
        "disabled",
    ]
    .iter()
    .any(|w| e.contains(w))
}

#[cfg(windows)]
fn keep_awake(on: bool) {
    use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_SYSTEM_REQUIRED};
    if on {
        unsafe {
            SetThreadExecutionState(ES_SYSTEM_REQUIRED);
        }
    }
}

#[cfg(not(windows))]
fn inhibitor_command() -> std::process::Command {
    let pid = std::process::id();
    if cfg!(target_os = "macos") {
        let mut c = std::process::Command::new("caffeinate");
        c.args(["-i", "-w", &pid.to_string()]);
        c
    } else {
        let mut c = std::process::Command::new("systemd-inhibit");
        c.args([
            "--what=sleep",
            "--who=Segirt",
            "--why=Downloading",
            "--mode=block",
            "/bin/sh",
            "-c",
            &format!(
                "while kill -0 {pid} 2>/dev/null && kill -0 $PPID 2>/dev/null; do sleep 5; done"
            ),
        ]);
        c
    }
}

#[cfg(not(windows))]
fn keep_awake(on: bool) {
    use std::process::{Child, Stdio};
    static INHIBITOR: parking_lot::Mutex<Option<Child>> = parking_lot::Mutex::new(None);
    static UNAVAILABLE: AtomicBool = AtomicBool::new(false);
    let mut slot = INHIBITOR.lock();
    if let Some(child) = slot.as_mut() {
        let running = matches!(child.try_wait(), Ok(None));
        if !running {
            UNAVAILABLE.store(true, Ordering::Relaxed);
            *slot = None;
        } else if !on {
            let _ = child.kill();
            let _ = child.wait();
            *slot = None;
        }
    }
    if on && slot.is_none() && !UNAVAILABLE.load(Ordering::Relaxed) {
        let mut cmd = inhibitor_command();
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        match cmd.spawn() {
            Ok(child) => *slot = Some(child),
            Err(e) => {
                tracing::debug!("cannot keep the computer awake: {e}");
                UNAVAILABLE.store(true, Ordering::Relaxed);
            }
        }
    }
}

pub fn in_schedule(s: &Settings, weekday: u8, minute: u32) -> bool {
    let (Some(from), Some(to)) = (
        parse_hhmm(&s.alt_schedule_from),
        parse_hhmm(&s.alt_schedule_to),
    ) else {
        return false;
    };
    let day_ok = |d: u8| s.alt_schedule_days.contains(&d);
    if from == to {
        return day_ok(weekday);
    }
    if from < to {
        day_ok(weekday) && minute >= from && minute < to
    } else if minute >= from {
        day_ok(weekday)
    } else {
        minute < to && day_ok((weekday + 6) % 7)
    }
}

fn shell(command: &str) -> std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("cmd");
        c.arg("/C").raw_arg(command);
        c.creation_flags(0x0800_0000);
        c
    }
    #[cfg(not(windows))]
    {
        let mut c = std::process::Command::new("/bin/sh");
        c.arg("-c").arg(command);
        c
    }
}

pub const POWER_COUNTDOWN_SECS: u64 = 60;
pub const EVT_POWER: &str = "power://countdown";

/// The OS command for a power action. It never forces running programs to close:
/// on Windows `shutdown /t N` with N > 0 implies `/f`, so Segirt counts down itself
/// and then asks Windows with `/t 0`.
pub fn power_command(action: &str) -> Option<&'static str> {
    Some(match action {
        "sleep" if cfg!(windows) => "rundll32.exe powrprof.dll,SetSuspendState 0,1,0",
        "sleep" if cfg!(target_os = "macos") => "pmset sleepnow",
        "sleep" => "systemctl suspend",
        "shutdown" if cfg!(windows) => "shutdown /s /t 0",
        "shutdown" if cfg!(target_os = "macos") => {
            "osascript -e 'tell app \"System Events\" to shut down'"
        }
        "shutdown" => "systemctl poweroff",
        "restart" if cfg!(windows) => "shutdown /r /t 0",
        "restart" if cfg!(target_os = "macos") => {
            "osascript -e 'tell app \"System Events\" to restart'"
        }
        "restart" => "systemctl reboot",
        _ => return None,
    })
}

/// Development builds only simulate power actions unless SEGIRT_POWER_REAL is set.
/// SEGIRT_POWER_DRYRUN forces the simulation in release builds too.
pub fn power_dry_run() -> bool {
    std::env::var_os("SEGIRT_POWER_DRYRUN").is_some()
        || (cfg!(debug_assertions) && std::env::var_os("SEGIRT_POWER_REAL").is_none())
}

fn system_action(action: &str, dry_log: Option<&Path>) -> Result<String> {
    let Some(command) = power_command(action) else {
        bail!("unknown action {action}");
    };
    if let Some(log) = dry_log {
        use std::io::Write;
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(log)?;
        writeln!(f, "{} {action}: {command}", crate::util::now_ms())?;
        return Ok(command.to_string());
    }
    shell(command).spawn()?;
    Ok(command.to_string())
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PowerCountdown {
    pub action: String,
    pub deadline_ms: i64,
    pub seconds: u64,
    pub dry_run: bool,
}

/// What the queue-end power action should do after one check.
#[derive(Debug, PartialEq)]
pub enum PowerStep {
    Idle,
    Watching,
    Start,
    Wait,
    Fire,
    /// A watched download failed or was paused, so the action is called off.
    Abort(String),
    /// New work arrived during the countdown; keep watching it.
    Restart,
}

#[derive(Default, Debug)]
pub struct PowerPlan {
    watched: HashSet<String>,
    deadline: Option<Instant>,
}

impl PowerPlan {
    /// `busy` are the downloads still running or waiting, `stopped` the ids of
    /// failed or paused downloads.
    pub fn step(
        &mut self,
        enabled: bool,
        busy: &[String],
        stopped: &HashSet<String>,
        now: Instant,
        countdown: Duration,
    ) -> PowerStep {
        if !enabled {
            self.watched.clear();
            self.deadline = None;
            return PowerStep::Idle;
        }
        if let Some(id) = self.watched.iter().find(|id| stopped.contains(*id)) {
            let id = id.clone();
            self.watched.clear();
            self.deadline = None;
            return PowerStep::Abort(id);
        }
        if !busy.is_empty() {
            self.watched.extend(busy.iter().cloned());
            if self.deadline.take().is_some() {
                return PowerStep::Restart;
            }
            return PowerStep::Watching;
        }
        if self.watched.is_empty() {
            return PowerStep::Idle;
        }
        match self.deadline {
            None => {
                self.deadline = Some(now + countdown);
                PowerStep::Start
            }
            Some(d) if now >= d => {
                self.watched.clear();
                self.deadline = None;
                PowerStep::Fire
            }
            Some(_) => PowerStep::Wait,
        }
    }

    pub fn cancel(&mut self) -> bool {
        let had = self.deadline.is_some() || !self.watched.is_empty();
        self.watched.clear();
        self.deadline = None;
        had
    }

    pub fn remaining(&self, now: Instant) -> Option<Duration> {
        self.deadline.map(|d| d.saturating_duration_since(now))
    }
}

/// Slow mode turned on by hand: on until the user turns it off, or until its end time.
pub(crate) fn slow_mode_on(s: &Settings, now: i64) -> bool {
    s.alt_speed_enabled && (s.alt_speed_until == 0 || now < s.alt_speed_until)
}

impl Manager {
    pub fn alt_active(&self) -> bool {
        let s = self.settings.read();
        if slow_mode_on(&s, now_ms()) {
            return true;
        }
        if !s.alt_schedule_enabled {
            return false;
        }
        let now = Local::now();
        in_schedule(
            &s,
            now.weekday().num_days_from_monday() as u8,
            now.hour() * 60 + now.minute(),
        )
    }

    fn busy(&self) -> bool {
        self.entries
            .lock()
            .iter()
            .any(|e| e.rec.status == Status::Active)
    }

    fn keep_awake_tick(&self) {
        keep_awake(self.settings.read().prevent_sleep && self.busy());
    }

    fn disk_guard_tick(self: &Arc<Self>) {
        let s = self.settings();
        if s.min_free_gb == 0 {
            if LOW_DISK.swap(false, Ordering::Relaxed) {
                self.schedule();
            }
            return;
        }
        let dir = if s.download_dir.trim().is_empty() {
            self.paths.data.clone()
        } else {
            PathBuf::from(s.download_dir.trim())
        };
        let Ok(free) = fs4::available_space(&dir) else {
            return;
        };
        let limit = u64::from(s.min_free_gb) * 1024 * 1024 * 1024;
        if free >= limit {
            if LOW_DISK.swap(false, Ordering::Relaxed) {
                // Space is back: what waited in the queue may start.
                self.schedule();
            }
            return;
        }
        // Set even when idle, so a resume or a new download waits too.
        if LOW_DISK.swap(true, Ordering::Relaxed) || !self.busy() {
            return;
        }
        self.toast(
            "warning",
            format!(
                "Downloads were paused: less than {} GB is free on the download drive",
                s.min_free_gb
            ),
        );
        let this = self.clone();
        tauri::async_runtime::spawn(async move { this.pause_all().await });
    }

    fn auto_retry_tick(self: &Arc<Self>) {
        let s = self.settings();
        let mut guard = RETRIES.lock();
        let map = guard.get_or_insert_with(HashMap::new);
        if s.auto_retry_minutes == 0 {
            map.clear();
            return;
        }
        let failed: Vec<(String, bool)> = self
            .entries
            .lock()
            .iter()
            .filter(|e| e.rec.status == Status::Failed)
            .map(|e| (e.rec.id.clone(), retryable(e.rec.error.as_deref())))
            .collect();
        // Keep the count while a retried download is queued or running again;
        // forgetting it there would let `auto_retry_max` never be reached.
        let unfinished: HashSet<String> = self
            .entries
            .lock()
            .iter()
            .filter(|e| e.rec.status != Status::Completed)
            .map(|e| e.rec.id.clone())
            .collect();
        map.retain(|id, _| unfinished.contains(id));
        let wait = Duration::from_secs(u64::from(s.auto_retry_minutes) * 60);
        let mut due = Vec::new();
        for (id, ok) in failed {
            if !ok {
                continue;
            }
            let entry = map.entry(id.clone()).or_insert((0, Instant::now()));
            if entry.0 < s.auto_retry_max && entry.1.elapsed() >= wait {
                entry.0 += 1;
                entry.1 = Instant::now();
                due.push(id);
            }
        }
        drop(guard);
        if due.is_empty() {
            return;
        }
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            for id in due {
                let _ = this.resume(&id).await;
            }
        });
    }

    fn auto_backup_tick(&self) {
        let s = self.settings();
        if !s.auto_backup {
            return;
        }
        let dir = self.auto_backup_dir();
        let days = crate::extras::backup_interval_days(s.auto_backup_count, &s.auto_backup_unit);
        if !crate::extras::backup_due(&dir, days, now_ms()) {
            return;
        }
        if let Err(e) = self.auto_backup_now() {
            tracing::warn!("automatic backup failed: {e:#}");
        }
    }

    fn auto_clear_tick(&self) {
        let days = self.settings.read().auto_clear_days;
        if days == 0 {
            return;
        }
        let limit = now_ms() - i64::from(days) * 24 * 3600 * 1000;
        let before = self.entries.lock().len();
        self.entries.lock().retain(|e| {
            !(e.rec.status == Status::Completed
                && e.rec.completed_at.is_some_and(|t| t < limit)
                && !(e.rec.kind == Kind::Torrent && e.live.seeding))
        });
        if self.entries.lock().len() != before {
            self.mark_dirty();
            self.persist();
        }
    }

    fn open_folder_of(&self, rec: &DownloadRecord) {
        use tauri_plugin_opener::OpenerExt;
        let path = PathBuf::from(&rec.dir).join(&rec.name);
        let folder = PathBuf::from(&rec.dir);
        {
            let mut guard = OPENED_DIRS.lock();
            let map = guard.get_or_insert_with(HashMap::new);
            map.retain(|_, t| t.elapsed() < Duration::from_secs(60));
            if map.contains_key(&folder) {
                return;
            }
            map.insert(folder.clone(), Instant::now());
        }
        let res = if path.is_file() {
            self.app.opener().reveal_item_in_dir(&path)
        } else {
            self.app
                .opener()
                .open_path(folder.to_string_lossy(), None::<&str>)
        };
        if let Err(e) = res {
            tracing::warn!("could not open the download folder: {e}");
        }
    }

    /// Ends a timed slow mode once its time is up and tells the user.
    fn slow_mode_tick(&self) {
        let s = self.settings();
        if !s.alt_speed_enabled || slow_mode_on(&s, now_ms()) {
            return;
        }
        if self
            .update_settings(|s| {
                s.alt_speed_enabled = false;
                s.alt_speed_until = 0;
            })
            .is_ok()
        {
            self.toast("info", crate::i18n::text(&s.language, "Slow mode is over. Downloads run at full speed again."));
        }
    }

    fn scheduler_tick(self: &Arc<Self>) {
        let s = self.settings();
        let now = Local::now();
        let minute = now.hour() * 60 + now.minute();
        let day = now.weekday().num_days_from_monday() as u8;
        let today = now.format("%Y-%m-%d").to_string();
        let fire = |queue: &str, what: &str, at: &str| -> bool {
            if parse_hhmm(at) != Some(minute) {
                return false;
            }
            let key = format!("{today} {queue} {what} {at}");
            let mut fired = SCHEDULER_FIRED.lock();
            fired.retain(|k| k.starts_with(&today));
            if fired.contains(&key) {
                return false;
            }
            fired.push(key);
            true
        };
        let main = crate::settings::MAIN_QUEUE;

        // The main queue: the scheduler settings, for downloads that are not in a named queue.
        if s.scheduler_enabled && s.scheduler_days.contains(&day) {
            let only_later = s.scheduler_scope != "all";
            if fire(main, "start", &s.scheduler_start) {
                let ids = self.queue_members(main, |r| r.status == Status::Paused && (!only_later || r.later));
                tracing::info!("scheduler: starting {} downloads", ids.len());
                self.resume_all_later(ids);
            }
            if s.scheduler_stop_enabled && fire(main, "stop", &s.scheduler_stop) {
                let ids = self.queue_members(main, |r| {
                    matches!(r.status, Status::Active | Status::Queued) && (!only_later || r.later)
                });
                tracing::info!("scheduler: stopping {} downloads", ids.len());
                self.pause_all_later(ids);
            }
        }

        // Named queues: each one starts and stops all of its own downloads on its own times.
        for q in s.queues.iter().filter(|q| q.schedule_enabled && q.days.contains(&day)) {
            if fire(&q.id, "start", &q.start) {
                let ids = self.queue_members(&q.id, |r| matches!(r.status, Status::Paused | Status::Failed));
                tracing::info!("scheduler: queue {} starts {} downloads", q.name, ids.len());
                self.resume_all_later(ids);
            }
            if q.stop_enabled && fire(&q.id, "stop", &q.stop) {
                let ids = self.queue_members(&q.id, |r| matches!(r.status, Status::Active | Status::Queued));
                tracing::info!("scheduler: queue {} stops {} downloads", q.name, ids.len());
                self.pause_all_later(ids);
            }
        }
    }

    fn resume_all_later(self: &Arc<Self>, ids: Vec<String>) {
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            for id in ids {
                let _ = this.resume(&id).await;
            }
        });
    }

    fn pause_all_later(self: &Arc<Self>, ids: Vec<String>) {
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            for id in ids {
                let _ = this.pause(&id).await;
            }
        });
    }

    pub(super) fn reset_applied_limits(&self) {
        self.auto.lock().applied = None;
    }

    pub(super) fn automation_tick(self: &Arc<Self>, ticks: u64) {
        if ticks % 2 == 0 {
            self.share_tick(ticks / 2);
            self.apply_effective_limits();
            if let Some(engine) = self.torrent_if_running() {
                self.torrent_queue(&engine);
                self.seeding_limits(&engine);
            }
            self.when_done_check();
        }
        if ticks % 20 == 0 {
            self.watch_folder_scan();
        }
        if ticks % 10 == 5 {
            self.scheduler_tick();
        }
        if ticks % 2 == 1 {
            self.slow_mode_tick();
        }
        if ticks % 60 == 7 {
            self.keep_awake_tick();
        }
        if ticks % 20 == 3 {
            self.disk_guard_tick();
        }
        if ticks % 10 == 9 {
            self.battery_tick();
        }
        if ticks % 20 == 13 {
            self.metered_tick();
        }
        if ticks % 10 == 1 {
            self.data_cap_tick();
        }
        if ticks % 30 == 11 {
            self.auto_retry_tick();
        }
        if ticks % 7200 == 240 {
            self.auto_backup_tick();
        }
        if ticks % 7200 == 40 {
            self.auto_clear_tick();
        }
        if ticks % 20 == 10 {
            let s = self.settings();
            let due = {
                let st = self.auto.lock();
                !st.rss_busy
                    && st
                        .rss_last
                        .map(|t| t.elapsed() >= Duration::from_secs(s.rss_interval as u64 * 60))
                        .unwrap_or(true)
            };
            if s.rss_enabled && due && s.rss_feeds.iter().any(|f| f.enabled) {
                let this = self.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = this.refresh_rss().await;
                });
            }
        }
    }

    pub fn lifting_limits(&self) -> bool {
        let limited = {
            let s = self.settings.read();
            s.speed_limit > 0 || s.torrent_download_limit > 0
        };
        (limited || self.alt_active()) && self.user_away()
    }

    fn battery_tick(self: &Arc<Self>) {
        let wanted = self.settings.read().pause_on_battery;
        let battery = if wanted { on_battery() } else { None };
        self.hold_tick(&BATTERY_PAUSED, wanted, battery, "battery", ("battery_paused", "battery_resumed"));
    }

    /// Pauses downloads on a metered connection and resumes them when it is not metered any more.
    fn metered_tick(self: &Arc<Self>) {
        let metered = on_metered();
        METERED.store(metered == Some(true), Ordering::Relaxed);
        let wanted = self.settings.read().pause_on_metered;
        self.hold_tick(&METERED_PAUSED, wanted, metered.filter(|_| wanted), "metered connection", ("metered_paused", "metered_resumed"));
    }

    /// Pauses downloads once the month's limit is used up, and resumes them in a new month or after
    /// the limit was raised or turned off.
    /// Why queued downloads must not start now, if they must not: the drive
    /// is nearly full, or the monthly data limit is used up. Pausing what runs
    /// is not enough; a resume or a new download would start right away.
    pub(crate) fn hold_reason(&self) -> Option<String> {
        let s = self.settings();
        if s.min_free_gb > 0 && LOW_DISK.load(Ordering::Relaxed) {
            return Some(format!(
                "less than {} GB is free on the download drive",
                s.min_free_gb
            ));
        }
        if s.data_cap_gb > 0 && crate::datacap::over_cap(self.usage.month_bytes(), s.data_cap_gb) {
            return Some("the monthly data limit is used up".into());
        }
        None
    }

    fn data_cap_tick(self: &Arc<Self>) {
        let cap = self.settings.read().data_cap_gb;
        let over = crate::datacap::over_cap(self.usage.month_bytes(), cap);
        self.hold_tick(&CAP_PAUSED, cap > 0, Some(over), "monthly data limit", ("cap_paused", "cap_resumed"));
    }

    /// Shared by the battery, metered and data-limit rules: when `hold` turns true, running and
    /// queued downloads pause (and are remembered); when it turns false again, those that are still
    /// paused continue. Downloads the user resumes in between are left alone. `hold` is `None`
    /// when the state is unknown, which keeps things as they are while the rule is on.
    fn hold_tick(
        self: &Arc<Self>,
        paused: &parking_lot::Mutex<Option<Vec<String>>>,
        wanted: bool,
        hold: Option<bool>,
        why: &str,
        words: (&str, &str),
    ) {
        let mut paused = paused.lock();
        if hold == Some(true) && paused.is_none() {
            let ids: Vec<String> = self
                .entries
                .lock()
                .iter()
                .filter(|e| matches!(e.rec.status, Status::Active | Status::Queued))
                .map(|e| e.rec.id.clone())
                .collect();
            *paused = Some(ids.clone());
            if ids.is_empty() {
                return;
            }
            tracing::info!("{why}: pausing {} downloads", ids.len());
            self.toast("info", self.word(words.0));
            self.pause_all_later(ids);
            return;
        }
        if hold == Some(true) || (wanted && hold.is_none() && paused.is_some()) {
            return;
        }
        let Some(ids) = paused.take() else {
            return;
        };
        let ids: Vec<String> = {
            let entries = self.entries.lock();
            ids.into_iter()
                .filter(|id| {
                    entries
                        .iter()
                        .any(|e| &e.rec.id == id && e.rec.status == Status::Paused)
                })
                .collect()
        };
        if ids.is_empty() {
            return;
        }
        tracing::info!("{why} over: resuming {} downloads", ids.len());
        self.toast("info", self.word(words.1));
        self.resume_all_later(ids);
    }

    pub fn user_away(&self) -> bool {
        let (on, minutes) = {
            let s = self.settings.read();
            (s.full_speed_when_away, s.away_minutes)
        };
        on && idle_secs().is_some_and(|idle| idle >= u64::from(minutes) * 60)
    }

    fn apply_effective_limits(&self) {
        let s = self.settings();
        let alt = self.alt_active();
        let mut limits = if alt {
            (
                s.alt_download_limit,
                s.alt_upload_limit,
                s.alt_download_limit,
            )
        } else {
            (
                s.torrent_download_limit,
                s.torrent_upload_limit,
                s.speed_limit,
            )
        };
        if self.user_away() {
            limits.0 = 0;
            limits.2 = 0;
        }
        // Held back while downloads raise the latency of a call, music, a video or a game (share.rs);
        // also while "away", since nobody types during a call. The lower of this and the user's own
        // limit applies.
        let lower = |own: u64, kib: u64| if own == 0 { kib } else { own.min(kib) };
        let (down, up) = self.share_limits_kib();
        if let Some(kib) = down {
            limits.0 = lower(limits.0, kib);
            limits.2 = lower(limits.2, kib);
        }
        if let Some(kib) = up {
            limits.1 = lower(limits.1, kib);
        }
        let changed = {
            let mut st = self.auto.lock();
            let changed = st.applied != Some(limits);
            st.applied = Some(limits);
            changed
        };
        if !changed {
            return;
        }
        self.global_limit.set_rate(limits.2 * 1024);
        if let Some(engine) = self.torrent_if_running() {
            engine.apply_limits(limits.0, limits.1);
        }
        let _ = self.app.emit(EVT_STATS, &self.compute_global());
    }

    fn torrent_queue(self: &Arc<Self>, engine: &Arc<TorrentEngine>) {
        let s = self.settings();
        let mut to_pause = Vec::new();
        let mut to_resume = Vec::new();
        {
            let mut entries = self.entries.lock();
            let mut downloading: Vec<usize> = Vec::new();
            let mut seeding: Vec<usize> = Vec::new();
            for (i, e) in entries.iter().enumerate() {
                let Some(t) = e.rec.torrent.as_ref() else {
                    continue;
                };
                if e.rec.kind != Kind::Torrent
                    || t.info_hash.is_none()
                    || t.user_paused
                    || t.seed_done
                {
                    continue;
                }
                if e.rec.status == Status::Failed {
                    continue;
                }
                if e.rec.completed_at.is_none() {
                    downloading.push(i);
                } else if s.seed_after_complete {
                    seeding.push(i);
                }
            }
            for (set, max) in [
                (&mut downloading, s.torrent_max_active_downloads),
                (&mut seeding, s.torrent_max_active_seeds),
            ] {
                set.sort_by_key(|i| entries[*i].rec.queue_order);
                for (pos, idx) in set.iter().enumerate() {
                    let allowed = max == 0 || pos < max as usize;
                    let e = &mut entries[*idx];
                    let finished = e.rec.completed_at.is_some();
                    let Some(t) = e.rec.torrent.as_mut() else {
                        continue;
                    };
                    let hash = t.info_hash.clone().unwrap_or_default();
                    if allowed && t.queued {
                        t.queued = false;
                        if !finished {
                            e.rec.status = Status::Active;
                        }
                        to_resume.push(hash);
                    } else if !allowed && !t.queued {
                        t.queued = true;
                        if !finished {
                            e.rec.status = Status::Queued;
                        }
                        to_pause.push(hash);
                    }
                }
            }
        }
        if to_pause.is_empty() && to_resume.is_empty() {
            return;
        }
        self.mark_dirty();
        let engine = engine.clone();
        tauri::async_runtime::spawn(async move {
            for h in to_pause {
                let _ = engine.pause(&h).await;
            }
            for h in to_resume {
                let _ = engine.resume(&h).await;
            }
        });
    }

    fn seeding_limits(self: &Arc<Self>, engine: &Arc<TorrentEngine>) {
        let s = self.settings();
        if s.seed_ratio <= 0.0 && s.seed_time_limit == 0 {
            return;
        }
        let now = now_ms();
        let mut hits: Vec<(String, String, String)> = Vec::new();
        {
            let mut entries = self.entries.lock();
            for e in entries.iter_mut() {
                let (Some(done_at), Some(total)) = (e.rec.completed_at, e.rec.total) else {
                    continue;
                };
                let name = e.rec.name.clone();
                let id = e.rec.id.clone();
                let Some(t) = e.rec.torrent.as_mut() else {
                    continue;
                };
                if t.seed_done || t.user_paused || t.seed_override || t.info_hash.is_none() {
                    continue;
                }
                let ratio_hit = s.seed_ratio > 0.0
                    && total > 0
                    && t.uploaded as f64 >= total as f64 * s.seed_ratio;
                let time_hit =
                    s.seed_time_limit > 0 && now - done_at >= s.seed_time_limit as i64 * 60_000;
                if ratio_hit || time_hit {
                    t.seed_done = true;
                    hits.push((id, t.info_hash.clone().unwrap_or_default(), name));
                }
            }
        }
        if hits.is_empty() {
            return;
        }
        self.mark_dirty();
        let this = self.clone();
        let engine = engine.clone();
        let action = s.seed_limit_action.clone();
        tauri::async_runtime::spawn(async move {
            for (id, hash, name) in hits {
                match action.as_str() {
                    "remove" => {
                        let _ = this.remove(&id, false).await;
                    }
                    "delete" => {
                        let _ = this.remove(&id, true).await;
                    }
                    _ => {
                        let _ = engine.pause(&hash).await;
                    }
                }
                tracing::info!("seeding limit reached for {name}");
            }
        });
    }

    fn watch_folder_scan(self: &Arc<Self>) {
        let s = self.settings();
        if !s.watch_folder_enabled || s.watch_folder.trim().is_empty() {
            return;
        }
        let Ok(dir) = std::fs::read_dir(s.watch_folder.trim()) else {
            return;
        };
        for entry in dir.flatten() {
            let path = entry.path();
            let is_torrent = path
                .extension()
                .map(|x| x.eq_ignore_ascii_case("torrent"))
                .unwrap_or(false);
            if !is_torrent || !path.is_file() {
                continue;
            }
            let settled = entry
                .metadata()
                .and_then(|m| m.modified())
                .map(|t| t.elapsed().unwrap_or_default() > Duration::from_secs(2))
                .unwrap_or(false);
            if !settled {
                continue;
            }
            std::fs::create_dir_all(&self.paths.torrents).ok();
            let copy = self
                .paths
                .torrents
                .join(format!("watch-{}.torrent", uuid::Uuid::new_v4().simple()));
            if std::fs::copy(&path, &copy).is_err() {
                continue;
            }
            let mut done = path.clone().into_os_string();
            done.push(".added");
            let handled = if s.torrent_delete_watched {
                std::fs::remove_file(&path)
            } else {
                std::fs::rename(&path, &done)
            };
            if handled.is_err() {
                let _ = std::fs::remove_file(&copy);
                continue;
            }
            let this = self.clone();
            let name = path
                .file_stem()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            tauri::async_runtime::spawn(async move {
                let req = AddRequest {
                    kind: Some("torrent".into()),
                    torrent_file: Some(copy.to_string_lossy().into_owned()),
                    page_title: Some(name),
                    ..Default::default()
                };
                if let Err(e) = this.add(req).await {
                    this.toast("error", format!("Watch folder: {e:#}"));
                }
            });
        }
    }

    fn when_done_check(self: &Arc<Self>) {
        let s = self.settings();
        let enabled = s.when_done != "nothing";
        let (busy, stopped): (Vec<String>, HashSet<String>) = {
            let entries = self.entries.lock();
            let busy = entries
                .iter()
                .filter(|e| {
                    matches!(e.rec.status, Status::Active | Status::Queued)
                        && !(e.rec.kind == Kind::Torrent && e.rec.completed_at.is_some())
                })
                .map(|e| e.rec.id.clone())
                .collect();
            let stopped = entries
                .iter()
                .filter(|e| matches!(e.rec.status, Status::Failed | Status::Paused))
                .map(|e| e.rec.id.clone())
                .collect();
            (busy, stopped)
        };
        let countdown = Duration::from_secs(POWER_COUNTDOWN_SECS);
        let step = {
            let mut st = self.auto.lock();
            st.when_done_armed = enabled && !busy.is_empty();
            st.power.step(enabled, &busy, &stopped, Instant::now(), countdown)
        };
        let action = s.when_done.clone();
        match step {
            PowerStep::Idle | PowerStep::Watching | PowerStep::Wait => {}
            PowerStep::Restart => {
                let _ = self.app.emit(EVT_POWER, Option::<PowerCountdown>::None);
                self.toast(
                    "info",
                    crate::i18n::text(
                        &s.language,
                        "A new download started, so the power action waits for the queue again",
                    ),
                );
            }
            PowerStep::Start => {
                let view = PowerCountdown {
                    action: action.clone(),
                    deadline_ms: crate::util::now_ms() + (POWER_COUNTDOWN_SECS * 1000) as i64,
                    seconds: POWER_COUNTDOWN_SECS,
                    dry_run: power_dry_run(),
                };
                crate::show_main_window(&self.app);
                let _ = self.app.emit(EVT_POWER, Some(view));
            }
            PowerStep::Abort(id) => {
                let name = self
                    .entries
                    .lock()
                    .iter()
                    .find(|e| e.rec.id == id)
                    .map(|e| e.rec.name.clone())
                    .unwrap_or_default();
                let _ = self.app.emit(EVT_POWER, Option::<PowerCountdown>::None);
                self.clear_when_done();
                self.toast(
                    "warning",
                    crate::i18n::text(
                        &s.language,
                        "The power action was cancelled because {name} failed or was paused",
                    )
                    .replace("{name}", &name),
                );
            }
            PowerStep::Fire => {
                let _ = self.app.emit(EVT_POWER, Option::<PowerCountdown>::None);
                let this = self.clone();
                tauri::async_runtime::spawn(async move {
                    this.clear_when_done_now().await;
                    this.persist();
                    if action == "quit" {
                        this.app.exit(0);
                        return;
                    }
                    let log = power_dry_run().then(|| this.paths.data.join("power-dryrun.log"));
                    match system_action(&action, log.as_deref()) {
                        Ok(cmd) if log.is_some() => {
                            this.toast(
                                "info",
                                crate::i18n::text(&this.settings().language, "Simulated power action: {cmd}")
                                    .replace("{cmd}", &cmd),
                            )
                        }
                        Ok(_) => {}
                        Err(e) => this.toast("error", format!("{e:#}")),
                    }
                });
            }
        }
    }

    async fn clear_when_done_now(self: &Arc<Self>) {
        let mut next = self.settings_copy();
        next.when_done = "nothing".into();
        let _ = self.save_settings(next).await;
    }

    fn clear_when_done(self: &Arc<Self>) {
        let this = self.clone();
        tauri::async_runtime::spawn(async move { this.clear_when_done_now().await });
    }

    /// Cancels the queue-end power action, including a running countdown.
    pub fn cancel_power_action(self: &Arc<Self>) {
        self.auto.lock().power.cancel();
        let _ = self.app.emit(EVT_POWER, Option::<PowerCountdown>::None);
        self.clear_when_done();
    }

    pub fn power_countdown(&self) -> Option<PowerCountdown> {
        let action = self.settings().when_done.clone();
        let left = self.auto.lock().power.remaining(Instant::now())?;
        Some(PowerCountdown {
            action,
            deadline_ms: crate::util::now_ms() + left.as_millis() as i64,
            seconds: POWER_COUNTDOWN_SECS,
            dry_run: power_dry_run(),
        })
    }
}

pub(super) fn downloaded_files(rec: &DownloadRecord) -> Vec<PathBuf> {
    const LIMIT: usize = 2000;
    let mut out: Vec<PathBuf> = Vec::new();
    let add = |p: PathBuf, out: &mut Vec<PathBuf>| collect_files(&p, out, LIMIT);
    let base = PathBuf::from(&rec.dir);
    let top = base.join(&rec.name);
    match rec.kind {
        Kind::Media => {
            let listed: Vec<PathBuf> = rec
                .media
                .as_ref()
                .map(|m| m.files.iter().map(PathBuf::from).collect())
                .unwrap_or_default();
            for f in &listed {
                if f.exists() {
                    add(f.clone(), &mut out);
                } else if let Some(found) = find_by_media_id(f) {
                    add(found, &mut out);
                }
            }
            if out.is_empty() {
                if let Some(found) = find_by_media_id(&top) {
                    add(found, &mut out);
                } else {
                    add(top, &mut out);
                }
            }
        }
        Kind::Torrent => {
            if top.is_dir() {
                add(top.clone(), &mut out);
            } else {
                for f in rec
                    .torrent
                    .as_ref()
                    .map(|t| t.files.clone())
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|f| f.included)
                {
                    let direct = base.join(&f.name);
                    let nested = top.join(&f.name);
                    add(if direct.is_file() { direct } else { nested }, &mut out);
                }
                if out.is_empty() {
                    add(top, &mut out);
                }
            }
        }
        Kind::Http => add(top, &mut out),
    }
    out.sort();
    out.dedup();
    out
}

pub(super) fn media_id(name: &str) -> Option<&str> {
    let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(name);
    let open = stem.rfind('[')?;
    let id = stem[open + 1..].strip_suffix(']')?;
    (id.len() >= 6
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
    .then_some(id)
}

pub(super) fn find_by_media_id(path: &Path) -> Option<PathBuf> {
    let name = path.file_name()?.to_string_lossy().into_owned();
    let id = media_id(&name)?;
    let tag = format!("[{id}]");
    let dir = path.parent()?;
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .filter(|p| {
            let n = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            n.contains(&tag)
                && !n.ends_with(".part")
                && !n.ends_with(".ytdl")
                && !n.contains(".part-Frag")
        })
        .max_by_key(|p| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0))
}

fn collect_files(path: &Path, out: &mut Vec<PathBuf>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return;
    };
    if meta.is_file() {
        out.push(path.to_path_buf());
    } else if meta.is_dir() {
        let Ok(rd) = std::fs::read_dir(path) else {
            return;
        };
        let mut entries: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        entries.sort();
        for e in entries {
            collect_files(&e, out, limit);
        }
    }
}

impl Manager {
    pub fn captcha_needed(self: &Arc<Self>, url: &str, kind: &str, download: Option<&str>) {
        use tauri::Emitter;
        let s = self.settings();
        let Some(req) = crate::captcha::add(url, kind, download, s.captcha_timeout_secs) else {
            return;
        };
        let _ = self.app.emit(crate::captcha::EVT_CHANGED, ());
        if s.captcha_open_browser && crate::util::web_link(url) {
            use tauri_plugin_opener::OpenerExt;
            let _ = self.app.opener().open_url(url, None::<&str>);
        }
        if s.captcha_notice {
            self.notify(download, "captcha", &format!("{} · {}", req.site, req.kind));
        }
        let Some(id) = download.map(str::to_string) else {
            return;
        };
        if !s.captcha_auto_retry {
            return;
        }
        let this = self.clone();
        let step = std::time::Duration::from_secs(s.captcha_retry_secs);
        let timeout = s.captcha_timeout_secs;
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(step).await;
                if !crate::captcha::list(timeout).iter().any(|r| r.id == req.id) {
                    let _ = this.app.emit(crate::captcha::EVT_CHANGED, ());
                    break;
                }
                match this.record(&id).map(|r| r.status) {
                    Ok(Status::Failed) => {
                        let _ = this.resume(&id).await;
                    }
                    Ok(Status::Queued) => {}
                    _ => {
                        crate::captcha::remove(req.id);
                        let _ = this.app.emit(crate::captcha::EVT_CHANGED, ());
                        break;
                    }
                }
            }
        });
    }

    pub fn open_check(&self, id: &str, confirmed: bool) -> Result<()> {
        let rec = self.record(id)?;
        if !confirmed && rec.type_mismatch {
            bail!("blocked_threat");
        }
        Ok(())
    }

    pub fn captcha_list(&self) -> Vec<crate::captcha::Request> {
        crate::captcha::list(self.settings().captcha_timeout_secs)
    }

    pub fn captcha_open(&self, id: u64) -> Result<()> {
        use tauri_plugin_opener::OpenerExt;
        let req =
            crate::captcha::get(id).ok_or_else(|| anyhow!("this CAPTCHA is no longer waiting"))?;
        if !crate::util::web_link(&req.url) {
            bail!("only web links can be opened");
        }
        self.app
            .opener()
            .open_url(&req.url, None::<&str>)
            .map_err(|e| anyhow!("{e}"))
    }

    pub fn captcha_dismiss(&self, id: u64) {
        use tauri::Emitter;
        if crate::captcha::remove(id) {
            let _ = self.app.emit(crate::captcha::EVT_CHANGED, ());
        }
    }

    pub fn extract_with_password(
        self: &Arc<Self>,
        id: &str,
        password: Option<String>,
    ) -> Result<()> {
        let all = self.settings().extract_passwords.clone();
        let chosen = match password.map(|p| p.trim().to_string()) {
            Some(p) if !p.is_empty() => {
                if !all.contains(&p) {
                    self.remember_extract_passwords(std::slice::from_ref(&p));
                }
                vec![p]
            }
            _ => all,
        };
        self.with_entry(id, |e| e.rec.extract_with = Some(chosen.clone()))
            .ok_or_else(|| anyhow!("download not found"))?;
        self.extract_download(id)
    }

    pub fn extract_download(self: &Arc<Self>, id: &str) -> Result<()> {
        let rec = self.record(id)?;
        if !self.start_extract(&rec, true) {
            bail!("this download has no archive to extract");
        }
        Ok(())
    }

    fn start_extract(self: &Arc<Self>, rec: &DownloadRecord, forced: bool) -> bool {
        let s = self.settings();
        let mut archives: Vec<PathBuf> = Vec::new();
        for f in downloaded_files(rec) {
            let Some(name) = f.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Some(v) = crate::unpack::volume(name) else {
                continue;
            };
            let first = if v.first {
                f.clone()
            } else {
                match crate::unpack::parts_of(&f).into_iter().find(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .and_then(crate::unpack::volume)
                        .is_some_and(|o| o.first)
                }) {
                    Some(p) => p,
                    None => continue,
                }
            };
            if !archives.contains(&first) {
                archives.push(first);
            }
        }
        if archives.is_empty() {
            return false;
        }
        let busy: Vec<PathBuf> = self
            .entries
            .lock()
            .iter()
            .filter(|e| e.rec.id != rec.id && e.rec.status != Status::Completed)
            .map(|e| PathBuf::from(&e.rec.dir).join(&e.rec.name))
            .collect();
        let owner = archives.iter().find_map(|a| {
            let parts = crate::unpack::parts_of(a);
            let others = self
                .entries
                .lock()
                .iter()
                .find(|e| {
                    e.rec.extract_state == "done"
                        && e.rec.id != rec.id
                        && parts.contains(&PathBuf::from(&e.rec.dir).join(&e.rec.name))
                })
                .map(|e| e.rec.id.clone());
            others
        });
        if owner.is_some() && !forced {
            return true;
        }
        let ready: Vec<PathBuf> = archives
            .into_iter()
            .filter(|a| {
                let parts = crate::unpack::parts_of(a);
                let name = a
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or_default()
                    .to_string();
                let set = crate::unpack::volume(&name).map(|v| v.set);
                !busy.iter().any(|b| {
                    parts.contains(b)
                        || b.file_name()
                            .and_then(|n| n.to_str())
                            .and_then(crate::unpack::volume)
                            .map(|v| Some(v.set) == set && b.parent() == a.parent())
                            .unwrap_or(false)
                })
            })
            .collect();
        if ready.is_empty() {
            self.with_entry(&rec.id, |e| {
                e.rec.extract_state = "waiting".into();
                e.rec.extract_detail = None;
            });
            self.mark_dirty();
            return true;
        }
        let chosen = self
            .with_entry(&rec.id, |e| {
                e.rec.extract_state = "extracting".into();
                e.rec.extract_detail = None;
                e.rec.extract_with.take()
            })
            .flatten();
        let saved: Vec<String> = s
            .extract_passwords
            .iter()
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect();
        let ask = chosen.is_none() && s.extract_ask_password && saved.len() > 1;
        let passwords: Vec<String> = match chosen {
            Some(list) => list,
            None if ask => Vec::new(),
            None => saved.clone(),
        };
        self.mark_dirty();
        // A torrent's archive is its data: removing it breaks seeding and
        // makes the torrent fetch it again.
        let keep_source = rec.kind == Kind::Torrent;
        let this = self.clone();
        let id = rec.id.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let mut files = 0usize;
            let mut error: Option<(String, String)> = None;
            let mut dests: Vec<String> = Vec::new();
            let count = ready.len() as u32;
            for (index, archive) in ready.iter().enumerate() {
                if this.record(&id).is_err() {
                    break;
                }
                let dest = crate::unpack::target_dir(archive, s.extract_subfolder);
                let progress = Arc::new(crate::unpack::Progress::default());
                EXTRACTING
                    .lock()
                    .get_or_insert_with(HashMap::new)
                    .insert(id.clone(), progress.clone());
                let finished = Arc::new(AtomicBool::new(false));
                let ticker = {
                    let (progress, finished, this, id) =
                        (progress.clone(), finished.clone(), this.clone(), id.clone());
                    std::thread::spawn(move || {
                        let mut last = (0u64, std::time::Instant::now());
                        let mut speed = 0f64;
                        while !finished.load(Ordering::Relaxed) {
                            std::thread::sleep(std::time::Duration::from_millis(500));
                            let done = progress.done.load(Ordering::Relaxed);
                            let total = progress.total.load(Ordering::Relaxed);
                            let secs = last.1.elapsed().as_secs_f64().max(0.001);
                            let now = done.saturating_sub(last.0) as f64 / secs;
                            speed = if speed == 0.0 {
                                now
                            } else {
                                speed * 0.7 + now * 0.3
                            };
                            last = (done, std::time::Instant::now());
                            let eta = (total > done && speed > 1.0)
                                .then(|| ((total - done) as f64 / speed) as u64);
                            let file = progress.current();
                            this.with_entry(&id, |e| {
                                e.live.extract_done = done;
                                e.live.extract_total = total;
                                e.live.extract_files = progress.files.load(Ordering::Relaxed);
                                e.live.extract_files_total =
                                    progress.files_total.load(Ordering::Relaxed);
                                e.live.extract_file = (!file.is_empty()).then_some(file);
                                e.live.extract_speed = speed as u64;
                                e.live.extract_eta = eta;
                                e.live.extract_index = index as u32 + 1;
                                e.live.extract_count = count;
                            });
                            this.mark_dirty();
                        }
                    })
                };
                let result = crate::unpack::extract(archive, &dest, &passwords, &progress);
                EXTRACTING.lock().get_or_insert_with(HashMap::new).remove(&id);
                finished.store(true, Ordering::Relaxed);
                let _ = ticker.join();
                match result {
                    Ok(out) => {
                        files += out.files;
                        dests.push(dest.to_string_lossy().into_owned());
                        let skipped = progress.skipped.load(Ordering::Relaxed);
                        let expected = progress.files_total.load(Ordering::Relaxed);
                        let complete = out.files > 0
                            && skipped == 0
                            && (out.files as u64) >= expected;
                        if !complete && s.archive_after_extract != "keep" {
                            tracing::warn!(
                                "kept {}: {} of {expected} file(s) extracted, {skipped} skipped",
                                archive.display(),
                                out.files
                            );
                        }
                        let parts = if complete && !keep_source {
                            crate::unpack::parts_of(archive)
                        } else {
                            Vec::new()
                        };
                        for p in parts {
                            let done = match s.archive_after_extract.as_str() {
                                "delete" => std::fs::remove_file(&p),
                                "recycle" => crate::shred::to_recycle_bin(&p),
                                "shred" => crate::shred::shred_path(&p, s.shred_passes).map(|_| ()),
                                _ => Ok(()),
                            };
                            if let Err(e) = done {
                                tracing::warn!(
                                    "could not remove {} after extracting: {e}",
                                    p.display()
                                );
                            }
                        }
                    }
                    Err(e) if crate::unpack::is_wrong_password(&e) && ask => {
                        error = Some((
                            "choose".into(),
                            "the archive is locked. Choose which saved password to use".into(),
                        ));
                    }
                    Err(e) if crate::unpack::is_wrong_password(&e) => {
                        error = Some(("password".into(), "the archive needs a password that is not in Settings → Files → Passwords for archives".into()));
                    }
                    Err(e) => error = Some(("failed".into(), format!("{e:#}"))),
                }
            }
            this.with_entry(&id, |e| {
                e.live.extract_done = 0;
                e.live.extract_total = 0;
                e.live.extract_files = 0;
                e.live.extract_files_total = 0;
                e.live.extract_file = None;
                e.live.extract_speed = 0;
                e.live.extract_eta = None;
                e.live.extract_index = 0;
                e.live.extract_count = 0;
            });
            this.with_entry(&id, |e| match &error {
                Some((state, why)) => {
                    e.rec.extract_state = state.clone();
                    e.rec.extract_detail = Some(why.clone());
                }
                None => {
                    e.rec.extract_state = "done".into();
                    e.rec.extract_detail = Some(format!("{files}\n{}", dests.join("\n")));
                }
            });
            this.mark_dirty();
            this.save_needed.store(true, Ordering::Relaxed);
        });
        true
    }

    pub(super) fn after_download(self: &Arc<Self>, rec: DownloadRecord) {
        let s = self.settings();
        if s.history_enabled {
            let file = self.file_path(&rec.id).ok();
            self.history.record(&rec, now_ms(), file.as_deref());
        }
        if s.check_signatures && cfg!(windows) {
            let programs: Vec<PathBuf> = downloaded_files(&rec)
                .into_iter()
                .filter(|f| crate::security::is_program(f))
                .take(3)
                .collect();
            if let Some(first) = programs.into_iter().next() {
                let this = self.clone();
                let id = rec.id.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let sig = crate::extras::signature(&first);
                    if sig.is_empty() {
                        return;
                    }
                    this.with_entry(&id, |e| e.rec.signature = sig);
                    this.mark_dirty();
                    this.save_needed.store(true, Ordering::Relaxed);
                });
            }
        }
        if s.open_folder_when_done && rec.kind != Kind::Torrent {
            self.open_folder_of(&rec);
        }
        if s.check_real_type {
            let files = downloaded_files(&rec);
            let id = rec.id.clone();
            let this = self.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let hidden = files
                    .iter()
                    .take(500)
                    .any(|f| crate::protection::hidden_program(f));
                if hidden {
                    this.with_entry(&id, |e| e.rec.type_mismatch = true);
                    this.mark_dirty();
                    this.save_needed.store(true, Ordering::Relaxed);
                    let name = this.record(&id).map(|r| r.name).unwrap_or_default();
                    this.notify(
                        Some(&id),
                        "threat",
                        &format!("{name}: {}", this.word("hidden_program")),
                    );
                }
            });
        }
        if crate::captcha::remove_download(&rec.id) {
            use tauri::Emitter;
            let _ = self.app.emit(crate::captcha::EVT_CHANGED, ());
        }
        if rec.auto_extract.unwrap_or(s.auto_extract) {
            self.start_extract(&rec, false);
            let name = rec.name.clone();
            if crate::unpack::volume(&name).is_some() {
                let waiting: Vec<DownloadRecord> = self
                    .entries
                    .lock()
                    .iter()
                    .filter(|e| {
                        e.rec.id != rec.id
                            && e.rec.extract_state == "waiting"
                            && e.rec.dir == rec.dir
                    })
                    .map(|e| e.rec.clone())
                    .collect();
                for w in waiting {
                    self.start_extract(&w, false);
                }
            }
        }
        if cfg!(all(unix, not(target_os = "macos"))) || !s.mark_downloads {
            return;
        }
        let files = downloaded_files(&rec);
        if files.is_empty() {
            return;
        }
        let this = self.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if crate::security::smartscreen_status() != "on" {
                return;
            }
            let mut marked = 0;
            for f in &files {
                if crate::security::mark_from_internet(f, &rec.url, rec.referrer.as_deref()) {
                    marked += 1;
                }
            }
            if marked == 0 {
                return;
            }
            this.with_entry(&rec.id, |e| {
                if e.rec.scan_state != "threat" {
                    e.rec.scan_state = "marked".into();
                    e.rec.scan_detail = None;
                }
            });
            this.mark_dirty();
            this.save_needed.store(true, Ordering::Relaxed);
        });
    }

    pub(super) fn run_on_complete(&self, rec: &DownloadRecord) {
        let command = self.settings.read().on_complete_command.trim().to_string();
        if command.is_empty() {
            return;
        }
        let file = match rec.media.as_ref().and_then(|m| m.files.first()) {
            Some(f) => PathBuf::from(f),
            None => PathBuf::from(&rec.dir).join(&rec.name),
        };
        // The values come from the server (file name, URL). They go in
        // through environment variables, which the shell expands once, so a
        // `%PATH%` or `&` inside a file name stays text. A quote or a trailing
        // backslash could still end the quoted argument early; both are cut.
        let clean = |v: &str| v.replace('"', "").trim_end_matches('\\').to_string();
        let values = [
            ("{file}", "SEGIRT_FILE", clean(&file.to_string_lossy())),
            ("{dir}", "SEGIRT_DIR", clean(&rec.dir)),
            ("{name}", "SEGIRT_NAME", clean(&rec.name)),
            ("{url}", "SEGIRT_URL", clean(&rec.url)),
        ];
        let mut line = command;
        for (placeholder, var, _) in &values {
            let reference = if cfg!(windows) {
                format!("\"%{var}%\"")
            } else {
                format!("\"${var}\"")
            };
            line = line.replace(placeholder, &reference);
        }
        let mut cmd = shell(&line);
        for (_, var, value) in &values {
            cmd.env(var, value);
        }
        if let Err(e) = cmd.spawn() {
            tracing::warn!("on-complete command failed: {e}");
        }
    }

    pub async fn torrent_recheck(self: &Arc<Self>, id: &str) -> Result<()> {
        let rec = self.record(id)?;
        let t = rec
            .torrent
            .clone()
            .ok_or_else(|| anyhow!("not a torrent"))?;
        let hash = t
            .info_hash
            .clone()
            .ok_or_else(|| anyhow!("metadata is still being fetched"))?;
        let engine = self.torrent_engine().await?;
        let file = self.paths.torrents.join(format!("{hash}.torrent"));
        engine.remove(&hash, false).await?;
        self.with_entry(id, |e| {
            e.live.phase = Some("checking".into());
            e.rec.status = Status::Active;
            e.rec.completed_at = None;
            if let Some(t) = e.rec.torrent.as_mut() {
                t.user_paused = false;
                t.queued = false;
                t.seed_done = false;
            }
        });
        engine
            .restore(
                Some(&file),
                &t.source,
                Path::new(&rec.dir),
                t.only_files.clone(),
                false,
            )
            .await?;
        self.mark_dirty();
        self.emit_now();
        Ok(())
    }

    pub fn torrent_file_path(&self, id: &str) -> Result<PathBuf> {
        let rec = self.record(id)?;
        let hash = rec
            .torrent
            .and_then(|t| t.info_hash)
            .ok_or_else(|| anyhow!("metadata is still being fetched"))?;
        let file = self.paths.torrents.join(format!("{hash}.torrent"));
        if !file.is_file() {
            bail!("the .torrent file is not available");
        }
        Ok(file)
    }

    pub async fn create_torrent(
        self: &Arc<Self>,
        source: PathBuf,
        trackers: Vec<String>,
        piece_kib: Option<u32>,
        save_to: PathBuf,
        seed: bool,
    ) -> Result<String> {
        if !source.exists() {
            bail!("{} does not exist", source.display());
        }
        let created = crate::torrent::create_torrent_file(&source, trackers, piece_kib).await?;
        if let Some(parent) = save_to.parent() {
            std::fs::create_dir_all(parent).ok();
        }
        std::fs::write(&save_to, &created.bytes)
            .with_context(|| format!("could not write {}", save_to.display()))?;
        if seed {
            let dir = source
                .parent()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();
            self.add(AddRequest {
                kind: Some("torrent".into()),
                torrent_file: Some(save_to.to_string_lossy().into_owned()),
                dir: Some(dir),
                page_title: Some(created.name.clone()),
                ..Default::default()
            })
            .await?;
        }
        Ok(created.info_hash)
    }

    fn rss_path(&self) -> PathBuf {
        self.paths.data.join("rss.json")
    }

    fn with_rss<T>(&self, f: impl FnOnce(&mut RssStore) -> T) -> T {
        let mut st = self.auto.lock();
        if st.rss.is_none() {
            let loaded = std::fs::read(self.rss_path())
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            st.rss = Some(loaded);
        }
        f(st.rss.as_mut().expect("loaded above"))
    }

    fn save_rss(&self) {
        let data = self.with_rss(|r| serde_json::to_vec(r).ok());
        if let Some(bytes) = data {
            let _ = std::fs::write(self.rss_path(), bytes);
        }
    }

    pub fn rss_views(&self) -> Vec<FeedView> {
        let feeds = self.settings().rss_feeds.clone();
        self.with_rss(|r| {
            let downloaded: HashSet<&String> = r.downloaded.iter().collect();
            feeds
                .iter()
                .map(|f| {
                    let state = r.feeds.get(&f.url).cloned().unwrap_or_default();
                    let done = state
                        .items
                        .iter()
                        .filter(|i| downloaded.contains(&i.id))
                        .map(|i| i.id.clone())
                        .collect();
                    FeedView {
                        url: f.url.clone(),
                        name: if f.name.trim().is_empty() {
                            state.title.clone().unwrap_or_else(|| f.url.clone())
                        } else {
                            f.name.clone()
                        },
                        enabled: f.enabled,
                        state,
                        downloaded: done,
                    }
                })
                .collect()
        })
    }

    pub async fn refresh_rss(self: &Arc<Self>) -> Result<usize> {
        {
            let mut st = self.auto.lock();
            if st.rss_busy {
                return Ok(0);
            }
            st.rss_busy = true;
            st.rss_last = Some(Instant::now());
        }
        // Cleared however the refresh ends, a panic included; a flag left on
        // would stop every later refresh until Segirt restarts.
        struct Busy<'a>(&'a Manager);
        impl Drop for Busy<'_> {
            fn drop(&mut self) {
                self.0.auto.lock().rss_busy = false;
            }
        }
        let busy = Busy(self);
        let s = self.settings();
        let mut added = 0;
        for feed in s.rss_feeds.iter().filter(|f| f.enabled) {
            let result = async {
                let mut resp = self
                    .api()
                    .get(&feed.url)
                    .timeout(Duration::from_secs(30))
                    .send()
                    .await?
                    .error_for_status()?;
                // A feed is text; a huge answer is a mistake or an attack.
                const MAX_FEED: usize = 10 * 1024 * 1024;
                if resp.content_length().is_some_and(|n| n > MAX_FEED as u64) {
                    anyhow::bail!("the feed is larger than 10 MB");
                }
                let mut body = Vec::new();
                while let Some(chunk) = resp.chunk().await? {
                    if body.len() + chunk.len() > MAX_FEED {
                        anyhow::bail!("the feed is larger than 10 MB");
                    }
                    body.extend_from_slice(&chunk);
                }
                Ok::<_, anyhow::Error>(String::from_utf8_lossy(&body).into_owned())
            }
            .await;
            let (title, items, error) = match result {
                Ok(xml) => {
                    let (title, items) = rss::parse(&xml);
                    let items = crate::feeds::only_matching(&feed.url, items);
                    if items.is_empty() && title.is_none() {
                        (
                            None,
                            Vec::new(),
                            Some("not an RSS or Atom feed".to_string()),
                        )
                    } else {
                        (title, items, None)
                    }
                }
                Err(e) => (None, Vec::new(), Some(format!("{e:#}"))),
            };
            let matched: Vec<(RssItem, crate::settings::RssRule)> = self.with_rss(|r| {
                let state = r.feeds.entry(feed.url.clone()).or_default();
                let first_read = error.is_none() && state.updated.is_none();
                state.error = error.clone();
                state.updated = Some(now_ms());
                if error.is_none() {
                    state.title = title.clone().or(state.title.take());
                    let mut merged = items.clone();
                    for old in &state.items {
                        if !merged.iter().any(|i| i.id == old.id) {
                            merged.push(old.clone());
                        }
                    }
                    merged.truncate(RSS_KEEP_ITEMS);
                    state.items = merged;
                }
                let downloaded: HashSet<String> = r.downloaded.iter().cloned().collect();
                let matched: Vec<(RssItem, crate::settings::RssRule)> = items
                    .iter()
                    .filter(|i| !downloaded.contains(&i.id))
                    .filter(|i| {
                        !(s.block_private_links && crate::util::private_network_link(&i.download))
                    })
                    .filter_map(|i| {
                        s.rss_rules
                            .iter()
                            .find(|rule| rss::matches(rule, &feed.url, &i.title))
                            .map(|rule| (i.clone(), rule.clone()))
                    })
                    .collect();
                if first_read && matched.len() > RSS_FIRST_READ {
                    // A new feed: take its newest matches, not its whole
                    // history; the older ones count as seen.
                    for (old, _) in &matched[RSS_FIRST_READ..] {
                        r.downloaded.push(old.id.clone());
                    }
                    matched.into_iter().take(RSS_FIRST_READ).collect()
                } else {
                    matched
                }
            });
            for (item, rule) in matched {
                // A feed is fetched with no one watching: a name that only
                // looks public must not reach devices on the local network.
                if s.block_private_links
                    && crate::util::resolves_private(&item.download, s.direct_dns()).await
                {
                    tracing::warn!("RSS: skipped {}: it points into the local network", item.download);
                    continue;
                }
                if self
                    .rss_add(&item, &rule.save_dir, rule.start_paused)
                    .await
                    .is_ok()
                {
                    added += 1;
                }
            }
        }
        self.save_rss();
        drop(busy);
        if added > 0 {
            self.toast("info", format!("RSS: {added} new downloads"));
        }
        let _ = self.app.emit("rss://changed", ());
        Ok(added)
    }

    async fn rss_add(self: &Arc<Self>, item: &RssItem, dir: &str, paused: bool) -> Result<String> {
        let id = self
            .add(AddRequest {
                url: item.download.clone(),
                kind: Some("auto".into()),
                dir: (!dir.trim().is_empty()).then(|| dir.trim().to_string()),
                page_title: Some(item.title.clone()),
                start_paused: paused,
                ..Default::default()
            })
            .await?;
        self.remember_rss_item(&item.id);
        Ok(id)
    }

    fn remember_rss_item(&self, item_id: &str) {
        self.with_rss(|r| {
            if r.downloaded.iter().any(|d| d == item_id) {
                return;
            }
            r.downloaded.push(item_id.to_string());
            let len = r.downloaded.len();
            if len > RSS_KEEP_DOWNLOADED {
                r.downloaded.drain(0..len - RSS_KEEP_DOWNLOADED);
            }
        });
    }

    pub fn rss_mark(&self, feed: &str, item_id: &str) -> Result<()> {
        let known = self.with_rss(|r| {
            r.feeds
                .get(feed)
                .is_some_and(|f| f.items.iter().any(|i| i.id == item_id))
        });
        anyhow::ensure!(known, "item not found");
        self.remember_rss_item(item_id);
        self.save_rss();
        let _ = self.app.emit("rss://changed", ());
        Ok(())
    }

    pub async fn rss_download(self: &Arc<Self>, feed: &str, item_id: &str) -> Result<String> {
        let item = self
            .with_rss(|r| {
                r.feeds
                    .get(feed)
                    .and_then(|f| f.items.iter().find(|i| i.id == item_id).cloned())
            })
            .ok_or_else(|| anyhow!("item not found"))?;
        let id = self.rss_add(&item, "", false).await?;
        self.save_rss();
        let _ = self.app.emit("rss://changed", ());
        Ok(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn file_names_cannot_expand_or_chain_commands() {
        let hostile = "report%PATH%&echo INJECTED.pdf";
        let out = shell("echo \"%SEGIRT_NAME%\"")
            .env("SEGIRT_NAME", hostile)
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.contains("report%PATH%&echo INJECTED.pdf"), "{text}");
        assert!(!text.lines().any(|l| l.trim() == "INJECTED.pdf"), "{text}");
    }

    #[test]
    fn retries_stop_only_for_real_status_codes() {
        assert!(!retryable(Some("server answered HTTP 404")));
        assert!(!retryable(Some("HTTP Error 403: Forbidden")));
        assert!(retryable(Some("connection reset after 4040123 bytes")));
        assert!(retryable(Some("could not write file_403.bin")));
        assert!(retryable(Some("server answered HTTP 502")));
        assert!(!retryable(Some("blocked by the site")));
    }

    #[test]
    fn engine_server_errors_count_as_network_trouble() {
        assert_eq!(crate::media::classify_failure("HTTP 502"), crate::media::Failure::Network);
        assert_eq!(
            crate::media::classify_failure("server answered HTTP 504 Gateway Timeout"),
            crate::media::Failure::Network
        );
    }

    #[test]
    fn limits_come_back_soon_after_you_return() {
        assert!(idle_cache_for(Some(600)) <= Duration::from_secs(1));
        assert!(idle_cache_for(Some(5)) + Duration::from_secs(5) < Duration::from_secs(60));
    }

    #[test]
    fn reads_idle_time_from_system_tools() {
        let ioreg = "    |   \"HIDIdleTime\" = 754000000000
    |   \"Other\" = 1";
        assert_eq!(parse_ioreg_idle(ioreg), Some(754));
        assert_eq!(parse_ioreg_idle("nothing"), None);
        assert_eq!(
            parse_gdbus_idle(
                "(uint64 125000,)
"
            ),
            Some(125)
        );
        assert_eq!(parse_gdbus_idle(""), None);
    }

    #[test]
    fn tells_battery_from_mains() {
        assert_eq!(
            parse_pmset(
                "Now drawing from 'Battery Power'
 -InternalBattery-0 80%"
            ),
            Some(true)
        );
        assert_eq!(
            parse_pmset(
                "Now drawing from 'AC Power'
"
            ),
            Some(false)
        );
        assert_eq!(parse_pmset(""), None);
        let s = |k: &str, v: &str| (k.to_string(), v.to_string());
        assert_eq!(power_from_supplies(&[s("Mains", "1")]), None, "a desktop");
        assert_eq!(
            power_from_supplies(&[s("Mains", "0"), s("Battery", "Discharging")]),
            Some(true)
        );
        assert_eq!(
            power_from_supplies(&[s("Mains", "1"), s("Battery", "Charging")]),
            Some(false)
        );
        assert_eq!(
            power_from_supplies(&[s("Battery", "Discharging")]),
            Some(true)
        );
        assert_eq!(power_from_supplies(&[s("Battery", "Full")]), Some(false));
    }

    #[test]
    fn finds_media_files_whose_reported_name_was_mangled() {
        let dir = std::env::temp_dir().join(format!("mdm-id-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let real = dir.join("JİGOLOYA AŞIK [ATiiBYVBUlc].mp4");
        std::fs::write(&real, b"video").unwrap();
        std::fs::write(dir.join("JİGOLOYA AŞIK [ATiiBYVBUlc].f251.webm.part"), b"x").unwrap();
        let reported = dir.join("JGOLOYA AIK [ATiiBYVBUlc].mp4");
        assert_eq!(
            media_id("JGOLOYA AIK [ATiiBYVBUlc].mp4"),
            Some("ATiiBYVBUlc")
        );
        assert_eq!(media_id("holiday.mp4"), None);
        assert_eq!(find_by_media_id(&reported), Some(real));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn finds_every_file_of_a_multi_file_torrent() {
        let dir = std::env::temp_dir().join(format!("mdm-files-{}", uuid::Uuid::new_v4()));
        let top = dir.join("Album");
        std::fs::create_dir_all(top.join("CD2")).unwrap();
        std::fs::write(top.join("setup.exe"), b"x").unwrap();
        std::fs::write(top.join("CD2").join("track.mp3"), b"x").unwrap();
        let mut rec = super::super::blank_record("magnet:?xt=urn:btih:1");
        rec.kind = Kind::Torrent;
        rec.dir = dir.to_string_lossy().into_owned();
        rec.name = "Album".into();
        let files = downloaded_files(&rec);
        assert_eq!(
            files,
            vec![top.join("CD2").join("track.mp3"), top.join("setup.exe")]
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    fn sched(from: &str, to: &str, days: Vec<u8>) -> Settings {
        Settings {
            alt_schedule_from: from.into(),
            alt_schedule_to: to.into(),
            alt_schedule_days: days,
            ..Default::default()
        }
    }

    #[test]
    fn schedule_windows() {
        let day = sched("08:00", "20:00", vec![0, 1, 2, 3, 4]);
        assert!(in_schedule(&day, 0, 9 * 60));
        assert!(!in_schedule(&day, 0, 21 * 60));
        assert!(!in_schedule(&day, 5, 9 * 60));
        let night = sched("22:00", "07:00", vec![4]);
        assert!(in_schedule(&night, 4, 23 * 60));
        assert!(in_schedule(&night, 5, 6 * 60));
        assert!(!in_schedule(&night, 5, 8 * 60));
        assert!(!in_schedule(&night, 3, 23 * 60));
    }
}

#[cfg(test)]
mod slow_mode_tests {
    use super::*;

    #[test]
    fn timed_slow_mode_ends_by_itself() {
        let mut s = Settings::default();
        assert!(!slow_mode_on(&s, 1_000));
        s.alt_speed_enabled = true;
        assert!(slow_mode_on(&s, 1_000), "on until turned off");
        s.alt_speed_until = 5_000;
        assert!(slow_mode_on(&s, 4_999));
        assert!(!slow_mode_on(&s, 5_000), "off once the time is up");
    }
}

#[cfg(test)]
mod power_tests {
    use super::*;

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn counts_down_after_the_queue_finishes_and_then_fires() {
        let mut p = PowerPlan::default();
        let t0 = Instant::now();
        let none = HashSet::new();
        let cd = Duration::from_secs(60);
        assert_eq!(p.step(true, &ids(&["a", "b"]), &none, t0, cd), PowerStep::Watching);
        assert_eq!(p.step(true, &ids(&["b"]), &none, t0, cd), PowerStep::Watching);
        assert_eq!(p.step(true, &[], &none, t0, cd), PowerStep::Start);
        assert_eq!(p.step(true, &[], &none, t0 + Duration::from_secs(59), cd), PowerStep::Wait);
        assert_eq!(p.step(true, &[], &none, t0 + Duration::from_secs(60), cd), PowerStep::Fire);
        assert_eq!(p.step(true, &[], &none, t0 + Duration::from_secs(61), cd), PowerStep::Idle);
    }

    #[test]
    fn aborts_when_a_watched_download_fails_or_pauses() {
        let mut p = PowerPlan::default();
        let t0 = Instant::now();
        let cd = Duration::from_secs(60);
        p.step(true, &ids(&["a", "b"]), &HashSet::new(), t0, cd);
        let stopped: HashSet<String> = ids(&["a"]).into_iter().collect();
        assert_eq!(p.step(true, &ids(&["b"]), &stopped, t0, cd), PowerStep::Abort("a".into()));
        assert_eq!(p.step(true, &[], &stopped, t0, cd), PowerStep::Idle);
    }

    #[test]
    fn ignores_downloads_that_were_already_stopped_before_watching() {
        let mut p = PowerPlan::default();
        let t0 = Instant::now();
        let cd = Duration::from_secs(60);
        let stopped: HashSet<String> = ids(&["old"]).into_iter().collect();
        assert_eq!(p.step(true, &ids(&["a"]), &stopped, t0, cd), PowerStep::Watching);
        assert_eq!(p.step(true, &[], &stopped, t0, cd), PowerStep::Start);
    }

    #[test]
    fn new_work_during_the_countdown_restarts_watching() {
        let mut p = PowerPlan::default();
        let t0 = Instant::now();
        let none = HashSet::new();
        let cd = Duration::from_secs(60);
        p.step(true, &ids(&["a"]), &none, t0, cd);
        assert_eq!(p.step(true, &[], &none, t0, cd), PowerStep::Start);
        assert_eq!(p.step(true, &ids(&["c"]), &none, t0, cd), PowerStep::Restart);
        assert_eq!(p.step(true, &[], &none, t0, cd), PowerStep::Start);
    }

    #[test]
    fn turning_it_off_or_cancelling_clears_the_plan() {
        let mut p = PowerPlan::default();
        let t0 = Instant::now();
        let none = HashSet::new();
        let cd = Duration::from_secs(60);
        p.step(true, &ids(&["a"]), &none, t0, cd);
        p.step(true, &[], &none, t0, cd);
        assert!(p.remaining(t0).is_some());
        assert!(p.cancel());
        assert_eq!(p.step(true, &[], &none, t0, cd), PowerStep::Idle);
        p.step(true, &ids(&["a"]), &none, t0, cd);
        assert_eq!(p.step(false, &[], &none, t0, cd), PowerStep::Idle);
        assert_eq!(p.step(true, &[], &none, t0, cd), PowerStep::Idle);
    }

    #[test]
    fn power_commands_never_force_programs_closed() {
        for action in ["sleep", "shutdown", "restart"] {
            let cmd = power_command(action).unwrap();
            assert!(!cmd.contains("/f"), "{cmd}");
            assert!(!cmd.contains("/t 6"), "{cmd}");
        }
        assert!(power_command("format c:").is_none());
    }

    #[test]
    fn dry_run_writes_the_command_instead_of_running_it() {
        let dir = std::env::temp_dir().join(format!("segirt-power-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("power-dryrun.log");
        let cmd = system_action("shutdown", Some(&log)).unwrap();
        let text = std::fs::read_to_string(&log).unwrap();
        assert!(text.contains(&cmd));
        assert!(text.contains("shutdown"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
