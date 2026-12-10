use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use percent_encoding::percent_decode_str;

use crate::model::Category;

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

const RESERVED_WINDOWS_NAMES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub fn sanitize_filename(name: &str) -> String {
    let replaced: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .filter(|c| !is_spoofing_char(*c))
        .collect();
    let replaced = collapse_spaces(&replaced);
    let trimmed = replaced.trim().trim_end_matches(['.', ' ']).to_string();
    let mut out = if is_reserved_name(&trimmed) {
        format!("_{trimmed}")
    } else {
        trimmed
    };
    if out.chars().count() > 200 {
        let (stem, ext) = split_ext(&out);
        let keep: String = stem
            .chars()
            .take(200 - ext.chars().count().min(40))
            .collect();
        out = format!("{keep}{ext}");
    }
    if out.is_empty() {
        "download".into()
    } else {
        out
    }
}

/// `CON`, `nul.txt`, `COM1.tar.gz`…: names Windows maps to devices.
pub fn is_reserved_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    RESERVED_WINDOWS_NAMES.contains(&stem.as_str())
}

/// Whether `path` is a symlink, junction or other reparse point, without following it.
pub fn is_link(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return false;
    };
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return true;
        }
    }
    false
}

pub(crate) fn is_spoofing_char(c: char) -> bool {
    matches!(
        c,
        '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2069}'
            | '\u{061C}'
            | '\u{FEFF}'
    )
}

fn collapse_spaces(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut last_space = false;
    for c in s.chars() {
        let space = c.is_whitespace();
        if !(space && last_space) {
            out.push(if space { ' ' } else { c });
        }
        last_space = space;
    }
    out
}

pub fn split_ext(name: &str) -> (String, String) {
    match name.rfind('.') {
        Some(idx) if idx > 0 && idx < name.len() - 1 => {
            (name[..idx].to_string(), name[idx..].to_string())
        }
        _ => (name.to_string(), String::new()),
    }
}

pub fn extension(name: &str) -> String {
    split_ext(name)
        .1
        .trim_start_matches('.')
        .to_ascii_lowercase()
}

/// Joins a relative path that came from outside (a torrent's file list, a
/// server) onto `base`, refusing anything that could leave `base`: absolute
/// paths, drive prefixes, `..`, or an empty result.
pub fn child_path(base: &Path, rel: &str) -> Option<PathBuf> {
    let mut out = base.to_path_buf();
    let mut any = false;
    for part in rel.split(['/', '\\']) {
        match part {
            "" | "." => continue,
            ".." => return None,
            p if p.contains(':') => return None,
            p => {
                out.push(p);
                any = true;
            }
        }
    }
    any.then_some(out)
}

/// The files a torrent record owns on disk, and its own folder when the
/// torrent has one (multi-file torrents get `dir/<name>`; single-file
/// torrents write straight into the download folder and own no folder).
pub fn torrent_paths(
    dir: &str,
    name: &str,
    files: &[crate::model::TorrentFile],
) -> (Vec<PathBuf>, Option<PathBuf>) {
    let dir = PathBuf::from(dir);
    if dir.as_os_str().is_empty() {
        return (Vec::new(), None);
    }
    let paths: Vec<PathBuf> = files
        .iter()
        .filter_map(|f| child_path(&dir, &f.name))
        .collect();
    let own_folder = !files.is_empty()
        && !files.iter().any(|f| f.name == name)
        && dir
            .file_name()
            .map(|n| n.to_string_lossy() == sanitize_filename(name))
            .unwrap_or(false);
    (paths, own_folder.then_some(dir))
}

/// Removes `dir` and the folders under it, bottom up, but only those that
/// are empty. Files are never touched.
pub fn remove_empty_dirs(dir: &Path) {
    let Ok(read) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in read.flatten() {
        let is_dir = entry
            .file_type()
            .map(|t| t.is_dir() && !t.is_symlink())
            .unwrap_or(false);
        if is_dir {
            remove_empty_dirs(&entry.path());
        }
    }
    let _ = std::fs::remove_dir(dir);
}

