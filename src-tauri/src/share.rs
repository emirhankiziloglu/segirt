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
//! What the line can carry is learned from the network card's own counters: the highest total
//! download rate seen. Other programs' traffic is that total minus Segirt's own.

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
    "obs64", "mstsc", "vmconnect", "netflix", "wwahost",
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

/// The download limit that leaves room for `activities`, bytes per second; None = no limit needed.
///
/// `capacity` is the line's learned top rate. The activities get what they need plus a fifth; a
/// call also keeps a fifth of the line free, because a full queue in the router delays voice even
/// when there is bandwidth to spare. Downloads always keep a tenth of the line.
pub fn share_limit(capacity: u64, activities: &[Activity]) -> Option<u64> {
    if capacity == 0 || activities.is_empty() {
        return None;
    }
    let need: u64 = activities.iter().map(|a| a.need).sum();
    let mut limit = (capacity * 9 / 10).saturating_sub(need + need / 5);
    if activities.iter().any(|a| a.kind == "call") {
        limit = limit.min(capacity * 4 / 5);
    }
    Some(limit.max(capacity / 10).max(64 * KIB))
}

/// The limit while a game runs and the user chose "slow down": little enough to keep the game's
/// ping steady on most lines.
pub fn game_limit(capacity: u64) -> u64 {
    if capacity == 0 {
        512 * KIB
    } else {
        (capacity / 4).max(128 * KIB)
    }
}

/// Learns the line's top rate from a measured total rate: it only rises (a slower moment says
/// nothing about the line), apart from a slow decay so a new, slower network is learned in time.
pub fn learn_capacity(known: u64, measured: u64, elapsed_secs: u64) -> u64 {
    let decayed = known.saturating_sub(known / 100_000 * elapsed_secs.min(3600));
    decayed.max(measured)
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
    /// The adapters' received-bytes counter at the last tick.
    pub last_rx: Option<(std::time::Instant, u64)>,
    /// The last few total download rates, bytes per second.
    pub rates: std::collections::VecDeque<u64>,
    /// The line's learned top rate, bytes per second.
    pub capacity: u64,
    /// What other programs receive now, bytes per second.
    pub others: u64,
    pub audio: Vec<AudioUse>,
    pub video: Option<(BrowserVideo, std::time::Instant)>,
    pub activities: Vec<Activity>,
    pub game: Option<Game>,
    /// The current limit for downloads, bytes per second.
    pub limit: Option<u64>,
}

/// What the status bar shows about sharing.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub limit: Option<u64>,
    pub capacity: u64,
    pub others: u64,
    pub activities: Vec<Activity>,
    /// The running game's name, and what the user chose for it ("pause", "slow", "keep", "" = not yet).
    pub game: Option<(String, String)>,
}

impl State {
    pub fn view(&self) -> View {
        View {
            limit: self.limit,
            capacity: self.capacity,
            others: self.others,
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

/// Bytes received so far by all physical network adapters that are up.
#[cfg(windows)]
pub fn received_bytes() -> Option<u64> {
    use windows_sys::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
    use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    // SAFETY: the table is allocated by GetIfTable2 and freed with FreeMibTable.
    unsafe {
        let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        if GetIfTable2(&mut table) != 0 || table.is_null() {
            return None;
        }
        let n = (*table).NumEntries as usize;
        let rows = std::slice::from_raw_parts((*table).Table.as_ptr(), n);
        let total = rows
            .iter()
            // HardwareInterface is the first bit of the flags: skips loopback, VPN and virtual adapters.
            .filter(|r| r.OperStatus == IfOperStatusUp && r.InterfaceAndOperStatusFlags._bitfield & 1 == 1)
            .map(|r| r.InOctets)
            .sum();
        FreeMibTable(table as *const _);
        Some(total)
    }
}

#[cfg(not(windows))]
pub fn received_bytes() -> Option<u64> {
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
    fn leaves_just_enough() {
        let mbps = |m: u64| m * 1_000_000 / 8;
        let line = mbps(100);
        // Nothing going on: no limit.
        assert_eq!(share_limit(line, &[]), None);
        // A 1080p video on a 100 Mbps line: downloads keep about 83 Mbps.
        let video = activities(&[], Some(&BrowserVideo { height: 1080, site: "YouTube".into() }));
        let l = share_limit(line, &video).unwrap();
        assert!(l > mbps(82) && l < mbps(84), "{l}");
        // A call keeps a fifth of the line free for steady voice.
        let call = activities(&[audio("Discord.exe", true)], None);
        assert_eq!(share_limit(line, &call), Some(line * 4 / 5));
        // A slow line with 4K video: downloads still get a tenth.
        let uhd = activities(&[], Some(&BrowserVideo { height: 2160, site: "YouTube".into() }));
        assert_eq!(share_limit(mbps(20), &uhd), Some(mbps(20) / 10));
        // Unknown line: no guess.
        assert_eq!(share_limit(0, &call), None);
    }

    #[test]
    fn learns_the_line_upwards_with_a_slow_decay() {
        assert_eq!(learn_capacity(0, 500, 1), 500);
        assert_eq!(learn_capacity(10_000_000, 2_000_000, 1), 9_999_900);
        assert_eq!(learn_capacity(10_000_000, 12_000_000, 1), 12_000_000);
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
        println!("received: {:?}", received_bytes());
    }
}
