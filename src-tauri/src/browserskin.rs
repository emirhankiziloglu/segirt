//! Which browser's look the download windows take: the browser that sent the download, or
//! Windows' default browser for downloads added in Segirt itself.

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Browsers the windows have a skin for.
pub const KNOWN: [&str; 6] = ["chrome", "edge", "firefox", "brave", "opera", "operagx"];

/// Keeps only the browser ids the UI knows; anything else means "no particular browser".
pub fn normalize(name: Option<&str>) -> Option<String> {
    let n = name?.trim().to_ascii_lowercase();
    KNOWN.contains(&n.as_str()).then_some(n)
}

/// Maps the ProgId Windows stores for the https handler to a browser id.
pub fn from_prog_id(prog_id: &str) -> Option<&'static str> {
    let p = prog_id.trim().to_ascii_lowercase();
    if p.starts_with("msedge") {
        Some("edge")
    } else if p.starts_with("chrome") {
        Some("chrome")
    } else if p.starts_with("firefox") {
        Some("firefox")
    } else if p.starts_with("brave") {
        Some("brave")
    } else if p.starts_with("operagx") {
        Some("operagx")
    } else if p.starts_with("opera") {
        Some("opera")
    } else {
        None
    }
}

static CACHE: Mutex<Option<(Instant, Option<&'static str>)>> = Mutex::new(None);

/// Windows' default browser, read at most once a minute.
pub fn default_browser() -> Option<&'static str> {
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, value)) = *cache {
        if at.elapsed() < Duration::from_secs(60) {
            return value;
        }
    }
    let value = read_default();
    *cache = Some((Instant::now(), value));
    value
}

#[cfg(windows)]
fn read_default() -> Option<&'static str> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
            "/v",
            "ProgId",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().find(|l| l.trim_start().starts_with("ProgId"))?;
    from_prog_id(line.split_whitespace().last()?)
}

#[cfg(not(windows))]
fn read_default() -> Option<&'static str> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_windows_browser_prog_ids() {
        assert_eq!(from_prog_id("ChromeHTML"), Some("chrome"));
        assert_eq!(from_prog_id("MSEdgeHTM"), Some("edge"));
        assert_eq!(from_prog_id("FirefoxURL-308046B0AF4A39CB"), Some("firefox"));
        assert_eq!(from_prog_id("BraveHTML"), Some("brave"));
        assert_eq!(from_prog_id("OperaGXStable"), Some("operagx"));
        assert_eq!(from_prog_id("OperaStable"), Some("opera"));
        assert_eq!(from_prog_id("VivaldiHTM.ABC"), None);
        assert_eq!(normalize(Some(" Edge ")), Some("edge".into()));
        assert_eq!(normalize(Some("netscape")), None);
    }
}
