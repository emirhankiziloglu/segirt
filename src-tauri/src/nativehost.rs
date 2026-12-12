use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde_json::{json, Value};

pub const HOST_NAME: &str = "com.segirt.downloadmanager";
/// Unpacked / sideloaded extension (the manifest `key` pins this ID).
pub const CHROMIUM_ID: &str = "afjdfgobmpjmokondhhiekhkpnniidfa";
/// ID the Chrome Web Store assigns after the first upload. Empty until then; empty entries are skipped.
pub const CHROME_STORE_ID: &str = "";
/// ID Microsoft Edge Add-ons assigns after the first upload. Empty until then; empty entries are skipped.
pub const EDGE_STORE_ID: &str = "";
pub const FIREFOX_ID: &str = "segirt@segirt.app";

pub fn is_invocation(args: &[String]) -> bool {
    let manifest = format!("{HOST_NAME}.json");
    args.iter()
        .skip(1)
        .any(|a| a.starts_with("chrome-extension://"))
        || args.get(1).is_some_and(|a| a.ends_with(&manifest))
        || args.get(2).is_some_and(|a| a == FIREFOX_ID)
}

pub fn serve() {
    let message = read_message(&mut std::io::stdin().lock());
    let action = message
        .as_ref()
        .and_then(|m| m.get("action"))
        .and_then(Value::as_str)
        .unwrap_or("launch");
    let reply = match action {
        "launch" => json!({ "ok": launch() }),
        "token" => match read_token() {
            Some(token) => json!({ "ok": true, "token": token }),
            None => json!({ "ok": false, "error": "Segirt has not created its token yet; start Segirt once" }),
        },
        _ => json!({ "ok": false, "error": "unknown action" }),
    };
    let _ = write_message(&mut std::io::stdout().lock(), &reply);
}

/// The app's identifier, which names its data folder.
const APP_ID: &str = "com.segirt.downloadmanager";

/// The data folder the app uses, worked out without the app running: the
/// portable `data` folder, else the same place Tauri's `app_data_dir` gives.
fn data_dir() -> Option<PathBuf> {
    if let Some(dir) = crate::portable::data_dir() {
        return Some(dir);
    }
    #[cfg(windows)]
    {
        std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join(APP_ID))
    }
    #[cfg(target_os = "macos")]
    {
        std::env::var_os("HOME")
            .map(|h| PathBuf::from(h).join("Library/Application Support").join(APP_ID))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
            .map(|d| d.join(APP_ID))
    }
}

/// The bridge token, for the extension that started this host. The browser
/// starts the host only for the extensions in its manifest.
fn read_token() -> Option<String> {
    let t = std::fs::read_to_string(data_dir()?.join(crate::bridge::TOKEN_FILE)).ok()?;
    let t = t.trim().to_string();
    (!t.is_empty()).then_some(t)
}

fn read_message(input: &mut impl Read) -> Option<Value> {
    let mut len = [0u8; 4];
    input.read_exact(&mut len).ok()?;
    let len = u32::from_ne_bytes(len) as usize;
    if len > 1 << 20 {
        return None;
    }
    let mut buf = vec![0u8; len];
    input.read_exact(&mut buf).ok()?;
    serde_json::from_slice(&buf).ok()
}

fn write_message(output: &mut impl Write, value: &Value) -> std::io::Result<()> {
    let body = serde_json::to_vec(value)?;
    output.write_all(&(body.len() as u32).to_ne_bytes())?;
    output.write_all(&body)?;
    output.flush()
}

fn app_path() -> Option<PathBuf> {
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        return Some(PathBuf::from(appimage));
    }
    std::env::current_exe().ok()
}

fn host_path(_data_dir: &Path) -> Option<PathBuf> {
    // Packaged (MSIX) apps live in a protected WindowsApps folder that browsers cannot launch
    // from; they start the app through the App Execution Alias declared in the manifest.
    if crate::packaged::is_packaged() {
        if let Some(alias) = crate::packaged::host_alias() {
            return Some(alias);
        }
    }
    app_path()
}

