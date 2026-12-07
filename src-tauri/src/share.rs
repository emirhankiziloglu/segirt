//! Sharing the line with what the user is doing.
//!
//! Slowing every download down whenever another program is open is pointless: Discord sits in the
//! tray all day. Instead Segirt looks at what is actually in use right now and leaves just enough
//! for it:
//! - a voice call (the call app has an active audio session): a small amount of bandwidth, and some
//!   room so the line's queue stays short and the voice does not stutter;
//! - music (Spotify and the like playing): a little;
//! - a video in the browser: what its quality needs (the extension reports the playing resolution);
//! - a full-screen game: the user is asked once whether to pause, slow down or carry on, because an
//!   online game suffers from any download, whatever its speed.
//!
//! How much is "just enough" is not guessed from a learned line speed (that guess got stuck low:
//! while downloads were held back, the line never looked faster than the limit). Segirt watches
//! the line's latency instead, like BitTorrent's uTP: while something needs the line it pings an
//! internet host every second, and only when the round trip rises clearly above its quiet level,
//! the sign that downloads fill the router's queue, it holds downloads and uploads back; when the
//! latency is calm again it lets them speed up step by step. If the downloads do not disturb the
//! call or the video, they are not slowed at all.

use serde::Serialize;

/// Something the user is doing that needs part of the line.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    /// "call", "music", "video" or "game".
    pub kind: &'static str,
    /// Display name of the program ("Discord", "Spotify", "YouTube 1080p").
    pub app: String,
    /// Bytes per second it needs.
    pub need: u64,
}

const KIB: u64 = 1024;
/// A voice call, with room for the other people's video or a screen share.
pub const CALL_NEED: u64 = 256 * KIB;
/// Streamed music (320 kbps, buffered).
pub const MUSIC_NEED: u64 = 64 * KIB;
/// A browser video whose quality is not known (the extension did not say): assume 1080p.
pub const VIDEO_NEED_UNKNOWN: u64 = 768 * KIB;

/// What a video of this height needs, bytes per second (YouTube's recommended rates, rounded up).
pub fn video_need(height: u32) -> u64 {
    let mbps: u64 = match height {
        0 => return VIDEO_NEED_UNKNOWN,
        1..=360 => 1,
        361..=480 => 2,
        481..=720 => 4,
        721..=1080 => 6,
        1081..=1440 => 12,
        _ => 25,
    };
    mbps * 1_000_000 / 8
}

const CALL_APPS: &[(&str, &str)] = &[
    ("discord", "Discord"),
    ("discordptb", "Discord"),
    ("discordcanary", "Discord"),
    ("teams", "Teams"),
    ("ms-teams", "Teams"),
    ("zoom", "Zoom"),
    ("slack", "Slack"),
    ("skype", "Skype"),
    ("whatsapp", "WhatsApp"),
    ("whatsapp.root", "WhatsApp"),
    ("telegram", "Telegram"),
    ("signal", "Signal"),
    ("ciscocollabhost", "Webex"),
    ("webexmta", "Webex"),
    ("element", "Element"),
];
const MUSIC_APPS: &[(&str, &str)] = &[
    ("spotify", "Spotify"),
    ("deezer", "Deezer"),
    ("tidal", "TIDAL"),
    ("amazon music", "Amazon Music"),
    ("applemusic", "Apple Music"),
    ("soundcloud", "SoundCloud"),
    ("youtube music", "YouTube Music"),
];
pub const BROWSERS: &[&str] = &["chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc", "yandex", "whale"];
/// Full-screen programs that are not games.
const NOT_GAMES: &[&str] = &[
    "explorer", "vlc", "mpc-hc64", "mpc-hc", "mpc-be64", "potplayermini64", "potplayermini", "wmplayer",
    "video.ui", "microsoft.media.player", "applicationframehost", "powerpnt", "segirt", "msedgewebview2",
    "lockapp", "searchhost", "startmenuexperiencehost", "shellexperiencehost", "textinputhost",
    "obs64", "mstsc", "vmconnect", "netflix", "wwahost", "stremio", "stremio-shell-ng", "mpv",
    "potplayer", "potplayer64", "kodi", "plex", "plex htpc", "jellyfin media player", "mpc-be",
];
/// Players that stream video from the internet while they play sound.
const VIDEO_APPS: &[(&str, &str)] = &[
    ("stremio", "Stremio"),
    ("stremio-shell-ng", "Stremio"),
    ("netflix", "Netflix"),
    ("plex", "Plex"),
    ("plex htpc", "Plex"),
    ("jellyfin media player", "Jellyfin"),
    ("kodi", "Kodi"),
];