/// Picks the name a finished `.part` moves to and claims it on disk with an
/// empty file made by `create_new`, so a file that appears between the check
/// and the rename (another download, the user) is never replaced. The rename
/// then replaces only this empty placeholder.
pub fn claim_final(final_path: &Path) -> io::Result<PathBuf> {
    let dir = final_path.parent().unwrap_or(Path::new("."));
    let name = final_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let (stem, ext) = split_ext(&name);
    for i in 0..10_000 {
        let candidate = if i == 0 {
            final_path.to_path_buf()
        } else {
            let p = dir.join(format!("{stem} ({i}){ext}"));
            if part_path(&p).exists() {
                continue;
            }
            p
        };
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(_) => return Ok(candidate),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free file name left",
    ))
}

pub fn part_path(path: &Path) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".part");
    PathBuf::from(s)
}

pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let (stem, ext) = split_ext(name);
    for i in 0..10_000 {
        let candidate = if i == 0 {
            name.to_string()
        } else {
            format!("{stem} ({i}){ext}")
        };
        let p = dir.join(&candidate);
        if !p.exists() && !part_path(&p).exists() {
            return p;
        }
    }
    dir.join(format!("{stem} ({}){ext}", now_ms()))
}

static CATEGORY_OVERRIDES: parking_lot::RwLock<Vec<(Category, Vec<String>)>> =
    parking_lot::RwLock::new(Vec::new());

/// Built-in category key, as stored in settings: "video", "documents" and so on.
pub fn category_from_key(key: &str) -> Option<Category> {
    serde_json::from_value(serde_json::Value::String(key.to_string())).ok()
}

/// Replaces the extension list of built-in categories. A category with an override
/// uses only the listed extensions; the rest of its defaults go to Other.
pub fn set_category_overrides(map: &std::collections::BTreeMap<String, Vec<String>>) {
    let list = map
        .iter()
        .filter_map(|(k, v)| category_from_key(k).map(|c| (c, v.clone())))
        .collect();
    *CATEGORY_OVERRIDES.write() = list;
}

pub fn category_for(name: &str) -> Category {
    category_with(&extension(name), &CATEGORY_OVERRIDES.read())
}

fn category_with(ext: &str, overrides: &[(Category, Vec<String>)]) -> Category {
    if let Some((c, _)) = overrides.iter().find(|(_, v)| v.iter().any(|e| e == ext)) {
        return *c;
    }
    let base = default_category(ext);
    if overrides.iter().any(|(c, _)| *c == base) {
        return Category::Other;
    }
    base
}

fn default_category(ext: &str) -> Category {
    match ext {
        "mp4" | "mkv" | "avi" | "mov" | "webm" | "flv" | "wmv" | "m4v" | "ts" | "3gp" | "mpg"
        | "mpeg" => Category::Video,
        "mp3" | "flac" | "wav" | "aac" | "m4a" | "ogg" | "opus" | "wma" | "alac" => Category::Music,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "epub" | "odt"
        | "ods" | "rtf" | "csv" | "md" => Category::Documents,
        "zip" | "rar" | "7z" | "tar" | "gz" | "xz" | "bz2" | "zst" | "iso" | "dmg" | "img"
        | "tgz" => Category::Archives,
        "exe" | "msi" | "apk" | "deb" | "rpm" | "appimage" | "pkg" | "msix" | "flatpak" => {
            Category::Programs
        }
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "heic" | "avif" => {
            Category::Images
        }
        _ => Category::Other,
    }
}

pub fn filename_from_disposition(value: &str) -> Option<String> {
    let parts: Vec<&str> = value.split(';').map(str::trim).collect();
    for part in &parts {
        if let Some(rest) = strip_prefix_ci(part, "filename*=") {
            let rest = rest.trim_matches('"');
            let encoded = rest.splitn(3, '\'').nth(2).unwrap_or(rest);
            let decoded = percent_decode_str(encoded).decode_utf8_lossy().into_owned();
            if !decoded.is_empty() {
                return Some(decoded);
            }
        }
    }
    for part in &parts {
        if let Some(rest) = strip_prefix_ci(part, "filename=") {
            let name = rest.trim_matches('"').trim();
            if !name.is_empty() {
                return Some(percent_decode_str(name).decode_utf8_lossy().into_owned());
            }
        }
    }
    None
}