fn launch() -> bool {
    let Some(exe) = app_path() else {
        return false;
    };
    let mut cmd = Command::new(&exe);
    cmd.arg("--minimized")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use std::os::windows::process::CommandExt;
        // CreateProcess inherits every inheritable handle, including the pipes
        // the browser gave this host. The app would keep them open and the
        // browser would wait for it, so stop them from being inherited first.
        for handle in [
            std::io::stdin().as_raw_handle(),
            std::io::stdout().as_raw_handle(),
            std::io::stderr().as_raw_handle(),
        ] {
            if !handle.is_null() {
                unsafe {
                    windows_sys::Win32::Foundation::SetHandleInformation(
                        handle as _,
                        windows_sys::Win32::Foundation::HANDLE_FLAG_INHERIT,
                        0,
                    );
                }
            }
        }
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB);
        if cmd.spawn().is_ok() {
            return true;
        }
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
        cmd.spawn().is_ok()
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
        cmd.spawn().is_ok()
    }
}

/// Extension IDs shipped by Segirt itself (unpacked, Chrome Web Store, Edge Add-ons), without empty entries.
fn bundled_ids(ids: &[&str]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for id in ids.iter().map(|i| i.trim()).filter(|i| !i.is_empty()) {
        if !out.iter().any(|o| o == id) {
            out.push(id.to_string());
        }
    }
    out
}

fn known_ids() -> Vec<String> {
    bundled_ids(&[CHROMIUM_ID, CHROME_STORE_ID, EDGE_STORE_ID])
}

/// `chrome-extension://<id>` (no trailing slash) for every bundled extension ID.
pub fn known_origins() -> Vec<String> {
    known_ids()
        .into_iter()
        .map(|id| format!("chrome-extension://{id}"))
        .collect()
}

fn chromium_origins(trusted: &[String]) -> Vec<String> {
    let mut out: Vec<String> = known_ids()
        .into_iter()
        .map(|id| format!("chrome-extension://{id}/"))
        .collect();
    for o in trusted {
        if let Some(id) = o.strip_prefix("chrome-extension://") {
            let id = id.trim_end_matches('/');
            if !id.is_empty() && id.chars().all(|c| c.is_ascii_lowercase()) {
                let origin = format!("chrome-extension://{id}/");
                if !out.contains(&origin) {
                    out.push(origin);
                }
            }
        }
    }
    out
}

fn manifests(exe: &Path, trusted: &[String]) -> (String, String) {
    let path = exe.to_string_lossy();
    let chromium = json!({
        "name": HOST_NAME,
        "description": "Starts Segirt for its browser extension",
        "path": path,
        "type": "stdio",
        "allowed_origins": chromium_origins(trusted),
    });
    let firefox = json!({
        "name": HOST_NAME,
        "description": "Starts Segirt for its browser extension",
        "path": path,
        "type": "stdio",
        "allowed_extensions": [FIREFOX_ID],
    });
    (
        serde_json::to_string_pretty(&chromium).unwrap_or_default(),
        serde_json::to_string_pretty(&firefox).unwrap_or_default(),
    )
}

fn write_if_changed(path: &Path, content: &str) -> bool {
    if std::fs::read_to_string(path).ok().as_deref() == Some(content) {
        return false;
    }
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    std::fs::write(path, content).is_ok()
}

pub fn sync(data_dir: &Path, trusted: &[String]) {
    if trusted.is_empty() {
        unregister(data_dir);
    } else {
        register(data_dir, trusted);
    }
}

#[cfg(windows)]
const VENDORS: [&str; 6] = [
    r"Google\Chrome",
    r"Chromium",
    r"Microsoft\Edge",
    r"BraveSoftware\Brave-Browser",
    r"Vivaldi",
    r"Mozilla",
];

#[cfg(unix)]
fn unix_manifest_paths() -> Vec<PathBuf> {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return Vec::new();
    };
    let file = format!("{HOST_NAME}.json");
    let (chromium, firefox): (Vec<PathBuf>, PathBuf) = if cfg!(target_os = "macos") {
        let support = home.join("Library/Application Support");
        (
            [
                "Google/Chrome",
                "Chromium",
                "Microsoft Edge",
                "BraveSoftware/Brave-Browser",
                "Vivaldi",
            ]
            .iter()
            .map(|d| support.join(d).join("NativeMessagingHosts"))
            .collect(),
            support.join("Mozilla/NativeMessagingHosts"),
        )
    } else {
        let config = home.join(".config");
        (
            [
                "google-chrome",
                "chromium",
                "microsoft-edge",
                "BraveSoftware/Brave-Browser",
                "vivaldi",
            ]
            .iter()
            .map(|d| config.join(d).join("NativeMessagingHosts"))
            .collect(),
            home.join(".mozilla/native-messaging-hosts"),
        )
    };
    chromium
        .into_iter()
        .chain(std::iter::once(firefox))
        .map(|d| d.join(&file))
        .collect()
}

