//! The library side of the download history: where each finished file is now.
//!
//! A file keeps its identity (volume serial + file index on Windows, device + inode elsewhere) when
//! it is moved or renamed on the same drive. The library records it when a download finishes, and
//! when the file is no longer where it was, walks the usual folders once and matches candidates of
//! the same size (or name) by that identity, so a file the user tidied away is found, not "lost".

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::extras::{History, HistoryItem};

/// How deep the walk goes below each folder it searches.
const MAX_DEPTH: usize = 3;
/// Upper bound on entries looked at in one walk, so a huge Documents folder cannot stall it.
const MAX_ENTRIES: usize = 60_000;
/// Folder names that never hold a moved download and are expensive to walk.
const SKIP_DIRS: &[&str] = &[
    "node_modules",
    "$recycle.bin",
    "appdata",
    "system volume information",
    "windows",
    "program files",
    "program files (x86)",
];

/// Identity of a file or folder on its drive; None where the platform cannot tell.
pub fn file_key(path: &Path) -> Option<String> {
    imp::file_key(path)
}

#[cfg(windows)]
mod imp {
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use std::path::Path;

    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS,
    };

    /// FILE_READ_ATTRIBUTES: enough to ask for the file's identity without opening its contents.
    const READ_ATTRIBUTES: u32 = 0x80;

    pub fn file_key(path: &Path) -> Option<String> {
        let f = std::fs::OpenOptions::new()
            .access_mode(READ_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(path)
            .ok()?;
        // SAFETY: an all-zero BY_HANDLE_FILE_INFORMATION is valid; the handle stays open while used.
        let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        if unsafe { GetFileInformationByHandle(f.as_raw_handle() as _, &mut info) } == 0 {
            return None;
        }
        Some(format!(
            "{:08x}-{:08x}{:08x}",
            info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow
        ))
    }
}

#[cfg(unix)]
mod imp {
    use std::os::unix::fs::MetadataExt;
    use std::path::Path;

    pub fn file_key(path: &Path) -> Option<String> {
        let m = std::fs::metadata(path).ok()?;
        Some(format!("{:x}-{:x}", m.dev(), m.ino()))
    }
}