/// "Discord.exe" -> "discord".
pub fn exe_key(exe: &str) -> String {
    let name = exe.rsplit(['\\', '/']).next().unwrap_or(exe).to_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).to_string()
}

fn lookup(list: &[(&str, &'static str)], exe: &str) -> Option<&'static str> {
    let k = exe_key(exe);
    list.iter().find(|(key, _)| *key == k).map(|(_, name)| *name)
}

/// A program with an active audio stream: its exe and whether it records (a microphone).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AudioUse {
    pub exe: String,
    pub capture: bool,
}

/// The playing browser video, as the extension last reported it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BrowserVideo {
    pub height: u32,
    pub site: String,
}

/// Turns active audio sessions (and the browser's report) into the activities that need the line.
pub fn activities(audio: &[AudioUse], video: Option<&BrowserVideo>) -> Vec<Activity> {
    let mut out: Vec<Activity> = Vec::new();
    let mut add = |a: Activity| {
        if !out.iter().any(|x| x.kind == a.kind && x.app == a.app) {
            out.push(a);
        }
    };
    let browser_audio = audio.iter().any(|a| BROWSERS.contains(&exe_key(&a.exe).as_str()) && !a.capture);
    for a in audio {
        if let Some(app) = lookup(CALL_APPS, &a.exe) {
            add(Activity { kind: "call", app: app.into(), need: CALL_NEED });
        } else if let Some(app) = lookup(MUSIC_APPS, &a.exe).filter(|_| !a.capture) {
            add(Activity { kind: "music", app: app.into(), need: MUSIC_NEED });
        } else if let Some(app) = lookup(VIDEO_APPS, &a.exe).filter(|_| !a.capture) {
            add(Activity { kind: "video", app: app.into(), need: VIDEO_NEED_UNKNOWN });
        }
    }
    match video {
        Some(v) => add(Activity {
            kind: "video",
            app: if v.height > 0 { format!("{} {}p", v.site, v.height) } else { v.site.clone() },
            need: video_need(v.height),
        }),
        // Sound from the browser without a report: probably a video, quality unknown.
        None if browser_audio => add(Activity { kind: "video", app: "Browser".into(), need: VIDEO_NEED_UNKNOWN }),
        None => {}
    }
    out
}

/// How much extra latency each activity tolerates before downloads are held back, milliseconds.
pub fn delay_target(activities: &[Activity], game_slow: bool) -> Option<u32> {
    if game_slow {
        return Some(15);
    }
    if activities.iter().any(|a| a.kind == "call") {
        Some(25)
    } else if activities.is_empty() {
        None
    } else {
        Some(50)
    }
}

/// Downloads and uploads are never held below these, bytes per second.
const FLOOR_DOWN: u64 = 128 * KIB;
const FLOOR_UP: u64 = 32 * KIB;
/// A limit raised past this is dropped altogether.
const NO_LIMIT_ABOVE: u64 = 1024 * 1024 * KIB;
/// Round trips kept for the quiet level (about three minutes at one per second).
const BASE_SAMPLES: usize = 180;

/// Holds downloads and uploads back only while they raise the line's latency (see the top).
#[derive(Default, Debug)]
pub struct Controller {
    base: std::collections::VecDeque<u32>,
    recent: std::collections::VecDeque<u32>,
    pub down: Option<u64>,
    pub up: Option<u64>,
    /// Steps since the limits last changed (cuts wait two steps, raises three).
    calm: u32,
}

impl Controller {
    /// Stops holding anything back (nothing needs the line any more).
    pub fn reset(&mut self) {
        self.recent.clear();
        self.down = None;
        self.up = None;
        self.calm = 0;
    }

    /// The quiet round trip (lowest of the last minutes) and the current one (median of three).
    pub fn delays(&self) -> Option<(u32, u32)> {
        let base = *self.base.iter().min()?;
        let mut r: Vec<u32> = self.recent.iter().copied().collect();
        r.sort_unstable();
        Some((base, *r.get(r.len() / 2)?))
    }

    /// One step, once a second: a round trip (None when the ping got no answer), what Segirt
    /// receives and sends now, and the extra latency allowed.
    pub fn step(&mut self, rtt: Option<u32>, own_down: u64, own_up: u64, target_ms: u32) {
        let Some(rtt) = rtt else {
            return;
        };
        self.base.push_back(rtt);
        if self.base.len() > BASE_SAMPLES {
            self.base.pop_front();
        }
        self.recent.push_back(rtt);
        if self.recent.len() > 3 {
            self.recent.pop_front();
        }
        self.calm += 1;
        let Some((base, now)) = self.delays() else {
            return;
        };
        let delay = now.saturating_sub(base);
        if delay > target_ms && self.calm >= 2 {
            // The queue is filling: take a quarter off what flows now (uploads more, they fill the
            // small upstream queue first).
            let cut = |current: Option<u64>, own: u64, keep: u64, floor: u64| -> Option<u64> {
                let to = (own * keep / 100).max(floor);
                Some(current.map_or(to, |c| c.min(to)))
            };
            self.down = cut(self.down, own_down, 75, FLOOR_DOWN);
            self.up = cut(self.up, own_up, 60, FLOOR_UP);
            self.calm = 0;
        } else if delay * 2 < target_ms && self.calm >= 3 {
            // Calm: a limit that is actually reached may grow by a seventh.
            let raise = |current: Option<u64>, own: u64| -> Option<u64> {
                let c = current?;
                if own * 100 < c * 85 {
                    return Some(c);
                }
                let next = c + c / 7;
                (next < NO_LIMIT_ABOVE).then_some(next)
            };
            let (d, u) = (raise(self.down, own_down), raise(self.up, own_up));
            if (d, u) != (self.down, self.up) {
                self.down = d;
                self.up = u;
                self.calm = 0;
            }
        }
    }
}

/* ---------- state kept between ticks ---------- */

/// A game the user is playing, and what they chose for it.
#[derive(Clone, Debug, Default)]
pub struct Game {
    pub pid: u32,
    pub exe: String,
    /// "pause", "slow" or "keep"; None while the question is open.
    pub choice: Option<String>,
    /// Downloads paused for the game, resumed when it closes.
    pub paused: Vec<String>,
}

#[derive(Default)]
pub struct State {
    pub audio: Vec<AudioUse>,
    pub video: Option<(BrowserVideo, std::time::Instant)>,
    pub activities: Vec<Activity>,
    pub game: Option<Game>,
    pub control: Controller,
    /// The current limits for downloads and uploads, bytes per second.
    pub limit: Option<u64>,
    pub up_limit: Option<u64>,
}

/// What the status bar shows about sharing.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub limit: Option<u64>,
    pub up_limit: Option<u64>,
    /// The line's quiet round trip and the current one, milliseconds (while something needs it).
    pub base_ms: Option<u32>,
    pub now_ms: Option<u32>,
    pub activities: Vec<Activity>,
    /// The running game's name, and what the user chose for it ("pause", "slow", "keep", "" = not yet).
    pub game: Option<(String, String)>,
}

