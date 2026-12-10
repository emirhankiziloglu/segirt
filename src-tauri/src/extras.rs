use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::model::DownloadRecord;
use crate::settings::{FileRule, Settings};

const MAX_HISTORY: usize = 20_000;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct HistoryItem {
    pub id: String,
    pub name: String,
    pub url: String,
    pub size: Option<u64>,
    pub kind: String,
    pub host: String,
    pub dir: String,
    pub at: i64,
    /// Page the download started from (the browser's page, or the video page itself).
    #[serde(skip_serializing_if = "String::is_empty")]
    pub page: String,
    /// Built-in category key (video, programs ...); `custom` is the category the user picked, if any.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub category: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub custom: String,
    /// Where the file is now (kept up to date when the library finds it moved).
    #[serde(skip_serializing_if = "String::is_empty")]
    pub path: String,
    /// The file's identity on its drive, which survives moves and renames (see library.rs).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
    /// The user sent the file to the Recycle Bin from the library's cleanup.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub trashed: bool,
}

impl HistoryItem {
    /// The file's last known location: the recorded path, else the folder plus the name.
    pub fn location(&self) -> PathBuf {
        if self.path.is_empty() {
            Path::new(&self.dir).join(&self.name)
        } else {
            PathBuf::from(&self.path)
        }
    }
}

pub struct History {
    file: PathBuf,
    items: Mutex<Vec<HistoryItem>>,
    /// Items the library already looked for this session and did not find, so the folders are walked
    /// once per run, not every time the page opens.
    pub(crate) searched: Mutex<std::collections::HashSet<String>>,
}

pub(crate) fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| h.trim_start_matches("www.").to_string())
        })
        .unwrap_or_default()
}

impl History {
    pub fn open(data: &Path) -> Self {
        let file = data.join("download-history.json");
        let items = std::fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        History {
            file,
            items: Mutex::new(items),
            searched: Mutex::default(),
        }
    }

    fn save(&self, items: &[HistoryItem]) {
        let tmp = self.file.with_extension("json.tmp");
        let res = serde_json::to_vec(items)
            .map_err(anyhow::Error::from)
            .and_then(|b| std::fs::write(&tmp, b).map_err(Into::into))
            .and_then(|_| std::fs::rename(&tmp, &self.file).map_err(Into::into));
        if let Err(e) = res {
            tracing::warn!("could not save the download history: {e:#}");
        }
    }

    /// Remembers a finished download. `file` is where its main file ended up (after file rules ran).
    pub fn record(&self, rec: &DownloadRecord, at: i64, file: Option<&Path>) {
        let meta = file.and_then(|f| std::fs::metadata(f).ok());
        let page = match rec.referrer.as_deref().map(str::trim) {
            Some(r) if crate::util::web_link(r) => r.to_string(),
            _ if rec.kind == crate::model::Kind::Media => rec.url.clone(),
            _ => String::new(),
        };
        let category = serde_json::to_value(rec.category)
            .ok()
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap_or_default();
        self.insert(HistoryItem {
            id: rec.id.clone(),
            name: rec.name.clone(),
            url: rec.url.clone(),
            size: rec
                .total
                .or_else(|| meta.as_ref().filter(|m| m.is_file()).map(|m| m.len())),
            kind: format!("{:?}", rec.kind).to_lowercase(),
            host: host_of(if page.is_empty() { &rec.url } else { &page }),
            dir: rec.dir.clone(),
            at,
            page,
            category,
            custom: rec.category_override.clone().unwrap_or_default(),
            path: file
                .filter(|_| meta.is_some())
                .map(|f| f.to_string_lossy().into_owned())
                .unwrap_or_default(),
            file_key: file.and_then(crate::library::file_key),
            thumbnail: rec.media.as_ref().and_then(|m| m.thumbnail.clone()),
            trashed: false,
        });
    }

