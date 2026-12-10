use std::path::Path;
#[cfg(windows)]
use std::path::PathBuf;

pub fn smartscreen_status() -> &'static str {
    #[cfg(windows)]
    {
        let root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        if !root.join("System32").join("smartscreen.exe").is_file() {
            return "missing";
        }
        let policy = reg_value(
            r"HKLM\SOFTWARE\Policies\Microsoft\Windows\System",
            "EnableSmartScreen",
        );
        if policy.as_deref() == Some("0x0") {
            return "off";
        }
        let explorer = reg_value(
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer",
            "SmartScreenEnabled",
        );
        if explorer.is_some_and(|v| v.eq_ignore_ascii_case("off")) {
            return "off";
        }
        "on"
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("spctl").arg("--status").output();
        match out {
            Ok(o) if String::from_utf8_lossy(&o.stdout).contains("disabled") => "off",
            Ok(_) => "on",
            Err(_) => "missing",
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        "unsupported"
    }
}

#[cfg(windows)]
fn reg_value(key: &str, name: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("reg")
        .args(["query", key, "/v", name])
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .find(|l| l.trim_start().starts_with(name))
        .and_then(|l| l.split_whitespace().last().map(str::to_string))
}

/// Files that are not programs themselves but are a usual way to deliver one
/// past Windows' download warnings: disk images that mount on double-click,
/// Office files with macros, Excel add-ins, search and library shortcuts.
pub fn risky_to_open(path: &Path) -> bool {
    const RISKY: &[&str] = &[
        "iso", "img", "vhd", "vhdx", "docm", "dotm", "xlsm", "xltm", "xlam", "xll", "pptm",
        "potm", "ppam", "library-ms", "search-ms",
    ];
    is_program(path)
        || path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| RISKY.contains(&e.to_ascii_lowercase().as_str()))
}

pub fn is_program(path: &Path) -> bool {
    const PROGRAMS: &[&str] = &[
        "exe",
        "msi",
        "msix",
        "msixbundle",
        "appx",
        "appxbundle",
        "bat",
        "cmd",
        "com",
        "scr",
        "pif",
        "ps1",
        "vbs",
        "vbe",
        "js",
        "jse",
        "wsf",
        "hta",
        "cpl",
        "lnk",
        "reg",
        "jar",
        "appimage",
        "run",
        "sh",
        "deb",
        "rpm",
        "pkg",
        "dmg",
        "command",
        // Also run code or open something that does when double-clicked.
        "url",
        "website",
        "scf",
        "settingcontent-ms",
        "application",
        "appref-ms",
        "gadget",
        "msp",
        "mst",
        "msc",
        "chm",
        "hlp",
        "inf",
        "ins",
        "isp",
        "wsh",
        "wsc",
        "sct",
        "psm1",
        "psd1",
        "ps1xml",
        "ps2",
        "psc1",
        "jnlp",
        "diagcab",
    ];
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| PROGRAMS.iter().any(|p| p.eq_ignore_ascii_case(e)))
}

fn own_release(_url: &str) -> bool {
    // Segirt has no official release host yet, so every program gets the internet mark.
    false
}