impl State {
    pub fn view(&self) -> View {
        let delays = if self.activities.is_empty() && self.game.is_none() { None } else { self.control.delays() };
        View {
            limit: self.limit,
            up_limit: self.up_limit,
            base_ms: delays.map(|d| d.0),
            now_ms: delays.map(|d| d.1),
            activities: self.activities.clone(),
            game: self.game.as_ref().map(|g| (game_name(&g.exe), g.choice.clone().unwrap_or_default())),
        }
    }
}

/// "RocketLeague.exe" -> "RocketLeague".
pub fn game_name(exe: &str) -> String {
    let name = exe.rsplit(['\\', '/']).next().unwrap_or(exe);
    name.strip_suffix(".exe").or_else(|| name.strip_suffix(".EXE")).unwrap_or(name).to_string()
}

/* ---------- Windows probes ---------- */

/// Programs that have an active audio stream right now (playing or recording).
#[cfg(windows)]
pub fn audio_in_use() -> Vec<AudioUse> {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::{
        eCapture, eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2,
        IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    let mut out: Vec<AudioUse> = Vec::new();
    // SAFETY: plain COM calls on this thread; every interface is released when dropped.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(devices) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else {
            return out;
        };
        for (flow, capture) in [(eRender, false), (eCapture, true)] {
            let Ok(list) = devices.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) else { continue };
            for i in 0..list.GetCount().unwrap_or(0) {
                let Ok(device) = list.Item(i) else { continue };
                let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
                let Ok(sessions) = manager.GetSessionEnumerator() else { continue };
                for j in 0..sessions.GetCount().unwrap_or(0) {
                    let Ok(session) = sessions.GetSession(j) else { continue };
                    if session.GetState().ok() != Some(AudioSessionStateActive) {
                        continue;
                    }
                    let Ok(session) = session.cast::<IAudioSessionControl2>() else { continue };
                    let Ok(pid) = session.GetProcessId() else { continue };
                    if pid == 0 {
                        continue;
                    }
                    if let Some(exe) = process_exe(pid) {
                        let item = AudioUse { exe, capture };
                        if !out.contains(&item) {
                            out.push(item);
                        }
                    }
                }
            }
        }
    }
    out
}