pub fn unregister(data_dir: &Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        for vendor in VENDORS {
            let key = format!(r"HKCU\Software\{vendor}\NativeMessagingHosts\{HOST_NAME}");
            // The key is shared by every Segirt copy (installed, portable).
            // Remove it only when it points at this copy's own manifest, or a
            // portable copy would cut an installed Segirt off from the browser.
            if !reg_get(&key).is_some_and(|v| points_into(&v, data_dir)) {
                continue;
            }
            let _ = Command::new("reg")
                .args(["delete", &key, "/f"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(0x0800_0000)
                .status();
        }
        let _ = std::fs::remove_dir_all(data_dir.join("native-host"));
    }
    #[cfg(unix)]
    {
        let _ = data_dir;
        for path in unix_manifest_paths() {
            let _ = std::fs::remove_file(path);
        }
    }
}



pub fn register(data_dir: &Path, trusted: &[String]) {
    let Some(exe) = host_path(data_dir) else {
        return;
    };
    let (chromium, firefox) = manifests(&exe, trusted);
    let file = format!("{HOST_NAME}.json");
    #[cfg(windows)]
    {
        let base = data_dir.join("native-host");
        let chromium_file = base.join("chromium").join(&file);
        let firefox_file = base.join("firefox").join(&file);
        let changed =
            write_if_changed(&chromium_file, &chromium) | write_if_changed(&firefox_file, &firefox);
        let stamp = base.join("registered");
        // Another Segirt copy (portable, or a second install) may have taken
        // a shared key since, or something deleted one; only skip when every
        // browser's key still points here.
        let still_ours = VENDORS.iter().all(|vendor| {
            reg_get(&format!(r"HKCU\Software\{vendor}\NativeMessagingHosts\{HOST_NAME}"))
                .is_some_and(|v| points_into(&v, data_dir))
        });
        if !changed && stamp.is_file() && still_ours {
            return;
        }
        let mut ok = true;
        for vendor in [
            r"Google\Chrome",
            r"Chromium",
            r"Microsoft\Edge",
            r"BraveSoftware\Brave-Browser",
            r"Vivaldi",
        ] {
            ok &= reg_set(
                &format!(r"HKCU\Software\{vendor}\NativeMessagingHosts\{HOST_NAME}"),
                &chromium_file,
            );
        }
        ok &= reg_set(
            &format!(r"HKCU\Software\Mozilla\NativeMessagingHosts\{HOST_NAME}"),
            &firefox_file,
        );
        if ok {
            let _ = std::fs::write(stamp, b"");
        }
    }
    #[cfg(unix)]
    {
        let _ = data_dir;
        let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
            return;
        };
        let (chromium_dirs, firefox_dir): (Vec<PathBuf>, PathBuf) = if cfg!(target_os = "macos") {
            let support = home.join("Library/Application Support");
            (
                [
                    "Google/Chrome",
                    "Chromium",
                    "Microsoft Edge",
                    "BraveSoftware/Brave-Browser",
                    "Vivaldi",
                ]
                .iter()
                .map(|d| support.join(d))
                .collect(),
                support.join("Mozilla/NativeMessagingHosts"),
            )
        } else {
            let config = home.join(".config");
            (
                [
                    "google-chrome",
                    "chromium",
                    "microsoft-edge",
                    "BraveSoftware/Brave-Browser",
                    "vivaldi",
                ]
                .iter()
                .map(|d| config.join(d))
                .collect(),
                home.join(".mozilla/native-messaging-hosts"),
            )
        };
        for dir in chromium_dirs.into_iter().filter(|d| d.is_dir()) {
            write_if_changed(&dir.join("NativeMessagingHosts").join(&file), &chromium);
        }
        if firefox_dir.parent().is_some_and(Path::is_dir) {
            write_if_changed(&firefox_dir.join(&file), &firefox);
        }
    }
}