/// `downloads.json` → `downloads.json.bak`: the version before the last save.
/// Compares two secrets in constant time (no early exit that would tell an
/// attacker how much of a guess was right).
pub fn same_secret(a: &str, b: &str) -> bool {
    use sha2::{Digest, Sha256};
    let (x, y) = (Sha256::digest(a.as_bytes()), Sha256::digest(b.as_bytes()));
    x.iter()
        .zip(y.iter())
        .fold(0u8, |acc, (p, q)| acc | (p ^ q))
        == 0
}

pub fn backup_path(path: &Path) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".bak");
    PathBuf::from(s)
}

/// Saves `bytes` so that a crash or power cut leaves a whole file behind:
/// the data goes to a temp file of its own (two saves never share one), is
/// flushed to disk, the current file becomes `.bak`, and the temp file takes
/// its place.
pub fn write_durable(path: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::io::Write;
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(
        ".{}-{}.tmp",
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    let tmp = PathBuf::from(tmp);
    let written = (|| {
        let mut f = File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()
    })();
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    let bak = backup_path(path);
    let had_old = std::fs::rename(path, &bak).is_ok();
    if let Err(e) = std::fs::rename(&tmp, path) {
        if had_old {
            let _ = std::fs::rename(&bak, path);
        }
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

/// Reads a file, retrying for a moment while another program (an antivirus,
/// a backup tool) holds it. `Ok(None)` means it does not exist.
fn read_patiently(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let mut tries = 0;
    loop {
        match std::fs::read(path) {
            Ok(b) => return Ok(Some(b)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) if tries >= 10 => return Err(e),
            Err(_) => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
        }
    }
}

fn keep_broken(path: &Path, why: &str) {
    let mut keep = path.as_os_str().to_owned();
    keep.push(format!(".broken-{}", now_ms() / 1000));
    let kept = std::fs::copy(path, &keep).is_ok();
    tracing::warn!(
        "could not read {} ({why}); {}",
        path.display(),
        if kept {
            format!("a copy was kept as {}", Path::new(&keep).display())
        } else {
            "no copy could be kept".to_string()
        }
    );
}

/// Reads a JSON file. A broken one is copied aside as `.broken-<time>`, and
/// the `.bak` that `write_durable` leaves is used when the file is missing,
/// unreadable or broken.
pub fn read_json_recover<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    for p in [path.to_path_buf(), backup_path(path)] {
        match read_patiently(&p) {
            Ok(None) => continue,
            Err(e) => tracing::warn!("could not read {}: {e}", p.display()),
            Ok(Some(bytes)) => match serde_json::from_slice::<T>(&bytes) {
                Ok(v) => {
                    if p != path {
                        tracing::warn!("{} was missing or broken; using {}", path.display(), p.display());
                    }
                    return Some(v);
                }
                Err(e) => keep_broken(&p, &e.to_string()),
            },
        }
    }
    None
}

/// Reads a JSON list item by item: one entry that no longer parses (a newer
/// version wrote it, a bit flipped) is dropped instead of the whole list.
/// Falls back to the `.bak` when the file itself is missing or broken.
pub fn read_json_list<T: serde::de::DeserializeOwned>(path: &Path) -> Option<Vec<T>> {
    for p in [path.to_path_buf(), backup_path(path)] {
        let bytes = match read_patiently(&p) {
            Ok(Some(b)) => b,
            Ok(None) => continue,
            Err(e) => {
                tracing::warn!("could not read {}: {e}", p.display());
                continue;
            }
        };
        let items = match serde_json::from_slice::<Vec<serde_json::Value>>(&bytes) {
            Ok(items) => items,
            Err(e) => {
                keep_broken(&p, &e.to_string());
                continue;
            }
        };
        let total = items.len();
        let list: Vec<T> = items
            .into_iter()
            .filter_map(|v| match serde_json::from_value::<T>(v) {
                Ok(t) => Some(t),
                Err(e) => {
                    tracing::warn!("skipping an entry of {} that could not be read: {e}", p.display());
                    None
                }
            })
            .collect();
        if list.len() < total {
            keep_broken(&p, &format!("{} of {total} entries could not be read", total - list.len()));
        }
        if p != path {
            tracing::warn!("{} was missing or broken; using {}", path.display(), p.display());
        }
        return Some(list);
    }
    None
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    match (s.get(..prefix.len()), s.get(prefix.len()..)) {
        (Some(head), Some(rest)) if head.eq_ignore_ascii_case(prefix) => Some(rest),
        _ => None,
    }
}

pub fn filename_from_url(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    let segment = parsed.path_segments()?.rev().find(|s| !s.is_empty())?;
    let decoded = percent_decode_str(segment).decode_utf8_lossy().into_owned();
    if decoded.is_empty() {
        None
    } else {
        Some(decoded)
    }
}

#[cfg(unix)]
pub fn write_all_at(file: &File, buf: &[u8], offset: u64) -> io::Result<()> {
    use std::os::unix::fs::FileExt;
    file.write_all_at(buf, offset)
}

#[cfg(windows)]
pub fn write_all_at(file: &File, mut buf: &[u8], mut offset: u64) -> io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buf.is_empty() {
        let n = file.seek_write(buf, offset)?;
        if n == 0 {
            return Err(io::ErrorKind::WriteZero.into());
        }
        buf = &buf[n..];
        offset += n as u64;
    }
    Ok(())
}

#[cfg(windows)]
pub fn make_sparse(file: &File) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::Ioctl::FSCTL_SET_SPARSE;
    use windows_sys::Win32::System::IO::DeviceIoControl;
    let mut returned = 0u32;
    unsafe {
        DeviceIoControl(
            file.as_raw_handle() as _,
            FSCTL_SET_SPARSE,
            std::ptr::null(),
            0,
            std::ptr::null_mut(),
            0,
            &mut returned,
            std::ptr::null_mut(),
        );
    }
}