    /// Adds an item as it is (a restored backup keeps everything it knew).
    pub fn insert(&self, item: HistoryItem) {
        let mut items = self.items.lock();
        items.retain(|i| i.id != item.id);
        items.push(item);
        let extra = items.len().saturating_sub(MAX_HISTORY);
        if extra > 0 {
            items.drain(..extra);
        }
        self.save(&items);
    }

    pub fn list(&self) -> Vec<HistoryItem> {
        let mut v = self.items.lock().clone();
        v.reverse();
        v
    }

    pub fn find(&self, url: &str) -> Option<HistoryItem> {
        if url.trim().is_empty() {
            return None;
        }
        self.items
            .lock()
            .iter()
            .rev()
            .find(|i| crate::model::same_link(&i.url, url))
            .cloned()
    }

    pub fn get(&self, id: &str) -> Option<HistoryItem> {
        self.items.lock().iter().rev().find(|i| i.id == id).cloned()
    }

    /// Points items at the places the library found them.
    pub fn moved(&self, found: &[(String, PathBuf)]) {
        if found.is_empty() {
            return;
        }
        let mut items = self.items.lock();
        for (id, path) in found {
            // `dir` stays the folder it was downloaded to: that is what "you moved it" is measured from.
            if let Some(i) = items.iter_mut().find(|i| &i.id == id) {
                i.path = path.to_string_lossy().into_owned();
                if let Some(n) = path.file_name() {
                    i.name = n.to_string_lossy().into_owned();
                }
            }
        }
        self.save(&items);
    }

    pub fn set_trashed(&self, ids: &[String]) {
        let mut items = self.items.lock();
        for i in items.iter_mut().filter(|i| ids.contains(&i.id)) {
            i.trashed = true;
        }
        self.save(&items);
    }

    pub fn remove(&self, id: &str) {
        let mut items = self.items.lock();
        items.retain(|i| i.id != id);
        self.save(&items);
    }

    pub fn clear(&self) {
        let mut items = self.items.lock();
        items.clear();
        self.save(&items);
    }
}