#[cfg(not(any(windows, unix)))]
mod imp {
    pub fn file_key(_: &std::path::Path) -> Option<String> {
        None
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileState {
    pub id: String,
    /// "here", "moved" (found somewhere else just now), "missing" or "trashed" (sent to the Recycle
    /// Bin from the cleanup).
    pub state: &'static str,
    pub path: String,
}

/// A file that is not where the history last saw it.
struct Lost {
    id: String,
    name: String,
    size: Option<u64>,
    key: Option<String>,
}

impl Lost {
    fn of(item: &HistoryItem) -> Self {
        let loc = item.location();
        Lost {
            id: item.id.clone(),
            name: loc
                .file_name()
                .map(|n| n.to_string_lossy().to_lowercase())
                .unwrap_or_default(),
            size: item.size,
            key: item.file_key.clone(),
        }
    }

    /// Whether a file seen during the walk is this one.
    fn matches(&self, path: &Path, name: &str, size: Option<u64>) -> bool {
        match &self.key {
            Some(key) => file_key(path).as_deref() == Some(key.as_str()),
            // No identity was recorded (older entries): only the same name and size count.
            None => name == self.name && (self.size.is_none() || size == self.size),
        }
    }
}

/// Where the given history items are now. Items already looked for this session and not found are
/// reported missing without another walk.
pub fn check(history: &History, ids: &[String], roots: &[PathBuf]) -> Vec<FileState> {
    let mut out = Vec::with_capacity(ids.len());
    let mut lost = Vec::new();
    let mut lost_dirs = Vec::new();
    for id in ids {
        let Some(item) = history.get(id) else {
            continue;
        };
        let loc = item.location();
        if item.trashed && !loc.exists() {
            out.push(FileState {
                id: id.clone(),
                state: "trashed",
                path: loc.to_string_lossy().into_owned(),
            });
        } else if loc.exists() {
            out.push(FileState {
                id: id.clone(),
                state: "here",
                path: loc.to_string_lossy().into_owned(),
            });
        } else if history.searched.lock().contains(id) {
            out.push(FileState {
                id: id.clone(),
                state: "missing",
                path: loc.to_string_lossy().into_owned(),
            });
        } else {
            if let Some(dir) = loc.parent() {
                lost_dirs.push(dir.to_path_buf());
                if let Some(up) = dir.parent() {
                    lost_dirs.push(up.to_path_buf());
                }
            }
            lost.push(Lost::of(&item));
        }
    }
    if lost.is_empty() {
        return out;
    }
    let mut search: Vec<PathBuf> = lost_dirs;
    search.extend(roots.iter().cloned());
    let found = locate(&lost, &search);
    let moved: Vec<(String, PathBuf)> = found.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    history.moved(&moved);
    let mut searched = history.searched.lock();
    for l in &lost {
        match found.get(&l.id) {
            Some(p) => out.push(FileState {
                id: l.id.clone(),
                state: "moved",
                path: p.to_string_lossy().into_owned(),
            }),
            None => {
                searched.insert(l.id.clone());
                let path = history
                    .get(&l.id)
                    .map(|i| i.location().to_string_lossy().into_owned())
                    .unwrap_or_default();
                out.push(FileState {
                    id: l.id.clone(),
                    state: "missing",
                    path,
                });
            }
        }
    }
    out
}

/// Walks `roots` once (a few levels deep) and returns the new place of each lost file it finds.
fn locate(lost: &[Lost], roots: &[PathBuf]) -> HashMap<String, PathBuf> {
    let mut by_size: HashMap<u64, Vec<usize>> = HashMap::new();
    let mut by_name: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, l) in lost.iter().enumerate() {
        if let Some(s) = l.size.filter(|s| *s > 0) {
            by_size.entry(s).or_default().push(i);
        }
        by_name.entry(l.name.as_str()).or_default().push(i);
    }
    let mut found: HashMap<String, PathBuf> = HashMap::new();
    let mut seen_dirs: HashSet<String> = HashSet::new();
    let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
    for r in roots {
        if seen_dirs.insert(r.to_string_lossy().to_lowercase()) {
            queue.push_back((r.clone(), 0));
        }
    }
    let mut entries = 0usize;
    while let Some((dir, depth)) = queue.pop_front() {
        if found.len() == lost.len() || entries >= MAX_ENTRIES {
            break;
        }
        let Ok(rd) = std::fs::read_dir(&dir) else {
            continue;
        };
        for e in rd.flatten() {
            entries += 1;
            let Ok(meta) = e.metadata() else { continue };
            let name = e.file_name().to_string_lossy().to_lowercase();
            let path = e.path();
            let size = meta.is_file().then_some(meta.len());
            let mut candidates: Vec<usize> =
                by_name.get(name.as_str()).cloned().unwrap_or_default();
            if let Some(s) = size {
                candidates.extend(by_size.get(&s).into_iter().flatten().copied());
            }
            candidates.sort_unstable();
            candidates.dedup();
            for i in candidates {
                let l = &lost[i];
                if !found.contains_key(&l.id) && l.matches(&path, &name, size) {
                    found.insert(l.id.clone(), path.clone());
                }
            }
            if meta.is_dir()
                && depth < MAX_DEPTH
                && !name.starts_with('.')
                && !SKIP_DIRS.contains(&name.as_str())
                && seen_dirs.insert(path.to_string_lossy().to_lowercase())
            {
                queue.push_back((path, depth + 1));
            }
        }
    }
    found
}

/* ---------- cleanup: what in the downloads can go ---------- */

/// Big files are suggested for cleanup after this long.
const OLD_AFTER_MS: i64 = 90 * 86_400_000;
const OLD_MIN_BYTES: u64 = 200 * 1024 * 1024;
/// An installer is suggested only a day after it was downloaded.
const INSTALLER_AFTER_MS: i64 = 86_400_000;
const INSTALLERS: &[&str] = &["exe", "msi", "msix"];
const ARCHIVES: &[&str] = &["zip", "rar", "7z", "tar", "gz", "tgz", "xz", "bz2", "zst"];

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CleanupItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub at: i64,
    /// "installed" (the program it installs is on this PC), "extracted" (its contents sit next to
    /// it in a folder) or "old" (big and untouched for months).
    pub reason: &'static str,
    /// The installed program's name, or the folder the archive was extracted to.
    pub detail: String,
}