pub fn which(name: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if cfg!(target_os = "macos") {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
    }
    dirs.into_iter().map(|d| d.join(&exe)).find(|p| p.is_file())
}

pub fn reddit_video_url(url: &str) -> String {
    let Ok(u) = url::Url::parse(url) else {
        return url.to_string();
    };
    if u.host_str() != Some("v.redd.it") {
        return url.to_string();
    }
    let parts: Vec<&str> = u.path().split('/').filter(|p| !p.is_empty()).collect();
    match parts.as_slice() {
        [id] if id.chars().all(|c| c.is_ascii_alphanumeric()) => {
            format!("https://v.redd.it/{id}/HLSPlaylist.m3u8")
        }
        _ => url.to_string(),
    }
}

pub fn media_title(title: Option<&str>, url: &str) -> Option<String> {
    let squash = |s: &str| {
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .collect::<String>()
            .to_lowercase()
    };
    let site = url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .map(|h| {
            let labels: Vec<&str> = h.split('.').collect();
            let n = labels.len();
            if n >= 2 {
                labels[n - 2].to_string()
            } else {
                h
            }
        })
        .map(|s| squash(&s))
        .unwrap_or_default();
    let mut t = title?.trim().to_string();
    if t.starts_with('(') {
        if let Some(end) = t.find(')') {
            if t[1..end].chars().all(|c| c.is_ascii_digit() || c == '+') {
                t = t[end + 1..].trim_start().to_string();
            }
        }
    }
    for sep in [" - ", " | ", " • ", " · ", " – ", " — "] {
        if let Some(idx) = t.rfind(sep) {
            let suffix = squash(&t[idx + sep.len()..]);
            if !site.is_empty() && suffix.contains(&site) {
                t = t[..idx].trim().to_string();
                break;
            }
        }
    }
    let flat = squash(&t);
    if flat.is_empty() || flat == site || (!site.is_empty() && flat == format!("{site}com")) {
        return None;
    }
    Some(t)
}