fn wildcard(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.to_lowercase().chars().collect();
    let t: Vec<char> = text.to_lowercase().chars().collect();
    if !p.contains(&'*') && !p.contains(&'?') {
        return text.to_lowercase().contains(&pattern.to_lowercase());
    }
    let (mut pi, mut ti, mut star, mut mark) = (0usize, 0usize, None::<usize>, 0usize);
    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = Some(pi);
            mark = ti;
            pi += 1;
        } else if let Some(s) = star {
            pi = s + 1;
            mark += 1;
            ti = mark;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

pub fn rule_matches(rule: &FileRule, url: &str, name: &str) -> bool {
    if !rule.enabled || rule.pattern.trim().is_empty() {
        return false;
    }
    match rule.field.as_str() {
        "host" => {
            let host = host_of(url);
            rule.pattern
                .split([',', ' '])
                .map(|p| p.trim().trim_start_matches("www.").to_lowercase())
                .filter(|p| !p.is_empty())
                .any(|p| host == p || host.ends_with(&format!(".{p}")))
        }
        "ext" => {
            let ext = crate::util::extension(name);
            rule.pattern
                .split([',', ' '])
                .map(|p| p.trim().trim_start_matches('.').to_lowercase())
                .any(|p| !p.is_empty() && p == ext)
        }
        _ => wildcard(rule.pattern.trim(), name),
    }
}

pub fn render_name(template: &str, name: &str, url: &str, category: &str) -> String {
    let ext = crate::util::extension(name);
    let stem = if ext.is_empty() {
        name.to_string()
    } else {
        name[..name.len() - ext.len() - 1].to_string()
    };
    let date = chrono::Local::now().format("%Y-%m-%d").to_string();
    let mut out = template
        .replace("{name}", &stem)
        .replace("{ext}", &ext)
        .replace("{date}", &date)
        .replace("{host}", &host_of(url))
        .replace("{category}", category);
    if !ext.is_empty()
        && !template.contains("{ext}")
        && !out.to_lowercase().ends_with(&format!(".{ext}"))
    {
        out = format!("{out}.{ext}");
    }
    crate::util::sanitize_filename(out.trim())
}

fn free_path(path: PathBuf) -> PathBuf {
    if !path.exists() {
        return path;
    }
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(str::to_string);
    for i in 1..1000 {
        let n = match &ext {
            Some(e) => format!("{stem} ({i}).{e}"),
            None => format!("{stem} ({i})"),
        };
        let c = path.with_file_name(n);
        if !c.exists() {
            return c;
        }
    }
    path
}

pub fn apply_rule(rule: &FileRule, file: &Path, url: &str, category: &str) -> Result<PathBuf> {
    let name = file
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let target = match rule.action.as_str() {
        "rename" => {
            let new = render_name(&rule.target, name, url, category);
            if new.is_empty() {
                bail!("the new name is empty");
            }
            file.with_file_name(new)
        }
        _ => {
            let dir = PathBuf::from(rule.target.trim());
            if rule.target.trim().is_empty() {
                bail!("the rule has no folder");
            }
            std::fs::create_dir_all(&dir).context("could not create the folder")?;
            dir.join(name)
        }
    };
    if target == file {
        return Ok(target);
    }
    let target = free_path(target);
    if std::fs::rename(file, &target).is_err() {
        std::fs::copy(file, &target).context("could not copy the file")?;
        std::fs::remove_file(file).context("could not remove the original file")?;
    }
    Ok(target)
}

#[cfg(windows)]
pub fn signature(path: &Path) -> String {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$s = Get-AuthenticodeSignature -LiteralPath $env:MDM_FILE; $p = if ($s.SignerCertificate) { $s.SignerCertificate.GetNameInfo('SimpleName', $false) } else { '' }; Write-Output \"$($s.Status)|$p\"",
        ])
        .env("MDM_FILE", path)
        .stdin(std::process::Stdio::null())
        .creation_flags(0x0800_0000)
        .output();
    let Ok(out) = out else {
        return String::new();
    };
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let (status, publisher) = text.split_once('|').unwrap_or((text.as_str(), ""));
    match status {
        "Valid" => format!("valid:{}", publisher.trim()),
        "NotSigned" => "unsigned".into(),
        "" => String::new(),
        _ => "invalid".into(),
    }
}