#[cfg(not(windows))]
pub fn audio_in_use() -> Vec<AudioUse> {
    Vec::new()
}

/// The exe file name of a process ("Discord.exe").
#[cfg(windows)]
pub fn process_exe(pid: u32) -> Option<String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    // SAFETY: the handle is closed before returning; the buffer outlives the call.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len);
        CloseHandle(h);
        if ok == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit('\\').next().map(str::to_string)
    }
}

/// Whether the process still runs.
#[cfg(windows)]
pub fn process_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    // SAFETY: the handle is closed before returning.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return false;
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(h, &mut code);
        CloseHandle(h);
        ok != 0 && code == STILL_ACTIVE as u32
    }
}

#[cfg(not(windows))]
pub fn process_alive(_: u32) -> bool {
    false
}

/// A game in the foreground: a full-screen window of a program that is not a browser, a video
/// player or part of Windows. Returns its process id and exe.
#[cfg(windows)]
pub fn fullscreen_game() -> Option<(u32, String)> {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId};
    // SAFETY: read-only window queries on the foreground window.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut rect = RECT::default();
        GetWindowRect(hwnd, &mut rect).ok()?;
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !GetMonitorInfoW(monitor, &mut info).as_bool() {
            return None;
        }
        let m = info.rcMonitor;
        let covers = rect.left <= m.left && rect.top <= m.top && rect.right >= m.right && rect.bottom >= m.bottom;
        if !covers {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let exe = process_exe(pid)?;
        let key = exe_key(&exe);
        if BROWSERS.contains(&key.as_str()) || NOT_GAMES.contains(&key.as_str()) {
            return None;
        }
        Some((pid, exe))
    }
}

#[cfg(not(windows))]
pub fn fullscreen_game() -> Option<(u32, String)> {
    None
}

/// Round trip to an internet host, milliseconds (ICMP echo, no administrator rights needed).
#[cfg(windows)]
pub fn ping() -> Option<u32> {
    use windows_sys::Win32::NetworkManagement::IpHelper::{IcmpCloseHandle, IcmpCreateFile, IcmpSendEcho, ICMP_ECHO_REPLY};
    // Cloudflare and Google DNS: answer pings reliably and sit beyond the user's own router.
    for host in [[1u8, 1, 1, 1], [8, 8, 8, 8]] {
        // SAFETY: the handle is closed before returning; buffers outlive the call.
        unsafe {
            let h = IcmpCreateFile();
            if h.is_null() || h as isize == -1 {
                return None;
            }
            let data = [0x53u8; 32];
            let mut reply = vec![0u8; std::mem::size_of::<ICMP_ECHO_REPLY>() + data.len() + 8];
            let n = IcmpSendEcho(
                h,
                u32::from_ne_bytes(host),
                data.as_ptr().cast(),
                data.len() as u16,
                std::ptr::null(),
                reply.as_mut_ptr().cast(),
                reply.len() as u32,
                1000,
            );
            let answer = (n > 0).then(|| std::ptr::read_unaligned(reply.as_ptr() as *const ICMP_ECHO_REPLY));
            IcmpCloseHandle(h);
            if let Some(r) = answer.filter(|r| r.Status == 0) {
                return Some(r.RoundTripTime.max(1));
            }
        }
    }
    None
}

