//! The manager side of sharing the line (see share.rs): every second it looks at what the user is
//! doing and, while something needs the line, lets the latency controller hold downloads and
//! uploads back just as much as keeps the line's latency calm. A full-screen game gets a question
//! instead; the answer is remembered per game.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;

use super::Manager;
use crate::model::Status;
use crate::share::{self, BrowserVideo, Game};

/// How long a video report from the browser counts (the extension repeats it while playing).
const VIDEO_VALID: Duration = Duration::from_secs(15);

/// The pinger runs only while something needs the line.
static PINGING: AtomicBool = AtomicBool::new(false);
static PINGER: std::sync::Once = std::sync::Once::new();
/// The last round trip and when it was measured.
static LAST_RTT: Mutex<Option<(u32, Instant)>> = parking_lot::const_mutex(None);

/// A thread of its own sends the pings (each may wait up to a second for an answer).
fn start_pinger() {
    PINGER.call_once(|| {
        let _ = std::thread::Builder::new().name("segirt-ping".into()).spawn(|| loop {
            if PINGING.load(Ordering::Relaxed) {
                if let Some(rtt) = share::ping() {
                    *LAST_RTT.lock() = Some((rtt, Instant::now()));
                }
                std::thread::sleep(Duration::from_millis(900));
            } else {
                std::thread::sleep(Duration::from_secs(2));
            }
        });
    });
}

impl Manager {
    /// Called every second by the automation tick.
    pub(super) fn share_tick(self: &Arc<Self>, ticks: u64) {
        let s = self.settings();
        if !s.smart_share {
            PINGING.store(false, Ordering::Relaxed);
            let mut st = self.share.lock();
            st.limit = None;
            st.up_limit = None;
            st.activities.clear();
            st.game = None;
            st.control.reset();
            return;
        }
        if ticks % 6 == 0 {
            let audio = share::audio_in_use();
            self.share.lock().audio = audio;
        }
        if ticks % 4 == 0 {
            self.game_check();
        }
        let (own_down, own_up) = self.own_rates();
        let mut st = self.share.lock();
        let video = st.video.as_ref().filter(|(_, at)| at.elapsed() < VIDEO_VALID).map(|(v, _)| v.clone());
        st.activities = share::activities(&st.audio, video.as_ref());
        let game_slow = matches!(&st.game, Some(Game { choice: Some(c), .. }) if c == "slow");
        match share::delay_target(&st.activities, game_slow) {
            Some(target) => {
                start_pinger();
                PINGING.store(true, Ordering::Relaxed);
                let rtt = LAST_RTT.lock().filter(|(_, at)| at.elapsed() < Duration::from_secs(3)).map(|(r, _)| r);
                st.control.step(rtt, own_down, own_up, target);
            }
            None => {
                PINGING.store(false, Ordering::Relaxed);
                st.control.reset();
            }
        }
        st.limit = st.control.down;
        st.up_limit = st.control.up;
    }

    /// What Segirt itself receives and sends now, bytes per second.
    fn own_rates(&self) -> (u64, u64) {
        let http: u64 = self
            .entries
            .lock()
            .iter()
            .filter(|e| e.rec.kind != crate::model::Kind::Torrent && e.rec.status == Status::Active)
            .map(|e| e.live.speed)
            .sum();
        let torrent = self.torrent_if_running().map(|t| t.status());
        let down = http + torrent.as_ref().map(|t| t.download_speed).unwrap_or(0);
        let up = torrent.as_ref().map(|t| t.upload_speed).unwrap_or(0);
        (down, up)
    }

    /// Notices a game starting and ending; asks the user (or applies what they chose last time).
    fn game_check(self: &Arc<Self>) {
        let running = self.share.lock().game.clone();
        if let Some(g) = running {
            if share::process_alive(g.pid) {
                return;
            }
            self.share.lock().game = None;
            if !g.paused.is_empty() {
                tracing::info!("{} closed: resuming {} downloads", g.exe, g.paused.len());
                self.toast("info", self.word("game_over"));
                let this = self.clone();
                tauri::async_runtime::spawn(async move {
                    for id in g.paused {
                        let _ = this.resume(&id).await;
                    }
                });
            }
            return;
        }
        let Some((pid, exe)) = share::fullscreen_game() else {
            return;
        };
        let downloading = self.entries.lock().iter().any(|e| e.rec.status == Status::Active);
        let remembered = self.settings().share_game_choices.get(&share::exe_key(&exe)).cloned();
        self.share.lock().game = Some(Game { pid, exe: exe.clone(), choice: None, paused: Vec::new() });
        tracing::info!("full-screen game: {exe}");
        match remembered {
            Some(choice) => self.apply_game_choice(&choice),
            None if downloading => self.notify(None, "game", &share::game_name(&exe)),
            // Nothing downloads now: ask when it matters, not for every game.
            None => {
                if let Some(g) = self.share.lock().game.as_mut() {
                    g.choice = Some("keep".into());
                }
            }
        }
    }

    /// The user's answer for the running game: "pause", "slow" or "keep". Remembered for that game.
    pub fn game_choice(self: &Arc<Self>, choice: &str) {
        if !matches!(choice, "pause" | "slow" | "keep") {
            return;
        }
        let exe = self.share.lock().game.as_ref().map(|g| share::exe_key(&g.exe));
        if let Some(exe) = exe {
            let choice = choice.to_string();
            let _ = self.update_settings(|s| {
                s.share_game_choices.insert(exe, choice);
            });
        }
        self.apply_game_choice(choice);
    }

    fn apply_game_choice(self: &Arc<Self>, choice: &str) {
        let pause = choice == "pause";
        let ids: Vec<String> = if pause {
            self.entries
                .lock()
                .iter()
                .filter(|e| matches!(e.rec.status, Status::Active | Status::Queued))
                .map(|e| e.rec.id.clone())
                .collect()
        } else {
            Vec::new()
        };
        {
            let mut st = self.share.lock();
            let Some(g) = st.game.as_mut() else {
                return;
            };
            g.choice = Some(choice.to_string());
            g.paused = ids.clone();
        }
        if pause && !ids.is_empty() {
            let this = self.clone();
            tauri::async_runtime::spawn(async move {
                for id in ids {
                    let _ = this.pause(&id).await;
                }
            });
        }
    }

    /// The browser's report of the video playing in it (height 0 = quality unknown).
    pub fn browser_video(&self, playing: bool, height: u32, site: String) {
        self.share.lock().video = playing.then(|| (BrowserVideo { height, site }, Instant::now()));
    }

    /// The sharing limits (download, upload), KiB per second, to combine with the user's own.
    pub(super) fn share_limits_kib(&self) -> (Option<u64>, Option<u64>) {
        let st = self.share.lock();
        let kib = |b: u64| (b / 1024).max(1);
        (st.limit.map(kib), st.up_limit.map(kib))
    }
}