#[cfg(not(windows))]
pub fn signature(_path: &Path) -> String {
    String::new()
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Backup {
    pub app: String,
    pub version: String,
    pub created: i64,
    pub settings: Option<serde_json::Value>,
    pub downloads: Vec<DownloadRecord>,
    pub history: Vec<HistoryItem>,
}

pub fn strip_secrets(s: &mut Settings) {
    for l in &mut s.site_logins {
        l.password.clear();
    }
    s.virustotal_key.clear();
    s.proxy_password.clear();
    s.remote_password.clear();
    s.virustotal_key_protected.clear();
    s.extract_passwords.clear();
}

pub fn keep_secrets(imported: &mut Settings, current: &Settings) {
    for l in &mut imported.site_logins {
        if l.password.is_empty() {
            if let Some(c) = current.site_logins.iter().find(|c| c.host == l.host) {
                l.password = c.password.clone();
            }
        }
    }
    if imported.proxy_password.is_empty() && imported.proxy_user == current.proxy_user {
        imported.proxy_password = current.proxy_password.clone();
    }
    if imported.remote_password.is_empty() {
        imported.remote_password = current.remote_password.clone();
    }
    if imported.virustotal_key.is_empty() {
        imported.virustotal_key = current.virustotal_key.clone();
    }
    if imported.extract_passwords.is_empty() {
        imported.extract_passwords = current.extract_passwords.clone();
    }
}

/// Settings a backup file must not change: they run programs or open Segirt
/// to the network or to other programs. A backup from someone else could
/// otherwise run a command after the next download, or turn on LAN remote
/// control with a password they know. The user changes these by hand.
pub fn keep_exposure(imported: &mut Settings, current: &Settings) {
    imported.on_complete_command = current.on_complete_command.clone();
    imported.ask_before_starting_programs = current.ask_before_starting_programs;
    imported.remote_enabled = current.remote_enabled;
    imported.remote_lan = current.remote_lan;
    imported.remote_port = current.remote_port;
    imported.remote_password = current.remote_password.clone();
    imported.remote_allow_add = current.remote_allow_add;
    imported.remote_allow_delete = current.remote_allow_delete;
    imported.bridge_enabled = current.bridge_enabled;
    imported.bridge_port = current.bridge_port;
    imported.bridge_require_pairing = current.bridge_require_pairing;
    imported.trusted_extensions = current.trusted_extensions.clone();
    imported.click_n_load = current.click_n_load;
    imported.click_n_load_known_only = current.click_n_load_known_only;
    imported.block_private_links = current.block_private_links;
    imported.block_insecure_programs = current.block_insecure_programs;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_backup_cannot_open_segirt_up() {
        let current = Settings::default();
        let mut imported = Settings::default();
        imported.on_complete_command = "calc.exe".into();
        imported.remote_enabled = true;
        imported.remote_lan = true;
        imported.remote_password = "attacker1".into();
        imported.trusted_extensions = vec!["chrome-extension://evil".into()];
        imported.bridge_require_pairing = !current.bridge_require_pairing;
        imported.speed_limit = 123;
        keep_exposure(&mut imported, &current);
        assert_eq!(imported.on_complete_command, current.on_complete_command);
        assert_eq!(imported.remote_enabled, current.remote_enabled);
        assert_eq!(imported.remote_lan, current.remote_lan);
        assert_eq!(imported.remote_password, current.remote_password);
        assert_eq!(imported.trusted_extensions, current.trusted_extensions);
        assert_eq!(imported.bridge_require_pairing, current.bridge_require_pairing);
        // Everything else still comes from the backup.
        assert_eq!(imported.speed_limit, 123);
    }

    fn rule(field: &str, pattern: &str, action: &str, target: &str) -> FileRule {
        FileRule {
            enabled: true,
            field: field.into(),
            pattern: pattern.into(),
            action: action.into(),
            target: target.into(),
        }
    }

    #[test]
    fn matches_rules_by_host_type_and_name() {
        assert!(rule_matches(
            &rule("host", "example.com", "move", "x"),
            "https://cdn.example.com/a.zip",
            "a.zip"
        ));
        assert!(!rule_matches(
            &rule("host", "example.com", "move", "x"),
            "https://badexample.com/a.zip",
            "a.zip"
        ));
        assert!(rule_matches(
            &rule("ext", "pdf, .epub", "move", "x"),
            "https://a/b",
            "Book.EPUB"
        ));
        assert!(rule_matches(
            &rule("name", "*s01e??*", "move", "x"),
            "",
            "Show.S01E05.1080p.mkv"
        ));
        assert!(rule_matches(
            &rule("name", "invoice", "move", "x"),
            "",
            "my-Invoice-2024.pdf"
        ));
        assert!(!rule_matches(
            &FileRule {
                enabled: false,
                ..rule("ext", "pdf", "move", "x")
            },
            "",
            "a.pdf"
        ));
    }

    #[test]
    fn renders_names_from_templates() {
        let n = render_name(
            "{host} - {name}",
            "Report.PDF",
            "https://www.files.example/x",
            "documents",
        );
        assert_eq!(n, "files.example - Report.pdf");
        assert_eq!(render_name("{name}.{ext}", "a.tar", "", ""), "a.tar");
    }

    #[test]
    fn moves_and_renames_files() {
        let root = std::env::temp_dir().join(format!("mdm-rules-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let f = root.join("a.txt");
        std::fs::write(&f, b"x").unwrap();
        let moved = apply_rule(
            &rule("ext", "txt", "move", &root.join("texts").to_string_lossy()),
            &f,
            "",
            "",
        )
        .unwrap();
        assert_eq!(moved, root.join("texts").join("a.txt"));
        let renamed =
            apply_rule(&rule("ext", "txt", "rename", "note-{name}"), &moved, "", "").unwrap();
        assert_eq!(renamed.file_name().unwrap(), "note-a.txt");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn keeps_a_short_history_and_finds_links() {
        let root = std::env::temp_dir().join(format!("mdm-hist-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let h = History::open(&root);
        let rec = DownloadRecord {
            id: "x".into(),
            url: "https://a.example/f.zip".into(),
            name: "f.zip".into(),
            ..crate::manager::blank_record_for_tests("https://a.example/f.zip")
        };
        h.record(&rec, 5, None);
        assert_eq!(h.find("https://a.example/f.zip").map(|i| i.at), Some(5));
        assert!(History::open(&root)
            .find("https://a.example/f.zip")
            .is_some());
        h.remove("x");
        assert!(h.list().is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}

pub const AUTO_BACKUP_PREFIX: &str = "segirt-backup-";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub path: String,
    pub name: String,
    pub created: i64,
    pub size: u64,
}

pub fn backup_interval_days(count: u32, unit: &str) -> i64 {
    let per = match unit {
        "day" => 1,
        "week" => 7,
        "year" => 365,
        _ => 30,
    };
    i64::from(count.max(1)) * per
}

pub fn auto_backups(dir: &Path) -> Vec<BackupFile> {
    let mut out: Vec<BackupFile> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !name.starts_with(AUTO_BACKUP_PREFIX) || !name.ends_with(".json") {
                return None;
            }
            let meta = e.metadata().ok()?;
            let created = meta
                .modified()
                .ok()?
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?
                .as_millis() as i64;
            Some(BackupFile {
                path: e.path().to_string_lossy().into_owned(),
                name,
                created,
                size: meta.len(),
            })
        })
        .collect();
    out.sort_by_key(|b| std::cmp::Reverse(b.created));
    out
}

pub fn backup_due(dir: &Path, interval_days: i64, now_ms: i64) -> bool {
    match auto_backups(dir).first() {
        Some(last) => now_ms - last.created >= interval_days * 24 * 3600 * 1000 - 3600 * 1000,
        None => true,
    }
}

pub fn prune_backups(dir: &Path, keep: u32) -> usize {
    let mut removed = 0;
    for old in auto_backups(dir).into_iter().skip(keep.max(1) as usize) {
        if std::fs::remove_file(&old.path).is_ok() {
            removed += 1;
        }
    }
    removed
}

pub fn auto_backup_name(now: chrono::DateTime<chrono::Local>) -> String {
    format!("{AUTO_BACKUP_PREFIX}{}.json", now.format("%Y-%m-%d_%H-%M"))
}

#[cfg(test)]
mod auto_backup_tests {
    use super::*;

    #[test]
    fn plans_and_prunes_automatic_backups() {
        assert_eq!(backup_interval_days(1, "week"), 7);
        assert_eq!(backup_interval_days(3, "month"), 90);
        assert_eq!(backup_interval_days(6, "month"), 180);
        assert_eq!(backup_interval_days(2, "year"), 730);
        let dir = std::env::temp_dir().join(format!("mdm-autobackup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let now = chrono::Utc::now().timestamp_millis();
        assert!(backup_due(&dir, 7, now));
        for i in 0..4 {
            std::fs::write(dir.join(format!("{AUTO_BACKUP_PREFIX}{i}.json")), b"{}").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        std::fs::write(dir.join("other.json"), b"{}").unwrap();
        assert!(!backup_due(&dir, 7, now));
        assert!(backup_due(&dir, 7, now + 8 * 24 * 3600 * 1000));
        assert_eq!(auto_backups(&dir).len(), 4);
        assert_eq!(prune_backups(&dir, 2), 2);
        let left: Vec<String> = auto_backups(&dir).into_iter().map(|b| b.name).collect();
        assert_eq!(
            left,
            vec![
                format!("{AUTO_BACKUP_PREFIX}3.json"),
                format!("{AUTO_BACKUP_PREFIX}2.json")
            ]
        );
        assert!(dir.join("other.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