/// Files in the library that are safe bets to remove, biggest first.
pub fn cleanup(history: &History, now: i64) -> Vec<CleanupItem> {
    let programs = installed_programs();
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in history.list() {
        if item.trashed {
            continue;
        }
        let loc = item.location();
        let Ok(meta) = std::fs::metadata(&loc) else {
            continue;
        };
        if !meta.is_file() || !seen.insert(loc.to_string_lossy().to_lowercase()) {
            continue;
        }
        let ext = crate::util::extension(&loc.to_string_lossy());
        let age = now - item.at;
        let found = if INSTALLERS.contains(&ext.as_str()) && age >= INSTALLER_AFTER_MS {
            product_name(&loc)
                .and_then(|p| installed_match(&p, &programs))
                .map(|name| ("installed", name))
        } else if ARCHIVES.contains(&ext.as_str()) {
            extracted_folder(&loc).map(|d| ("extracted", d))
        } else {
            None
        };
        let found = found.or_else(|| {
            (meta.len() >= OLD_MIN_BYTES && age >= OLD_AFTER_MS).then(|| ("old", String::new()))
        });
        if let Some((reason, detail)) = found {
            out.push(CleanupItem {
                id: item.id.clone(),
                name: loc
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                path: loc.to_string_lossy().into_owned(),
                size: meta.len(),
                at: item.at,
                reason,
                detail,
            });
        }
    }
    out.sort_by_key(|c| std::cmp::Reverse(c.size));
    out
}

/// The folder an archive was extracted to: a non-empty folder next to it with the archive's name.
fn extracted_folder(archive: &Path) -> Option<String> {
    let name = archive.file_name()?.to_string_lossy().into_owned();
    let lower = name.to_lowercase();
    let stem_len = [".tar.gz", ".tar.xz", ".tar.bz2", ".tar.zst"]
        .iter()
        .find(|s| lower.ends_with(*s))
        .map(|s| name.len() - s.len())
        .or_else(|| name.rfind('.'))?;
    let stem = name[..stem_len].trim();
    if stem.is_empty() {
        return None;
    }
    let dir = archive.with_file_name(stem);
    let mut entries = std::fs::read_dir(&dir).ok()?;
    entries.next()?.ok()?;
    Some(dir.to_string_lossy().into_owned())
}

/// Whether a product name stands for one of the installed programs; returns that program's name.
fn installed_match(product: &str, programs: &[String]) -> Option<String> {
    const GENERIC: &[&str] = &[
        "setup",
        "installer",
        "install",
        "update",
        "launcher",
        "bootstrapper",
    ];
    // "AutoHotkey Setup" installs "AutoHotkey".
    let mut words: Vec<String> = clean_name(product).split(' ').map(str::to_string).collect();
    while words.len() > 1 && GENERIC.contains(&words[words.len() - 1].as_str()) {
        words.pop();
    }
    let p = words.join(" ");
    if p.len() < 3 || GENERIC.contains(&p.as_str()) || p.contains("operating system") {
        return None;
    }
    programs
        .iter()
        .find(|d| {
            let d = clean_name(d);
            has_words(&d, &p) || (d.len() >= 4 && has_words(&p, &d))
        })
        .cloned()
}

/// Whether `needle`'s words appear in `hay` as whole words, in order ("git" is not in "github").
fn has_words(hay: &str, needle: &str) -> bool {
    let hay: Vec<&str> = hay
        .split(|c: char| !c.is_alphanumeric() && c != '.')
        .filter(|w| !w.is_empty())
        .collect();
    let needle: Vec<&str> = needle
        .split(|c: char| !c.is_alphanumeric() && c != '.')
        .filter(|w| !w.is_empty())
        .collect();
    !needle.is_empty() && hay.windows(needle.len()).any(|w| w == needle.as_slice())
}

