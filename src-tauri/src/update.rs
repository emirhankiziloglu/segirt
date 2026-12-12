//! Updates from Segirt's GitHub releases, installed from inside Segirt.
//!
//! The latest release is read from GitHub's API. When it is newer, the file
//! for this copy is downloaded: the setup for an installed Segirt, the
//! portable zip for a portable one. It must match the SHA-256 published next
//! to it (`<file>.sha256`), or it is not used. Then:
//!
//! - setup: Segirt closes (downloads stop and are saved), the setup runs
//!   silently over the same installation and the new Segirt starts;
//! - portable: the program files next to the exe are replaced (the `data`
//!   folder and `portable.txt` stay), the running exe is swapped by two
//!   renames, and the new one starts once this one has closed.
//!
//! A Microsoft Store copy is updated by the Store, and a build run from a
//! `target` folder is not replaced; both only report the newer version.
//!
//! Requests go through Segirt's own client, so the proxy, Tor and network
//! adapter settings apply to them as well.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use parking_lot::Mutex;
use serde::Serialize;

const REPO: &str = "emirhankiziloglu/segirt";
/// Test only: makes this copy act as an older version.
const AS_VERSION: &str = "SEGIRT_UPDATE_AS_VERSION";
/// Test only: another address for the GitHub API (a local test server).
const API: &str = "SEGIRT_UPDATE_API";

/// What the About page shows.
#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UpdateView {
    /// "idle", "checking", "downloading", "installing" or "error".
    pub status: &'static str,
    pub current: String,
    /// A newer version, when there is one.
    pub latest: Option<String>,
    /// Its release page.
    pub page: Option<String>,
    /// Share downloaded (0 to 1), while downloading.
    pub progress: Option<f64>,
    pub error: Option<String>,
    /// When it was last checked (ms since the Unix epoch).
    pub checked_at: Option<i64>,
    /// "setup", "portable", "store" (the Store updates it) or "manual"
    /// (a build Segirt does not replace).
    pub how: &'static str,
}

struct Found {
    version: String,
    page: String,
    /// This copy's file in the release: its name and address.
    file: Option<(String, String)>,
    /// The address of that file's `.sha256`.
    checksum: Option<String>,
}

struct Updater {
    view: UpdateView,
    found: Option<Found>,
}

static STATE: std::sync::LazyLock<Mutex<Updater>> = std::sync::LazyLock::new(|| {
    Mutex::new(Updater {
        view: UpdateView {
            status: "idle",
            current: current(),
            latest: None,
            page: None,
            progress: None,
            error: None,
            checked_at: None,
            how: how(kind().as_ref()),
        },
        found: None,
    })
});

/// An update being installed, until Segirt closes for it or it fails.
static BUSY: AtomicBool = AtomicBool::new(false);

pub fn view() -> UpdateView {
    STATE.lock().view.clone()
}

fn set(f: impl FnOnce(&mut UpdateView)) {
    f(&mut STATE.lock().view);
}

/// This copy's version (`SEGIRT_UPDATE_AS_VERSION` makes it act older, to test updating).
pub fn current() -> String {
    std::env::var(AS_VERSION).unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_string())
}

fn parse(v: &str) -> Option<(u64, u64, u64)> {
    let v = v.trim().trim_start_matches('v');
    let v = v.split(['-', '+']).next()?;
    let mut parts = v.split('.').map(|p| p.parse::<u64>().ok());
    Some((
        parts.next()??,
        parts.next().flatten().unwrap_or(0),
        parts.next().flatten().unwrap_or(0),
    ))
}

/// Whether `candidate` is a newer version than `than`.
pub fn newer(candidate: &str, than: &str) -> bool {
    matches!((parse(candidate), parse(than)), (Some(a), Some(b)) if a > b)
}

/// How this copy was installed.
#[derive(Clone, Debug, PartialEq)]
enum Kind {
    /// By the Inno Setup installer (its uninstaller sits next to the exe).
    Setup { exe: PathBuf },
    /// The portable zip (`portable.txt` next to the exe).
    Portable { dir: PathBuf, exe: PathBuf },
}