#[cfg(not(windows))]
pub fn ping() -> Option<u32> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn audio(exe: &str, capture: bool) -> AudioUse {
        AudioUse { exe: exe.into(), capture }
    }

    #[test]
    fn tells_what_needs_the_line() {
        let acts = activities(
            &[audio("Discord.exe", true), audio("Discord.exe", false), audio("Spotify.exe", false), audio("explorer.exe", false)],
            None,
        );
        let kinds: Vec<(&str, &str)> = acts.iter().map(|a| (a.kind, a.app.as_str())).collect();
        assert_eq!(kinds, vec![("call", "Discord"), ("music", "Spotify")]);

        let video = BrowserVideo { height: 1080, site: "YouTube".into() };
        let acts = activities(&[audio("chrome.exe", false)], Some(&video));
        assert_eq!(acts, vec![Activity { kind: "video", app: "YouTube 1080p".into(), need: 750_000 }]);
        // Browser sound without a report: a video of unknown quality.
        assert_eq!(activities(&[audio("msedge.exe", false)], None)[0].need, VIDEO_NEED_UNKNOWN);
        assert!(activities(&[audio("vlc.exe", false)], None).is_empty());
    }

    #[test]
    fn holds_back_only_while_the_latency_rises() {
        let mb = 1024 * 1024;
        let mut c = Controller::default();
        // Quiet line, 20 ms: nothing is held back, however fast the download.
        for _ in 0..10 {
            c.step(Some(20), 10 * mb, 4 * mb, 25);
        }
        assert_eq!((c.down, c.up), (None, None));
        // The queue fills (round trip 90 ms): a quarter off the download, more off the upload.
        for _ in 0..3 {
            c.step(Some(90), 10 * mb, 4 * mb, 25);
        }
        assert_eq!(c.down, Some(10 * mb * 3 / 4));
        assert_eq!(c.up, Some(4 * mb * 3 / 5));
        // Still too slow to settle: cut again, from what flows now.
        for _ in 0..2 {
            c.step(Some(90), 7 * mb, 2 * mb, 25);
        }
        assert!(c.down.unwrap() < 10 * mb * 3 / 4);
        let held = c.down.unwrap();
        // Calm again and the limit is reached: it grows step by step.
        for _ in 0..12 {
            c.step(Some(21), held, c.up.unwrap(), 25);
        }
        assert!(c.down.unwrap() > held);
        // Nothing needs the line any more: everything is free.
        c.reset();
        assert_eq!((c.down, c.up), (None, None));
    }

    #[test]
    fn never_holds_below_the_floor_and_lets_go_eventually() {
        let mut c = Controller::default();
        for _ in 0..4 {
            c.step(Some(10), 0, 0, 25);
        }
        for _ in 0..20 {
            c.step(Some(200), 1000, 100, 25);
        }
        assert_eq!((c.down, c.up), (Some(FLOOR_DOWN), Some(FLOOR_UP)));
        // A long calm stretch at the limit: the limit grows until it is dropped altogether.
        let mut steps = 0;
        while c.down.is_some() && steps < 2000 {
            let (d, u) = (c.down.unwrap_or(0), c.up.unwrap_or(0));
            c.step(Some(10), d, u, 25);
            steps += 1;
        }
        assert_eq!(c.down, None, "after {steps} steps");
    }

    #[test]
    fn the_allowed_delay_depends_on_what_is_going_on() {
        let call = activities(&[audio("Discord.exe", true)], None);
        let video = activities(&[audio("stremio-shell-ng.exe", false)], None);
        assert_eq!(video[0].app, "Stremio");
        assert_eq!(delay_target(&call, false), Some(25));
        assert_eq!(delay_target(&video, false), Some(50));
        assert_eq!(delay_target(&[], true), Some(15));
        assert_eq!(delay_target(&[], false), None);
    }

    #[test]
    fn video_needs_rise_with_quality() {
        assert!(video_need(360) < video_need(720));
        assert!(video_need(1080) < video_need(2160));
        assert_eq!(video_need(0), VIDEO_NEED_UNKNOWN);
    }

    #[cfg(windows)]
    #[test]
    #[ignore]
    fn probe_this_pc() {
        println!("audio: {:?}", audio_in_use());
        println!("game: {:?}", fullscreen_game());
        println!("ping: {:?}", ping());
    }
}