pub fn mark_from_internet(path: &Path, url: &str, referrer: Option<&str>) -> bool {
    if !path.is_file() || own_release(url) {
        return false;
    }
    #[cfg(windows)]
    {
        let web = |u: &str| u.starts_with("http://") || u.starts_with("https://");
        let mut content = String::from("[ZoneTransfer]\r\nZoneId=3\r\n");
        if let Some(r) = referrer.filter(|r| web(r)) {
            content.push_str(&format!("ReferrerUrl={r}\r\n"));
        }
        if web(url) {
            content.push_str(&format!("HostUrl={url}\r\n"));
        }
        let mut ads = path.as_os_str().to_os_string();
        ads.push(":Zone.Identifier");
        match std::fs::write(PathBuf::from(ads), content) {
            Ok(()) => true,
            Err(e) => {
                tracing::warn!("could not mark {} as downloaded: {e}", path.display());
                false
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let _ = (url, referrer);
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let value = format!("0081;{stamp:x};Segirt;");
        std::process::Command::new("xattr")
            .args(["-w", "com.apple.quarantine", &value])
            .arg(path)
            .status()
            .is_ok_and(|s| s.success())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = (url, referrer);
        false
    }
}

#[cfg(all(windows, test))]
pub fn read_mark(path: &Path) -> Option<String> {
    let mut ads = path.as_os_str().to_os_string();
    ads.push(":Zone.Identifier");
    std::fs::read_to_string(PathBuf::from(ads)).ok()
}

pub fn access_denied(err: &anyhow::Error) -> bool {
    cfg!(windows)
        && err.chain().any(|cause| {
            cause
                .downcast_ref::<std::io::Error>()
                .is_some_and(|io| io.raw_os_error() == Some(5))
        })
}

pub fn antivirus_error(err: &anyhow::Error) -> Option<&'static str> {
    for cause in err.chain() {
        if let Some(io) = cause.downcast_ref::<std::io::Error>() {
            match io.raw_os_error() {
                Some(225) | Some(226) => {
                    return Some("blocked by your antivirus: it found a threat in this file")
                }
                _ => {}
            }
        }
    }
    let text = format!("{err:#}").to_lowercase();
    if text.contains("contains a virus") || text.contains("potentially unwanted software") {
        return Some("blocked by your antivirus: it found a threat in this file");
    }
    if text.contains("removed right after it was downloaded") {
        return Some(
            "the file was removed right after it was downloaded, most likely by your antivirus",
        );
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_release_is_marked() {
        assert!(!own_release(
            "https://github.com/segirt/segirt/releases/download/v1.0.3/Segirt_1.0.3_aarch64.dmg"
        ));
        assert!(!own_release(
            "https://github.com/someone/else/releases/download/v1/app.dmg"
        ));
        assert!(!own_release(
            "https://example.com/?u=https://github.com/segirt/segirt/releases/download/x"
        ));
    }

    #[cfg(windows)]
    #[test]
    fn marks_files_as_downloaded_from_the_internet() {
        let dir = std::env::temp_dir().join(format!("mdm-motw-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("setup.exe");
        std::fs::write(&file, b"not really an exe").unwrap();
        mark_from_internet(
            &file,
            "https://example.org/setup.exe",
            Some("https://example.org/"),
        );
        let mark = read_mark(&file).expect("Zone.Identifier stream");
        assert!(mark.contains("ZoneId=3"));
        assert!(mark.contains("HostUrl=https://example.org/setup.exe"));
        assert!(mark.contains("ReferrerUrl=https://example.org/"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn recognizes_programs() {
        assert!(is_program(Path::new("C:/x/setup.EXE")));
        assert!(is_program(Path::new("/tmp/app.AppImage")));
        assert!(!is_program(Path::new("C:/x/report.pdf")));
        assert!(!is_program(Path::new("C:/x/folder")));
        assert!(is_program(Path::new("C:/x/help.chm")));
        assert!(is_program(Path::new("C:/x/shortcut.URL")));
        assert!(!is_program(Path::new("C:/x/ubuntu.iso")));
        assert!(risky_to_open(Path::new("C:/x/ubuntu.iso")));
        assert!(risky_to_open(Path::new("C:/x/invoice.docm")));
        assert!(risky_to_open(Path::new("C:/x/setup.exe")));
        assert!(!risky_to_open(Path::new("C:/x/report.pdf")));
    }

    #[test]
    fn recognizes_antivirus_errors() {
        let blocked =
            anyhow::Error::new(std::io::Error::from_raw_os_error(225)).context("write failed");
        assert!(antivirus_error(&blocked).is_some());
        let other = anyhow::anyhow!("HTTP 404");
        assert!(antivirus_error(&other).is_none());
        let denied =
            anyhow::Error::new(std::io::Error::from_raw_os_error(5)).context("write failed");
        assert!(antivirus_error(&denied).is_none());
        assert_eq!(access_denied(&denied), cfg!(windows));
    }

    #[test]
    fn reports_smartscreen_status() {
        let status = smartscreen_status();
        eprintln!("SmartScreen: {status}");
        assert!(["on", "off", "missing", "unsupported"].contains(&status));
    }
}