fn kind() -> Option<Kind> {
    if crate::packaged::is_packaged() {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    // A build run from its build folder is not replaced.
    if exe.components().any(|c| c.as_os_str() == "target") {
        return None;
    }
    if let Some(dir) = crate::portable::dir() {
        return Some(Kind::Portable { dir, exe });
    }
    let dir = exe.parent()?;
    dir.join("unins000.exe")
        .exists()
        .then_some(Kind::Setup { exe })
}

fn how(kind: Option<&Kind>) -> &'static str {
    match kind {
        Some(Kind::Setup { .. }) => "setup",
        Some(Kind::Portable { .. }) => "portable",
        None if crate::packaged::is_packaged() => "store",
        None => "manual",
    }
}

/// The release file a copy updates from (names made by scripts/build-windows.mjs).
fn file_name(kind: &Kind, version: &str) -> String {
    match kind {
        Kind::Setup { .. } => format!("Segirt-{version}-x64-Setup.exe"),
        Kind::Portable { .. } => format!("Segirt-{version}-x64-portable.zip"),
    }
}

fn api_base() -> String {
    std::env::var(API)
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| "https://api.github.com".into())
}

/// Asks GitHub for the latest release; `Ok(true)` when it is newer.
pub async fn check(client: &reqwest::Client) -> Result<bool, String> {
    set(|v| {
        v.status = "checking";
        v.error = None;
    });
    let result = latest(client).await;
    let mut st = STATE.lock();
    st.view.checked_at = Some(crate::util::now_ms());
    match result {
        Ok(found) => {
            st.view.status = "idle";
            st.view.latest = found.as_ref().map(|f| f.version.clone());
            st.view.page = found.as_ref().map(|f| f.page.clone());
            let newer = found.is_some();
            if let Some(f) = &found {
                tracing::info!("update: Segirt {} is out (this is {})", f.version, current());
            }
            st.found = found;
            Ok(newer)
        }
        Err(e) => {
            tracing::warn!("update check: {e}");
            st.view.status = "error";
            st.view.error = Some(e.clone());
            Err(e)
        }
    }
}

async fn latest(client: &reqwest::Client) -> Result<Option<Found>, String> {
    let response = client
        .get(format!("{}/repos/{REPO}/releases/latest", api_base()))
        .header("accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("GitHub: {e}"))?;
    // No release published yet: nothing newer.
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let release: serde_json::Value = response
        .error_for_status()
        .map_err(|e| format!("GitHub: {e}"))?
        .json()
        .await
        .map_err(|e| format!("GitHub: {e}"))?;
    let version = release["tag_name"]
        .as_str()
        .ok_or("GitHub: the release has no version")?
        .trim_start_matches('v')
        .to_string();
    if !newer(&version, &current()) {
        return Ok(None);
    }
    let assets = release["assets"].as_array().cloned().unwrap_or_default();
    let url_of = |name: &str| {
        assets
            .iter()
            .find(|a| a["name"].as_str() == Some(name))
            .and_then(|a| a["browser_download_url"].as_str())
            .map(str::to_string)
    };
    let file = kind()
        .map(|k| file_name(&k, &version))
        .and_then(|name| Some((name.clone(), url_of(&name)?)));
    let checksum = file
        .as_ref()
        .and_then(|(name, _)| url_of(&format!("{name}.sha256")));
    let page = release["html_url"].as_str().map_or_else(
        || format!("https://github.com/{REPO}/releases/latest"),
        str::to_string,
    );
    Ok(Some(Found {
        version,
        page,
        file,
        checksum,
    }))
}

/// What `install` leaves to do once Segirt has closed.
pub struct Installed {
    kind: Kind,
    setup: Option<PathBuf>,
}

/// Downloads the newer version, checks it and, for a portable copy, puts it
/// in place. On success Segirt must close; `relaunch` starts the new one.
pub async fn install(client: &reqwest::Client) -> Result<Installed, String> {
    // One at a time: a second click must not write the same files.
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err("an update is already being installed".into());
    }
    let result = install_inner(client).await;
    if let Err(e) = &result {
        BUSY.store(false, Ordering::SeqCst);
        tracing::warn!("update: {e}");
        set(|v| {
            v.status = "error";
            v.progress = None;
            v.error = Some(e.clone());
        });
    }
    result
}