pub fn is_sha256_hex(s: &str) -> bool {
    s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn same_dir(a: &str, b: &str) -> bool {
    let norm = |p: &str| {
        p.trim()
            .trim_end_matches(['/', '\\'])
            .replace('\\', "/")
            .to_lowercase()
    };
    norm(a) == norm(b)
}

pub fn web_link(url: &str) -> bool {
    url::Url::parse(url.trim()).is_ok_and(|u| matches!(u.scheme(), "http" | "https"))
}

/// A thumbnail the UI may load: a web or inline image, never an address on
/// the local network (a page could otherwise make Segirt's window send
/// requests to the router or NAS just by naming them as its picture).
pub fn public_image(url: Option<&str>) -> Option<String> {
    let u = url?.trim();
    let lower = u.to_ascii_lowercase();
    let web = lower.starts_with("https://") || lower.starts_with("http://");
    ((web && !private_network_link(u)) || lower.starts_with("data:image/")).then(|| u.to_string())
}

/// `private_network_link`, plus a name that only looks public: a domain whose
/// DNS answer is a local address (`router.evil.example` → 192.168.1.1). Used
/// for links that arrive without the user typing them. A DNS failure does not
/// block; the download then fails on its own. With `lookup` false (Tor or a
/// proxy: the name is resolved over there, and a local DNS query would leak
/// it) only the address itself is checked.
pub async fn resolves_private(url: &str, lookup: bool) -> bool {
    if private_network_link(url) {
        return true;
    }
    if !lookup {
        return false;
    }
    let Ok(u) = url::Url::parse(url.trim()) else {
        return false;
    };
    let Some(url::Host::Domain(host)) = u.host() else {
        return false;
    };
    let port = u.port_or_known_default().unwrap_or(443);
    let lookup = tokio::net::lookup_host((host.to_string(), port));
    match tokio::time::timeout(std::time::Duration::from_secs(3), lookup).await {
        Ok(Ok(addrs)) => addrs.into_iter().any(|a| private_ip(a.ip())),
        _ => false,
    }
}

/// Loopback, private (RFC 1918 / ULA), link-local or unspecified.
pub fn private_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified()
        }
        std::net::IpAddr::V6(v6) => {
            let seg = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || (seg & 0xfe00) == 0xfc00
                || (seg & 0xffc0) == 0xfe80
                || v6
                    .to_ipv4_mapped()
                    .is_some_and(|v4| v4.is_private() || v4.is_loopback() || v4.is_link_local())
        }
    }
}

pub fn private_network_link(url: &str) -> bool {
    let Ok(u) = url::Url::parse(url.trim()) else {
        return false;
    };
    match u.host() {
        Some(url::Host::Ipv4(ip)) => {
            ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_unspecified()
        }
        Some(url::Host::Ipv6(ip)) => {
            let seg = ip.segments()[0];
            ip.is_loopback()
                || ip.is_unspecified()
                || (seg & 0xfe00) == 0xfc00
                || (seg & 0xffc0) == 0xfe80
                || ip
                    .to_ipv4_mapped()
                    .is_some_and(|v4| v4.is_private() || v4.is_loopback() || v4.is_link_local())
        }
        Some(url::Host::Domain(d)) => {
            let d = d.trim_end_matches('.').to_ascii_lowercase();
            d == "localhost"
                || d.ends_with(".localhost")
                || d.ends_with(".local")
                || d.ends_with(".lan")
                || d.ends_with(".home.arpa")
                || d.ends_with(".internal")
                || !d.contains('.')
        }
        None => false,
    }
}