#[cfg(windows)]
fn reg_get(key: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let out = Command::new("reg")
        .args(["query", key, "/ve"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .find_map(|l| l.split_once("REG_SZ").map(|(_, v)| v.trim().to_string()))
}

/// Whether a registered manifest path lies inside `dir`.
#[cfg(windows)]
fn points_into(value: &str, dir: &Path) -> bool {
    let dir = dir.to_string_lossy().to_lowercase();
    let dir = dir.trim_end_matches('\\');
    let value = value.trim_matches('"').to_lowercase();
    !dir.is_empty() && value.starts_with(&format!("{dir}\\"))
}

#[cfg(windows)]
fn reg_set(key: &str, value: &Path) -> bool {
    use std::os::windows::process::CommandExt;
    Command::new("reg")
        .args(["add", key, "/ve", "/t", "REG_SZ", "/d"])
        .arg(value)
        .arg("/f")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn only_its_own_registration_counts_as_its_own() {
        let data = Path::new(r"C:\Users\x\Segirt Portable\data");
        assert!(points_into(
            r"C:\Users\x\Segirt Portable\data\native-host\chromium\com.segirt.downloadmanager.json",
            data
        ));
        assert!(points_into(
            r"c:\users\x\segirt portable\DATA\native-host\firefox\a.json",
            data
        ));
        assert!(!points_into(
            r"C:\Users\x\AppData\Roaming\com.segirt.downloadmanager\native-host\chromium\a.json",
            data
        ));
        // A sibling folder whose name starts the same is not inside.
        assert!(!points_into(r"C:\Users\x\Segirt Portable\data2\a.json", data));
    }

    #[test]
    fn detects_browser_invocations() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert!(is_invocation(&s(&[
            "mdm.exe",
            "chrome-extension://abc/",
            "--parent-window=1"
        ])));
        assert!(is_invocation(&s(&[
            "mdm",
            "/x/com.segirt.downloadmanager.json",
            FIREFOX_ID
        ])));
        assert!(!is_invocation(&s(&["mdm.exe", "--minimized"])));
        assert!(!is_invocation(&s(&["mdm.exe", "magnet:?xt=urn:btih:1"])));
    }


    #[test]
    fn frames_messages() {
        let mut buf = Vec::new();
        write_message(&mut buf, &json!({ "action": "launch" })).unwrap();
        let back = read_message(&mut buf.as_slice()).unwrap();
        assert_eq!(back["action"], "launch");
    }

    #[test]
    fn bundled_ids_skip_empty_and_duplicates() {
        assert_eq!(bundled_ids(&["abc", "", "  ", "abc", "def"]), vec!["abc", "def"]);
        assert!(bundled_ids(&["", ""]).is_empty());
        // Store IDs are still unset: only the unpacked ID is allowed.
        if CHROME_STORE_ID.is_empty() && EDGE_STORE_ID.is_empty() {
            assert_eq!(known_ids(), vec![CHROMIUM_ID.to_string()]);
        }
    }

    #[test]
    fn manifest_allows_every_known_origin() {
        let (chromium, _) = manifests(Path::new("segirt.exe"), &["chrome-extension://storeid/".into()]);
        let v: Value = serde_json::from_str(&chromium).unwrap();
        let origins: Vec<&str> = v["allowed_origins"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(Value::as_str)
            .collect();
        for id in known_ids() {
            assert!(origins.contains(&format!("chrome-extension://{id}/").as_str()));
        }
        assert!(origins.contains(&"chrome-extension://storeid/"));
        assert!(origins.iter().all(|o| o.starts_with("chrome-extension://") && o.ends_with('/')));
        assert!(!origins.contains(&"chrome-extension:///"));
    }

    #[test]
    fn allows_the_bundled_and_paired_extensions() {
        let o = chromium_origins(&[
            "chrome-extension://abcdefgh".into(),
            "moz-extension://xyz".into(),
            format!("chrome-extension://{CHROMIUM_ID}"),
        ]);
        assert_eq!(
            o,
            vec![
                format!("chrome-extension://{CHROMIUM_ID}/"),
                "chrome-extension://abcdefgh/".to_string()
            ]
        );
    }
}