async fn install_inner(client: &reqwest::Client) -> Result<Installed, String> {
    if STATE.lock().found.is_none() {
        check(client).await?;
    }
    let (version, file, checksum) = {
        let st = STATE.lock();
        let f = st.found.as_ref().ok_or("Segirt is up to date")?;
        (f.version.clone(), f.file.clone(), f.checksum.clone())
    };
    let kind = kind().ok_or(
        "this copy of Segirt cannot update itself; get the new version from the Microsoft Store or the release page",
    )?;
    let (name, url) =
        file.ok_or_else(|| format!("the {version} release has no {}", file_name(&kind, &version)))?;
    let checksum = checksum.ok_or_else(|| format!("the {version} release has no checksum for {name}"))?;

    set(|v| {
        v.status = "downloading";
        v.progress = Some(0.0);
        v.error = None;
    });
    let dir = download_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(&name);
    download(client, &url, &checksum, &path).await?;
    tracing::info!("update: {name} downloaded and checked");

    set(|v| {
        v.status = "installing";
        v.progress = None;
    });
    match &kind {
        Kind::Setup { .. } => Ok(Installed {
            kind,
            setup: Some(path),
        }),
        Kind::Portable { dir, exe } => {
            let (dir, exe, zip) = (dir.clone(), exe.clone(), path.clone());
            tokio::task::spawn_blocking(move || apply_portable(&dir, &exe, &zip))
                .await
                .map_err(|e| e.to_string())??;
            Ok(Installed { kind, setup: None })
        }
    }
}

fn download_dir() -> PathBuf {
    std::env::temp_dir().join("segirt-update")
}

/// Leftovers of the last update: the download, a portable exe's old copy and
/// an interrupted staging folder. Called at startup.
pub fn clean_up() {
    let _ = std::fs::remove_dir_all(download_dir());
    if let Ok(exe) = std::env::current_exe() {
        let _ = std::fs::remove_file(old_exe(&exe));
        let _ = std::fs::remove_file(exe.with_extension("new.exe"));
        if let Some(dir) = exe.parent() {
            let _ = std::fs::remove_dir_all(dir.join(STAGING));
        }
    }
}

fn old_exe(exe: &Path) -> PathBuf {
    exe.with_extension("old.exe")
}

async fn download(
    client: &reqwest::Client,
    url: &str,
    checksum_url: &str,
    path: &Path,
) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let expected = client
        .get(checksum_url)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let expected = expected
        .split_whitespace()
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("the release's checksum file is unreadable".into());
    }
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("download: {e}"))?;
    let total = response.content_length();
    let mut file = std::fs::File::create(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut got = 0u64;
    loop {
        let chunk = tokio::time::timeout(Duration::from_secs(30), response.chunk())
            .await
            .map_err(|_| "the download stalled".to_string())?
            .map_err(|e| format!("download: {e}"))?;
        let Some(chunk) = chunk else { break };
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        hasher.update(&chunk);
        got += chunk.len() as u64;
        if let Some(total) = total.filter(|t| *t > 0) {
            set(|v| v.progress = Some((got as f64 / total as f64).min(1.0)));
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    let actual = format!("{:x}", hasher.finalize());
    if actual != expected {
        let _ = std::fs::remove_file(path);
        return Err(format!(
            "the download does not match its checksum ({actual} ≠ {expected}); nothing was changed"
        ));
    }
    Ok(())
}

/// Folder next to a portable exe where the new files are unpacked first.
const STAGING: &str = ".segirt-update";

/// A portable copy: the zip is unpacked next to the exe, the program files
/// are copied over the old ones (never `data` or `portable.txt`), then the
/// exe is swapped.
fn apply_portable(dir: &Path, exe: &Path, zip_path: &Path) -> Result<(), String> {
    let staging = dir.join(STAGING);
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging).map_err(|e| e.to_string())?;
    let result = (|| {
        let file = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("the portable zip is damaged: {e}"))?;
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
            // Only names that stay inside the staging folder.
            let Some(rel) = entry.enclosed_name() else {
                return Err("the portable zip has an unsafe file name".to_string());
            };
            let out = staging.join(rel);
            if entry.is_dir() {
                std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
                continue;
            }
            if let Some(parent) = out.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut f = std::fs::File::create(&out).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut f).map_err(|e| e.to_string())?;
        }
        // The zip holds a `Segirt` folder (or the files directly).
        let root = if staging.join("Segirt").join("segirt.exe").is_file() {
            staging.join("Segirt")
        } else {
            staging.clone()
        };
        let new_exe = root.join("segirt.exe");
        if !new_exe.is_file() {
            return Err("the portable zip has no segirt.exe".to_string());
        }
        copy_program_files(&root, &root, dir)?;
        swap_exe(exe, &new_exe)
    })();
    let _ = std::fs::remove_dir_all(&staging);
    result
}

