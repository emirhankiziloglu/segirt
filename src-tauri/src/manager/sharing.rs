//! The manager side of sharing the line (see share.rs): every second it measures the line, looks at
//! what the user is doing, and sets the download limit that leaves just enough for it. A full-screen
//! game gets a question instead; the answer is remembered per game.

use std::sync::Arc;
use std::time::{Duration, Instant};

use super::Manager;
use crate::model::Status;
use crate::share::{self, BrowserVideo, Game};

/// How long a video report from the browser counts (the extension repeats it while playing).
const VIDEO_VALID: Duration = Duration::from_secs(15);

impl Manager {
    /// Called every second by the automation tick.
    pub(super) fn share_tick(self: &Arc<Self>, ticks: u64) {
        let s = self.settings();
        if !s.smart_share {
            let mut st = self.share.lock();
            st.limit = None;
            st.activities.clear();
            st.game = None;
            return;
        }
        let own = self.own_download_rate();
        self.measure_line(own, s.line_capacity);
        if ticks % 6 == 0 {
            let audio = share::audio_in_use();
            self.share.lock().audio = audio;
        }
        if ticks % 4 == 0 {
            self.game_check();
        }
        let mut st = self.share.lock();
        let video = st.video.as_ref().filter(|(_, at)| at.elapsed() < VIDEO_VALID).map(|(v, _)| v.clone());
        st.activities = share::activities(&st.audio, video.as_ref());
        st.limit = match &st.game {
            Some(Game { choice: Some(c), .. }) if c == "slow" => Some(share::game_limit(st.capacity)),
            _ => share::share_limit(st.capacity, &st.activities),
        };
        // Learned capacity is kept across runs; written only when it changed noticeably.
        let capacity = st.capacity;
        drop(st);
        let saved = s.line_capacity;
        if capacity > saved + saved / 10 || capacity + capacity / 5 < saved {
            let _ = self.update_settings(|s| s.line_capacity = capacity);
        }
    }

    /// What Segirt itself receives now, bytes per second.
    fn own_download_rate(&self) -> u64 {
        let http: u64 = self
            .entries
            .lock()
            .iter()
            .filter(|e| e.rec.kind != crate::model::Kind::Torrent && e.rec.status == Status::Active)
            .map(|e| e.live.speed)
            .sum();
        let torrent = self.torrent_if_running().map(|t| t.status().download_speed).unwrap_or(0);
        http + torrent
    }

    /// Reads the adapters' counters: the total rate teaches the line's capacity, and the part that
    /// is not Segirt's is what other programs use.
    fn measure_line(&self, own: u64, saved: u64) {
        let Some(rx) = share::received_bytes() else {
            return;
        };
        let now = Instant::now();
        let mut st = self.share.lock();
        if st.capacity == 0 {
            st.capacity = saved;
        }
        if let Some((at, before)) = st.last_rx {
            let secs = now.duration_since(at).as_secs_f64();
            if secs > 0.2 && rx >= before {
                let rate = ((rx - before) as f64 / secs) as u64;
                st.rates.push_back(rate);
                if st.rates.len() > 3 {
                    st.rates.pop_front();
                }
                // Three seconds in a row: a burst of one second says little about the line.
                let steady = st.rates.iter().copied().min().unwrap_or(0);
                st.capacity = share::learn_capacity(st.capacity, steady, secs.round() as u64);
                st.others = rate.saturating_sub(own);
            }
        }
        st.last_rx = Some((now, rx));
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

    /// The sharing limit, KiB per second, to combine with the user's own limits.
    pub(super) fn share_limit_kib(&self) -> Option<u64> {
        self.share.lock().limit.map(|b| (b / 1024).max(1))
    }
}