pub fn insecure_link(url: &str) -> bool {
    url.trim()
        .get(..7)
        .is_some_and(|p| p.eq_ignore_ascii_case("http://"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mdm-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn broken_copies(dir: &Path, prefix: &str) -> Vec<PathBuf> {
        std::fs::read_dir(dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with(prefix))
            .map(|e| e.path())
            .collect()
    }

    #[test]
    fn keeps_a_copy_of_files_it_cannot_read_and_uses_the_backup() {
        let dir = scratch("keep");
        let good = dir.join("good.json");
        std::fs::write(&good, b"[1, 2]").unwrap();
        assert_eq!(read_json_recover::<Vec<u8>>(&good), Some(vec![1, 2]));
        let bad = dir.join("bad.json");
        std::fs::write(&bad, b"{ not json").unwrap();
        assert_eq!(read_json_recover::<Vec<u8>>(&bad), None);
        let kept = broken_copies(&dir, "bad.json.broken-");
        assert_eq!(kept.len(), 1);
        assert_eq!(std::fs::read(&kept[0]).unwrap(), b"{ not json");
        std::fs::write(backup_path(&bad), b"[7]").unwrap();
        assert_eq!(read_json_recover::<Vec<u8>>(&bad), Some(vec![7]));
        assert_eq!(read_json_recover::<Vec<u8>>(&dir.join("missing.json")), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn one_bad_entry_does_not_lose_the_list() {
        let dir = scratch("list");
        let db = dir.join("downloads.json");
        std::fs::write(&db, br#"[1, "two", 3]"#).unwrap();
        assert_eq!(read_json_list::<u8>(&db), Some(vec![1, 3]));
        assert_eq!(broken_copies(&dir, "downloads.json.broken-").len(), 1);
        // A torn file falls back to the version before the last save.
        std::fs::write(&db, b"[1, 2").unwrap();
        std::fs::write(backup_path(&db), b"[4, 5]").unwrap();
        assert_eq!(read_json_list::<u8>(&db), Some(vec![4, 5]));
        // A missing file (a crash between the two renames) too.
        std::fs::remove_file(&db).unwrap();
        assert_eq!(read_json_list::<u8>(&db), Some(vec![4, 5]));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn durable_writes_keep_the_previous_version() {
        let dir = scratch("durable");
        let p = dir.join("settings.json");
        write_durable(&p, b"first").unwrap();
        assert!(!backup_path(&p).exists());
        write_durable(&p, b"second").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"second");
        assert_eq!(std::fs::read(backup_path(&p)).unwrap(), b"first");
        let leftovers = broken_copies(&dir, "settings.json.");
        assert!(leftovers.iter().all(|l| !l.to_string_lossy().ends_with(".tmp")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn names_that_resolve_into_the_local_network_count_as_local() {
        assert!(resolves_private("http://192.168.1.1/admin", false).await);
        assert!(resolves_private("http://localhost/x", false).await);
        // Without a lookup (Tor, proxy) a public-looking name is not resolved here.
        assert!(!resolves_private("http://localtest.me/x", false).await);
        // localtest.me is a public name whose DNS answer is 127.0.0.1. Skipped
        // when this machine has no DNS.
        if tokio::net::lookup_host(("localtest.me", 80)).await.is_ok() {
            assert!(resolves_private("http://localtest.me/x", true).await);
        }
        assert!(!resolves_private("not a url", true).await);
    }

    #[test]
    fn thumbnails_never_point_into_the_local_network() {
        let ok = |u: &str| public_image(Some(u)).is_some();
        assert!(ok("https://i.ytimg.com/vi/x/hq.jpg"));
        assert!(ok("data:image/png;base64,AAAA"));
        assert!(!ok("http://192.168.1.1/cgi-bin/reboot"));
        assert!(!ok("http://localhost:8080/x.png"));
        assert!(!ok("file:///C:/secret.png"));
        assert!(!ok("javascript:alert(1)"));
        assert_eq!(public_image(None), None);
    }

    #[test]
    fn child_paths_never_leave_their_base() {
        let base = Path::new(r"C:\Downloads\Show");
        assert_eq!(
            child_path(base, "Season 1/e01.mkv"),
            Some(base.join("Season 1").join("e01.mkv"))
        );
        assert_eq!(child_path(base, r"a\b.txt"), Some(base.join("a").join("b.txt")));
        assert_eq!(child_path(base, "../evil"), None);
        assert_eq!(child_path(base, r"..\..\Documents"), None);
        assert_eq!(child_path(base, r"C:\Windows"), None);
        assert_eq!(child_path(base, "/"), None);
        assert_eq!(child_path(base, ""), None);
    }

    #[test]
    fn torrent_paths_follow_the_engine_layout() {
        use crate::model::TorrentFile;
        let file = |name: &str| TorrentFile {
            name: name.into(),
            length: 1,
            included: true,
        };
        // Multi-file: the record's dir is already the torrent's folder.
        let (paths, own) = torrent_paths(
            r"C:\Downloads\Show",
            "Show",
            &[file("Season 1/e01.mkv"), file("info.nfo")],
        );
        assert_eq!(
            paths,
            vec![
                PathBuf::from(r"C:\Downloads\Show\Season 1\e01.mkv"),
                PathBuf::from(r"C:\Downloads\Show\info.nfo"),
            ]
        );
        assert_eq!(own, Some(PathBuf::from(r"C:\Downloads\Show")));
        // Single file: written straight into the download folder, which it does not own.
        let (paths, own) = torrent_paths(r"C:\Downloads", "ubuntu.iso", &[file("ubuntu.iso")]);
        assert_eq!(paths, vec![PathBuf::from(r"C:\Downloads\ubuntu.iso")]);
        assert_eq!(own, None);
        // A hostile name or file list cannot point elsewhere.
        let (paths, own) = torrent_paths(r"C:\Downloads", r"..\..\Users", &[file(r"..\x")]);
        assert!(paths.is_empty());
        assert_eq!(own, None);
        // No metadata yet: nothing to delete, even when the page title names a folder.
        let (paths, own) = torrent_paths(r"C:\Downloads", "Photos", &[]);
        assert!(paths.is_empty());
        assert_eq!(own, None);
    }

    #[test]
    fn claiming_a_final_name_never_replaces_a_file() {
        let dir = scratch("claim");
        let target = dir.join("setup.exe");
        assert_eq!(claim_final(&target).unwrap(), target);
        std::fs::write(&target, b"theirs").unwrap();
        let second = claim_final(&target).unwrap();
        assert_eq!(second, dir.join("setup (1).exe"));
        assert_eq!(std::fs::read(&target).unwrap(), b"theirs");
        // A name another download is still writing (its `.part`) is skipped.
        std::fs::write(part_path(&dir.join("setup (2).exe")), b"").unwrap();
        assert_eq!(claim_final(&target).unwrap(), dir.join("setup (3).exe"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_file_names_from_headers_with_any_characters() {
        assert_eq!(
            strip_prefix_ci("FILENAME=a.zip", "filename="),
            Some("a.zip")
        );
        assert_eq!(strip_prefix_ci("ğğğğğğğğğğ", "filename="), None);
        assert_eq!(strip_prefix_ci("fileğ", "filename="), None);
        assert_eq!(strip_prefix_ci("", "filename="), None);
    }

    #[test]
    fn spots_links_to_the_local_network() {
        for url in [
            "http://192.168.1.1/admin",
            "http://10.0.0.5/file.zip",
            "http://172.20.1.1/",
            "http://127.0.0.1:8080/x",
            "http://localhost/x",
            "http://router/",
            "http://nas.local/share/a.iso",
            "http://[::1]/x",
            "http://[fd00::1]/x",
            "http://169.254.1.1/",
        ] {
            assert!(private_network_link(url), "{url}");
        }
        for url in [
            "https://example.com/file.zip",
            "http://8.8.8.8/x",
            "https://172.32.0.1/",
            "https://[2001:db8::1]/",
            "magnet:?xt=urn:btih:abc",
        ] {
            assert!(!private_network_link(url), "{url}");
        }
    }

    #[test]
    fn compares_folders_loosely() {
        assert!(same_dir(
            "C:\\Users\\a\\Downloads\\",
            "c:/users/a/downloads"
        ));
        assert!(!same_dir(
            "C:\\Users\\a\\Downloads",
            "C:\\Users\\a\\Torrents"
        ));
    }

    #[test]
    fn only_web_links_count() {
        assert!(web_link("https://a.example/x"));
        assert!(web_link("http://a.example"));
        assert!(!web_link("file:///C:/Windows/system32/calc.exe"));
        assert!(!web_link("javascript:alert(1)"));
        assert!(!web_link("ms-settings:"));
    }

    #[test]
    fn spots_unencrypted_links() {
        assert!(insecure_link("http://example.com/a.zip"));
        assert!(insecure_link(" HTTP://example.com"));
        assert!(!insecure_link("https://example.com/a.zip"));
        assert!(!insecure_link("magnet:?xt=urn:btih:abc"));
        assert!(!insecure_link("ftp"));
    }

    #[test]
    fn disposition_parsing() {
        assert_eq!(
            filename_from_disposition("attachment; filename=\"a b.zip\"").as_deref(),
            Some("a b.zip")
        );
        assert_eq!(
            filename_from_disposition("attachment; filename=x.bin; filename*=UTF-8''%C3%A7.zip")
                .as_deref(),
            Some("ç.zip")
        );
    }

    #[test]
    fn sanitizing() {
        assert_eq!(sanitize_filename("a/b:c?.txt"), "a_b_c_.txt");
        assert_eq!(sanitize_filename("CON.txt"), "_CON.txt");
        assert_eq!(sanitize_filename("  "), "download");
        assert_eq!(
            sanitize_filename("invoice\u{202E}fdp.exe"),
            "invoicefdp.exe"
        );
        assert_eq!(
            sanitize_filename("report.pdf                    .exe"),
            "report.pdf .exe"
        );
        assert_eq!(sanitize_filename("a\u{200B}b.zip"), "ab.zip");
    }

    #[test]
    fn reddit_links_become_playlists() {
        assert_eq!(
            reddit_video_url("https://v.redd.it/2kmciqy1xxuh1"),
            "https://v.redd.it/2kmciqy1xxuh1/HLSPlaylist.m3u8"
        );
        assert_eq!(
            reddit_video_url("https://v.redd.it/abc/HLSPlaylist.m3u8?a=1"),
            "https://v.redd.it/abc/HLSPlaylist.m3u8?a=1"
        );
        assert_eq!(
            reddit_video_url("https://www.youtube.com/watch?v=1"),
            "https://www.youtube.com/watch?v=1"
        );
    }

    #[test]
    fn media_titles() {
        let yt = "https://www.youtube.com/watch?v=abc";
        assert_eq!(media_title(Some("YouTube"), yt), None);
        assert_eq!(media_title(Some("(3) YouTube"), yt), None);
        assert_eq!(
            media_title(Some("(12) Big Buck Bunny 4K - YouTube"), yt).as_deref(),
            Some("Big Buck Bunny 4K")
        );
        assert_eq!(
            media_title(Some("Song | Instagram"), "https://www.instagram.com/p/x/").as_deref(),
            Some("Song")
        );
        assert_eq!(
            media_title(Some("Live - Twitch"), "https://m.youtube.com/watch?v=1").as_deref(),
            Some("Live - Twitch")
        );
        assert_eq!(media_title(Some("  "), yt), None);
        assert_eq!(media_title(None, yt), None);
    }

    #[test]
    fn url_names() {
        assert_eq!(
            filename_from_url("https://x.org/dir/file%20name.iso?x=1").as_deref(),
            Some("file name.iso")
        );
        assert_eq!(filename_from_url("https://x.org/"), None);
    }
}

#[cfg(test)]
mod category_override_tests {
    use super::*;

    #[test]
    fn category_overrides_replace_the_defaults() {
        assert_eq!(default_category("mkv"), Category::Video);
        let o = vec![
            (Category::Documents, vec!["mkv".to_string(), "pdf".to_string()]),
            (Category::Video, vec!["mp4".to_string()]),
        ];
        assert_eq!(category_with("mkv", &o), Category::Documents);
        assert_eq!(category_with("mp4", &o), Category::Video);
        assert_eq!(category_with("webm", &o), Category::Other);
        assert_eq!(category_with("zip", &o), Category::Archives);
        assert_eq!(category_with("webm", &[]), Category::Video);
        assert_eq!(category_from_key("documents"), Some(Category::Documents));
        assert_eq!(category_from_key("nonsense"), None);
    }
}