/// Copies everything under `from` into `to`, except the exe (swapped
/// separately), the user's data and the portable marker.
fn copy_program_files(root: &Path, from: &Path, to: &Path) -> Result<(), String> {
    for entry in std::fs::read_dir(from).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        let rel = path.strip_prefix(root).map_err(|e| e.to_string())?;
        let first = rel
            .components()
            .next()
            .map(|c| c.as_os_str().to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        if matches!(first.as_str(), "data" | "portable.txt" | "segirt.exe") {
            continue;
        }
        let target = to.join(rel);
        if path.is_dir() {
            std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
            copy_program_files(root, &path, to)?;
        } else {
            std::fs::copy(&path, &target)
                .map_err(|e| format!("could not write {}: {e}", target.display()))?;
        }
    }
    Ok(())
}

/// The new exe is written whole next to the running one first, then the
/// running one moves aside and the new one takes its name: two renames, so a
/// power cut never leaves a half-written exe under that name. (A running exe
/// can be renamed on Windows, not overwritten.)
fn swap_exe(exe: &Path, new: &Path) -> Result<(), String> {
    let old = old_exe(exe);
    let staged = exe.with_extension("new.exe");
    std::fs::copy(new, &staged)
        .and_then(|_| std::fs::OpenOptions::new().write(true).open(&staged)?.sync_all())
        .map_err(|e| {
            let _ = std::fs::remove_file(&staged);
            format!("could not write next to {}: {e}", exe.display())
        })?;
    let _ = std::fs::remove_file(&old);
    if let Err(e) = std::fs::rename(exe, &old) {
        let _ = std::fs::remove_file(&staged);
        return Err(format!("could not move {}: {e}", exe.display()));
    }
    if let Err(e) = std::fs::rename(&staged, exe) {
        let _ = std::fs::rename(&old, exe);
        let _ = std::fs::remove_file(&staged);
        return Err(format!("could not put the new version in place: {e}"));
    }
    Ok(())
}