fn clean_name(s: &str) -> String {
    s.replace(['®', '™', '©'], "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Names of the installed programs, as Apps & features lists them.
#[cfg(windows)]
fn installed_programs() -> Vec<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER,
        HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY, RRF_RT_REG_SZ,
    };
    fn wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain([0]).collect()
    }
    let sub = wide(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall");
    let value = wide("DisplayName");
    let mut out = Vec::new();
    for (root, view) in [
        (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY),
        (HKEY_CURRENT_USER, 0),
    ] {
        let mut key: HKEY = std::ptr::null_mut();
        // SAFETY: valid null-terminated strings and out-pointers; the key is closed below.
        if unsafe { RegOpenKeyExW(root, sub.as_ptr(), 0, KEY_READ | view, &mut key) } != 0 {
            continue;
        }
        for index in 0.. {
            let mut name = [0u16; 256];
            let mut len = name.len() as u32;
            let r = unsafe {
                RegEnumKeyExW(
                    key,
                    index,
                    name.as_mut_ptr(),
                    &mut len,
                    std::ptr::null(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if r != 0 {
                break;
            }
            let mut sub_name: Vec<u16> = name[..len as usize].to_vec();
            sub_name.push(0);
            let mut buf = [0u16; 512];
            let mut size = std::mem::size_of_val(&buf) as u32;
            let r = unsafe {
                RegGetValueW(
                    key,
                    sub_name.as_ptr(),
                    value.as_ptr(),
                    RRF_RT_REG_SZ,
                    std::ptr::null_mut(),
                    buf.as_mut_ptr().cast(),
                    &mut size,
                )
            };
            if r == 0 {
                let chars = (size as usize / 2).saturating_sub(1);
                let name = String::from_utf16_lossy(&buf[..chars.min(buf.len())]);
                if !name.trim().is_empty() {
                    out.push(name.trim().to_string());
                }
            }
        }
        unsafe { RegCloseKey(key) };
    }
    out
}

#[cfg(not(windows))]
fn installed_programs() -> Vec<String> {
    Vec::new()
}

/// The ProductName from an installer's version information.
#[cfg(windows)]
fn product_name(path: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
    };
    let file: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain([0]).collect() };
    // SAFETY: the buffer is sized by GetFileVersionInfoSizeW and outlives every pointer into it.
    unsafe {
        let len = GetFileVersionInfoSizeW(file.as_ptr(), std::ptr::null_mut());
        if len == 0 {
            return None;
        }
        let mut data = vec![0u8; len as usize];
        if GetFileVersionInfoW(file.as_ptr(), 0, len, data.as_mut_ptr().cast()) == 0 {
            return None;
        }
        let mut ptr: *mut core::ffi::c_void = std::ptr::null_mut();
        let mut size = 0u32;
        let mut langs = vec![(0x0409u16, 0x04b0u16)];
        if VerQueryValueW(
            data.as_ptr().cast(),
            wide(r"\VarFileInfo\Translation").as_ptr(),
            &mut ptr,
            &mut size,
        ) != 0
            && size >= 4
        {
            let pairs = std::slice::from_raw_parts(ptr as *const u16, size as usize / 2);
            langs = pairs.chunks(2).map(|c| (c[0], c[1])).chain(langs).collect();
        }
        for (lang, cp) in langs {
            let key = wide(&format!(r"\StringFileInfo\{lang:04x}{cp:04x}\ProductName"));
            if VerQueryValueW(data.as_ptr().cast(), key.as_ptr(), &mut ptr, &mut size) != 0
                && size > 1
            {
                let s = std::slice::from_raw_parts(ptr as *const u16, size as usize - 1);
                let name = String::from_utf16_lossy(s).trim().to_string();
                if !name.is_empty() {
                    return Some(name);
                }
            }
        }
        None
    }
}

#[cfg(not(windows))]
fn product_name(_: &Path) -> Option<String> {
    None
}

/// Sends library files to the Recycle Bin and marks them; returns how many went.
pub fn trash(history: &History, ids: &[String]) -> (usize, Vec<String>) {
    let mut done = Vec::new();
    let mut failed = Vec::new();
    for id in ids {
        let Some(item) = history.get(id) else {
            continue;
        };
        let loc = item.location();
        if !loc.is_file() {
            continue;
        }
        match crate::shred::to_recycle_bin(&loc) {
            Ok(()) => done.push(id.clone()),
            Err(e) => failed.push(format!("{}: {e}", item.name)),
        }
    }
    history.set_trashed(&done);
    (done.len(), failed)
}

/* ---------- rules learned from where the user moves files ---------- */

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RuleHint {
    /// "host:example.com" or "ext:pdf"; what the user dismisses.
    pub key: String,
    /// FileRule field: "host" or "ext".
    pub field: &'static str,
    pub pattern: String,
    /// The folder the files were moved to.
    pub target: String,
    /// How many files were moved there.
    pub count: usize,
}

/// A rule is suggested when most files from a site (at least 2) or of a type (at least 3) were
/// moved by the user to the same folder, and no rule or earlier "no" covers it.
pub fn rule_hints(
    history: &History,
    rules: &[crate::settings::FileRule],
    dismissed: &[String],
) -> Vec<RuleHint> {
    let items: Vec<HistoryItem> = history.list().into_iter().filter(|i| !i.trashed).collect();
    let moved_to = |i: &HistoryItem| -> Option<String> {
        if i.path.is_empty() {
            return None;
        }
        let now = Path::new(&i.path).parent()?.to_string_lossy().into_owned();
        (!now.eq_ignore_ascii_case(i.dir.trim_end_matches(['\\', '/']))
            && Path::new(&i.path).exists())
        .then_some(now)
    };
    let mut out: Vec<RuleHint> = Vec::new();
    for (field, min) in [("host", 2usize), ("ext", 3usize)] {
        let key_of = |i: &HistoryItem| match field {
            "host" => crate::extras::host_of(&i.url),
            _ => crate::util::extension(&i.name),
        };
        let mut total: HashMap<String, usize> = HashMap::new();
        let mut moves: HashMap<(String, String), usize> = HashMap::new();
        for i in &items {
            let k = key_of(i);
            if k.is_empty() {
                continue;
            }
            *total.entry(k.clone()).or_default() += 1;
            if let Some(to) = moved_to(i) {
                *moves.entry((k, to)).or_default() += 1;
            }
        }
        let mut best: Vec<((String, String), usize)> = moves.into_iter().collect();
        best.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        for ((pattern, target), count) in best {
            let key = format!("{field}:{pattern}");
            let covered = rules.iter().any(|r| {
                r.field == field
                    && r.pattern.split([',', ' ']).any(|p| {
                        p.trim()
                            .trim_start_matches('.')
                            .eq_ignore_ascii_case(&pattern)
                    })
            });
            let same_place = out.iter().any(|h| h.target.eq_ignore_ascii_case(&target));
            if count >= min
                && count * 2 > total[&pattern]
                && !covered
                && !same_place
                && !dismissed.contains(&key)
                && !out.iter().any(|h| h.key == key)
            {
                out.push(RuleHint {
                    key,
                    field,
                    pattern,
                    target,
                    count,
                });
            }
        }
    }
    out.truncate(2);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("segirt-lib-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    fn item(id: &str, path: &Path, size: u64) -> HistoryItem {
        HistoryItem {
            id: id.into(),
            name: path.file_name().unwrap().to_string_lossy().into_owned(),
            dir: path.parent().unwrap().to_string_lossy().into_owned(),
            path: path.to_string_lossy().into_owned(),
            size: Some(size),
            file_key: file_key(path),
            ..Default::default()
        }
    }

    #[test]
    fn finds_a_moved_and_renamed_file() {
        let root = temp("move");
        let file = root.join("report.pdf");
        std::fs::write(&file, b"twelve bytes").unwrap();
        let history = History::open(&root);
        history.insert(item("a", &file, 12));
        // Same size, different file: must not be taken for it.
        std::fs::create_dir_all(root.join("decoy")).unwrap();
        std::fs::write(root.join("decoy").join("other.pdf"), b"twelve bytez").unwrap();
        std::fs::create_dir_all(root.join("Belgeler").join("Faturalar")).unwrap();
        let moved = root
            .join("Belgeler")
            .join("Faturalar")
            .join("Kasım faturası.pdf");
        std::fs::rename(&file, &moved).unwrap();

        let states = check(&history, &["a".into()], std::slice::from_ref(&root));
        assert_eq!(states.len(), 1);
        if cfg!(any(windows, unix)) {
            assert_eq!(states[0].state, "moved");
            assert_eq!(PathBuf::from(&states[0].path), moved);
            // Remembered: next time it is simply here.
            assert_eq!(check(&history, &["a".into()], &[])[0].state, "here");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_deleted_file_is_missing_and_not_searched_again() {
        let root = temp("gone");
        let file = root.join("setup.exe");
        std::fs::write(&file, b"x").unwrap();
        let history = History::open(&root);
        history.insert(item("b", &file, 1));
        std::fs::remove_file(&file).unwrap();
        assert_eq!(
            check(&history, &["b".into()], std::slice::from_ref(&root))[0].state,
            "missing"
        );
        assert!(history.searched.lock().contains("b"));
        assert_eq!(
            check(&history, &["b".into()], std::slice::from_ref(&root))[0].state,
            "missing"
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn suggests_extracted_archives_and_old_big_files() {
        let root = temp("clean");
        let history = History::open(&root);
        let zip = root.join("photos.zip");
        std::fs::write(&zip, b"zip").unwrap();
        std::fs::create_dir_all(root.join("photos")).unwrap();
        std::fs::write(root.join("photos").join("a.jpg"), b"a").unwrap();
        history.insert(item("z", &zip, 3));
        // Not extracted: no folder next to it.
        let other = root.join("other.zip");
        std::fs::write(&other, b"zip").unwrap();
        history.insert(item("o", &other, 3));
        // Big and old: a sparse 300 MB file, recorded 100 days ago.
        let big = root.join("movie.mkv");
        std::fs::File::create(&big)
            .unwrap()
            .set_len(300 * 1024 * 1024)
            .unwrap();
        let now = 200 * 86_400_000;
        history.insert(HistoryItem {
            at: now - 100 * 86_400_000,
            ..item("b", &big, 0)
        });

        let found = cleanup(&history, now);
        let reasons: Vec<(&str, &str)> = found.iter().map(|c| (c.id.as_str(), c.reason)).collect();
        assert_eq!(reasons, vec![("b", "old"), ("z", "extracted")]);
        assert!(found[1].detail.ends_with("photos"));

        // What trash() records (the Recycle Bin itself is left alone in tests).
        std::fs::remove_file(&zip).unwrap();
        history.set_trashed(&["z".into()]);
        assert_eq!(check(&history, &["z".into()], &[])[0].state, "trashed");
        assert!(cleanup(&history, now).iter().all(|c| c.id != "z"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn matches_installers_to_installed_programs() {
        let programs = vec![
            "Microsoft Visual Studio Code (User)".to_string(),
            "Steam".to_string(),
        ];
        assert_eq!(
            installed_match("Visual Studio Code", &programs).as_deref(),
            Some("Microsoft Visual Studio Code (User)")
        );
        assert_eq!(
            installed_match("Steam®", &programs).as_deref(),
            Some("Steam")
        );
        assert_eq!(installed_match("Setup", &programs), None);
        assert_eq!(
            installed_match("Microsoft® Windows® Operating System", &programs),
            None
        );
        assert_eq!(installed_match("Blender", &programs), None);
        let more = vec!["GitHub Desktop".to_string(), "AutoHotkey".to_string()];
        assert_eq!(installed_match("Git", &more), None);
        assert_eq!(
            installed_match("AutoHotkey Setup", &more).as_deref(),
            Some("AutoHotkey")
        );
    }

    #[test]
    fn learns_a_rule_from_files_moved_to_one_folder() {
        let root = temp("rules");
        let history = History::open(&root);
        let dl = root.join("Downloads");
        let bills = root.join("Faturalar");
        std::fs::create_dir_all(&dl).unwrap();
        std::fs::create_dir_all(&bills).unwrap();
        for (id, name, host, moved) in [
            ("1", "a.pdf", "gov.example", true),
            ("2", "b.pdf", "gov.example", true),
            ("3", "c.pdf", "gov.example", false),
            ("4", "d.zip", "files.example", true),
        ] {
            let at = if moved {
                bills.join(name)
            } else {
                dl.join(name)
            };
            std::fs::write(&at, b"x").unwrap();
            history.insert(HistoryItem {
                url: format!("https://{host}/{name}"),
                dir: dl.to_string_lossy().into_owned(),
                ..item(id, &at, 1)
            });
        }
        let hints = rule_hints(&history, &[], &[]);
        assert_eq!(hints.len(), 1);
        assert_eq!(hints[0].key, "host:gov.example");
        assert_eq!(PathBuf::from(&hints[0].target), bills);
        assert_eq!(hints[0].count, 2);
        // Said no once: not again.
        assert!(rule_hints(&history, &[], &["host:gov.example".into()]).is_empty());
        let rule = crate::settings::FileRule {
            field: "host".into(),
            pattern: "gov.example".into(),
            ..Default::default()
        };
        assert!(rule_hints(&history, &[rule], &[]).is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}