/// Starts the new version once this process has ended; Segirt closes right
/// after calling this. The setup runs silently over the same installation.
pub fn relaunch(done: Installed) -> Result<(), String> {
    let script = match &done.kind {
        Kind::Setup { exe } => {
            let setup = done.setup.as_ref().ok_or("no setup to run")?;
            // An installation in Program Files was made for all users and
            // asks Windows for permission; one in the user's folder does not.
            let scope = if under_program_files(exe) {
                "/ALLUSERS"
            } else {
                "/CURRENTUSER"
            };
            format!(
                "{}; Start-Process -Wait -FilePath {} -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-','{scope}'; Start-Process -FilePath {}",
                wait_for_this(),
                ps_quote(setup),
                ps_quote(exe)
            )
        }
        Kind::Portable { exe, .. } => {
            format!("{}; Start-Process -FilePath {}", wait_for_this(), ps_quote(exe))
        }
    };
    let mut cmd = std::process::Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        &script,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window. (Not DETACHED_PROCESS too: PowerShell started
        // that way never runs. The child outlives Segirt anyway.)
        cmd.creation_flags(0x0800_0000);
    }
    // A test's "act older" must not reach the new version.
    cmd.env_remove(AS_VERSION)
        .env_remove(API)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// The new version could not be started: shown, and Update can be tried again.
pub fn relaunch_failed(e: &str) {
    tracing::warn!("update: could not start the new version: {e}");
    set(|v| {
        v.status = "error";
        v.progress = None;
        v.error = Some(format!("could not start the new version: {e}"));
    });
    BUSY.store(false, Ordering::SeqCst);
}

fn under_program_files(exe: &Path) -> bool {
    let exe = exe.to_string_lossy().to_lowercase();
    ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"]
        .iter()
        .filter_map(|v| std::env::var(v).ok())
        .any(|pf| !pf.is_empty() && exe.starts_with(&pf.to_lowercase()))
}

/// PowerShell: until this Segirt has ended (it saves the download list
/// first), at most five minutes; then a moment more.
fn wait_for_this() -> String {
    format!(
        "Wait-Process -Id {} -Timeout 300 -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 700",
        std::process::id()
    )
}

fn ps_quote(p: &Path) -> String {
    format!("'{}'", p.display().to_string().replace('\'', "''"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions() {
        assert!(newer("1.1.1", "1.1.0"));
        assert!(newer("v1.10.0", "1.9.9"));
        assert!(newer("2.0.0", "1.99.99"));
        assert!(!newer("1.1.0", "1.1.0"));
        assert!(!newer("1.0.9", "1.1.0"));
        assert!(!newer("garbage", "1.1.0"));
        assert_eq!(parse("1.2.0-beta.1"), Some((1, 2, 0)));
    }

    #[test]
    fn file_names_match_the_build_script() {
        let setup = Kind::Setup { exe: PathBuf::new() };
        let portable = Kind::Portable {
            dir: PathBuf::new(),
            exe: PathBuf::new(),
        };
        assert_eq!(file_name(&setup, "1.2.0"), "Segirt-1.2.0-x64-Setup.exe");
        assert_eq!(file_name(&portable, "1.2.0"), "Segirt-1.2.0-x64-portable.zip");
    }

    #[test]
    fn a_portable_update_keeps_the_data_and_swaps_the_exe() {
        let root = std::env::temp_dir().join(format!("segirt-update-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let app = root.join("app");
        std::fs::create_dir_all(app.join("data")).unwrap();
        std::fs::create_dir_all(app.join("lang")).unwrap();
        let exe = app.join("segirt.exe");
        std::fs::write(&exe, b"old exe").unwrap();
        std::fs::write(app.join("portable.txt"), b"mine").unwrap();
        std::fs::write(app.join("data").join("downloads.json"), b"[1]").unwrap();
        std::fs::write(app.join("lang").join("tr.ini"), b"old").unwrap();
        // The release zip, laid out like scripts/build-windows.mjs makes it.
        let zip_path = root.join("Segirt-9.9.9-x64-portable.zip");
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&zip_path).unwrap());
            let opts = zip::write::SimpleFileOptions::default();
            for (name, body) in [
                ("Segirt/segirt.exe", &b"new exe"[..]),
                ("Segirt/portable.txt", b"theirs"),
                ("Segirt/lang/tr.ini", b"new"),
                ("Segirt/browser-extension/manifest.json", b"{}"),
                ("Segirt/data/downloads.json", b"[]"),
            ] {
                z.start_file(name, opts).unwrap();
                z.write_all(body).unwrap();
            }
            z.finish().unwrap();
        }
        apply_portable(&app, &exe, &zip_path).unwrap();
        assert_eq!(std::fs::read(&exe).unwrap(), b"new exe");
        assert_eq!(std::fs::read(old_exe(&exe)).unwrap(), b"old exe");
        assert_eq!(std::fs::read(app.join("lang").join("tr.ini")).unwrap(), b"new");
        assert!(app.join("browser-extension").join("manifest.json").is_file());
        // The user's own files are untouched.
        assert_eq!(std::fs::read(app.join("portable.txt")).unwrap(), b"mine");
        assert_eq!(std::fs::read(app.join("data").join("downloads.json")).unwrap(), b"[1]");
        assert!(!app.join(STAGING).exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_zip_with_a_path_outside_is_refused() {
        let root = std::env::temp_dir().join(format!("segirt-update-evil-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let app = root.join("app");
        std::fs::create_dir_all(&app).unwrap();
        let exe = app.join("segirt.exe");
        std::fs::write(&exe, b"old exe").unwrap();
        let zip_path = root.join("evil.zip");
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&zip_path).unwrap());
            z.start_file("../evil.txt", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b"x").unwrap();
            z.finish().unwrap();
        }
        assert!(apply_portable(&app, &exe, &zip_path).is_err());
        assert!(!root.join("evil.txt").exists());
        assert_eq!(std::fs::read(&exe).unwrap(), b"old exe");
        let _ = std::fs::remove_dir_all(&root);
    }

    /// The hidden PowerShell that starts the new version really runs.
    #[cfg(windows)]
    #[test]
    fn hidden_powershell_runs() {
        use std::os::windows::process::CommandExt;
        let mark = std::env::temp_dir().join(format!("segirt-hidden-test-{}.txt", std::process::id()));
        let _ = std::fs::remove_file(&mark);
        let script = format!("Set-Content -Path {} -Value ok", ps_quote(&mark));
        std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(0x0800_0000)
            .spawn()
            .unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(20);
        while !mark.exists() && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(200));
        }
        assert!(mark.exists(), "the hidden PowerShell did not run");
        let _ = std::fs::remove_file(&mark);
    }
}
