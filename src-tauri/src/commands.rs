use std::sync::Arc;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

use crate::ipfilter::FilterStatus;
use crate::manager::{BridgeStatus, GlobalStats, Manager, Pending, ProbeInfo, EVT_TOOLS};
use crate::media::{MediaInfo, ToolStatus};
use crate::model::{AddRequest, BrowserCookie, DownloadView};
use crate::settings::Settings;
use crate::torrent::{TorrentDetails, TorrentPreview, TorrentSource};

type Mgr<'a> = State<'a, Arc<Manager>>;
type R<T> = Result<T, String>;

pub const CONFIRM_START: &str = "confirm_start";

fn err(e: impl std::fmt::Display) -> String {
    format!("{e:#}")
}

fn anyhow_err(e: anyhow::Error) -> String {
    format!("{e:#}")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    settings: Settings,
    downloads: Vec<DownloadView>,
    version: String,
    platform: String,
    arch: String,
    data_dir: String,
    tools_dir: String,
}

#[tauri::command]
pub fn get_bootstrap(mgr: Mgr<'_>) -> Bootstrap {
    Bootstrap {
        settings: mgr.settings_copy(),
        downloads: mgr.views(),
        version: env!("CARGO_PKG_VERSION").into(),
        platform: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
        data_dir: mgr.paths.data.to_string_lossy().into_owned(),
        tools_dir: mgr.paths.tools.to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub fn get_downloads(mgr: Mgr<'_>) -> Vec<DownloadView> {
    mgr.views()
}

#[tauri::command]
pub fn get_global_stats(mgr: Mgr<'_>) -> GlobalStats {
    mgr.global_stats()
}

#[tauri::command]
pub async fn probe_url(
    mgr: Mgr<'_>,
    url: String,
    referrer: Option<String>,
    cookies: Option<Vec<BrowserCookie>>,
) -> R<ProbeInfo> {
    Ok(mgr
        .probe_url(&url, referrer, cookies.as_deref().unwrap_or_default())
        .await)
}

#[tauri::command]
pub async fn check_link(
    mgr: Mgr<'_>,
    url: String,
    referrer: Option<String>,
    cookies: Option<Vec<BrowserCookie>>,
) -> R<ProbeInfo> {
    Ok(mgr
        .check_link(&url, referrer, cookies.as_deref().unwrap_or_default())
        .await)
}

#[tauri::command]
pub async fn scan_page(
    mgr: Mgr<'_>,
    url: String,
    referrer: Option<String>,
    cookies: Option<Vec<BrowserCookie>>,
    timeout: Option<u64>,
) -> R<crate::crawl::PageScan> {
    mgr.scan_page(
        &url,
        referrer,
        cookies.as_deref().unwrap_or_default(),
        timeout.unwrap_or(25),
    )
    .await
    .map_err(err)
}

#[tauri::command]
pub async fn media_probe(
    mgr: Mgr<'_>,
    url: String,
    cookies: Option<Vec<BrowserCookie>>,
    referrer: Option<String>,
    user_agent: Option<String>,
) -> R<MediaInfo> {
    let settings = mgr.settings();
    let cookie_file = match cookies.filter(|c| !c.is_empty()) {
        Some(c) => {
            let p = mgr
                .paths
                .cookies
                .join(format!("probe-{}.txt", uuid::Uuid::new_v4()));
            crate::media::write_cookie_file(&p, &c).map_err(anyhow_err)?;
            Some(p)
        }
        None => None,
    };
    let res = mgr
        .tools
        .probe_stream(
            &url,
            cookie_file.as_deref(),
            &settings.cookies_from_browser,
            referrer.as_deref(),
            user_agent.as_deref(),
        )
        .await
        .map_err(anyhow_err);
    if let Some(p) = cookie_file {
        let _ = std::fs::remove_file(p);
    }
    res
}

#[tauri::command]
pub async fn archive_list(
    mgr: Mgr<'_>,
    url: String,
    referrer: Option<String>,
    cookies: Option<Vec<BrowserCookie>>,
) -> R<crate::remote_archive::Listing> {
    mgr.list_archive(&url, referrer, cookies.as_deref().unwrap_or_default())
        .await
        .map_err(anyhow_err)
}

#[tauri::command]
pub async fn torrent_inspect(
    mgr: Mgr<'_>,
    source: String,
    file: Option<String>,
) -> R<TorrentPreview> {
    let engine = mgr.torrent_engine().await.map_err(anyhow_err)?;
    let src = match file.filter(|f| !f.is_empty()) {
        Some(f) => TorrentSource::File(f.into()),
        None => TorrentSource::Url(source.trim().to_string()),
    };
    engine.inspect(&src).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn add_download(mgr: Mgr<'_>, request: AddRequest) -> R<String> {
    mgr.add(request).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn pause_download(mgr: Mgr<'_>, id: String) -> R<()> {
    mgr.pause(&id).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn resume_download(mgr: Mgr<'_>, id: String) -> R<()> {
    mgr.resume(&id).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn remove_download(
    mgr: Mgr<'_>,
    id: String,
    delete_files: bool,
    shred: Option<bool>,
) -> R<()> {
    mgr.remove_with(&id, delete_files, shred)
        .await
        .map_err(anyhow_err)
}

#[tauri::command]
pub async fn remove_downloads(
    mgr: Mgr<'_>,
    ids: Vec<String>,
    delete_files: bool,
    shred: Option<bool>,
) -> R<usize> {
    let mut removed = 0;
    for id in ids {
        if mgr.remove_with(&id, delete_files, shred).await.is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

#[tauri::command]
pub async fn shred_drive(dir: String) -> Option<bool> {
    tauri::async_runtime::spawn_blocking(move || crate::shred::is_ssd(std::path::Path::new(&dir)))
        .await
        .ok()
        .flatten()
}

#[tauri::command]
pub async fn pause_all(mgr: Mgr<'_>) -> R<()> {
    mgr.pause_all().await;
    Ok(())
}

#[tauri::command]
pub async fn resume_all(mgr: Mgr<'_>) -> R<()> {
    mgr.resume_all().await;
    Ok(())
}

#[tauri::command]
pub fn clear_finished(mgr: Mgr<'_>) {
    mgr.clear_finished();
}

#[tauri::command]
pub fn set_threads(mgr: Mgr<'_>, id: String, threads: u32) -> R<()> {
    mgr.set_threads(&id, threads).map_err(anyhow_err)
}

#[tauri::command]
pub fn set_speed_limit(mgr: Mgr<'_>, id: String, kib: u64) -> R<()> {
    mgr.set_speed_limit(&id, kib).map_err(anyhow_err)
}

#[tauri::command]
pub async fn set_expected_hash(mgr: Mgr<'_>, id: String, hash: Option<String>) -> R<()> {
    mgr.set_expected_hash(&id, hash).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn open_file(
    app: AppHandle,
    mgr: Mgr<'_>,
    id: String,
    confirmed: Option<bool>,
) -> R<()> {
    mgr.open_check(&id, confirmed == Some(true))
        .map_err(|e| e.to_string())?;
    let path = mgr.file_path(&id).map_err(anyhow_err)?;
    let s = mgr.settings();
    if (s.ask_before_opening_files
        || (crate::security::risky_to_open(&path) && s.ask_before_starting_programs))
        && confirmed != Some(true)
    {
        return Err(CONFIRM_START.into());
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub fn show_in_folder(app: AppHandle, mgr: Mgr<'_>, id: String) -> R<()> {
    let path = mgr.file_path(&id).map_err(anyhow_err)?;
    if path.is_dir() {
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)
            .map_err(err)
    } else {
        app.opener().reveal_item_in_dir(path).map_err(err)
    }
}

#[tauri::command]
pub async fn share_to_phone(mgr: Mgr<'_>, id: String) -> R<crate::phoneshare::Shared> {
    let rec = mgr.record(&id).map_err(anyhow_err)?;
    if rec.status != crate::model::Status::Completed {
        return Err("only finished downloads can be sent to a phone".into());
    }
    mgr.open_check(&id, false).map_err(anyhow_err)?;
    let path = mgr.file_path(&id).map_err(anyhow_err)?;
    crate::phoneshare::share(path).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn stop_phone_share() {
    crate::phoneshare::stop();
}

#[tauri::command]
pub fn drag_out(mgr: Mgr<'_>, window: tauri::WebviewWindow, ids: Vec<String>) -> R<usize> {
    let files: Vec<std::path::PathBuf> = ids
        .iter()
        .filter(|id| {
            mgr.record(id)
                .is_ok_and(|r| r.status == crate::model::Status::Completed)
        })
        .filter(|id| mgr.open_check(id, false).is_ok())
        .filter_map(|id| mgr.file_path(id).ok())
        .filter(|p| p.exists())
        .collect();
    let count = files.len();
    if count > 0 {
        crate::dragout::start(&window, files).map_err(anyhow_err)?;
    }
    Ok(count)
}

#[tauri::command]
pub fn drag_out_supported() -> bool {
    crate::dragout::supported()
}

/// The user's answer to "a game started": "pause", "slow" or "keep" (remembered for that game).
#[tauri::command]
pub fn share_game_choice(mgr: Mgr<'_>, choice: String) {
    mgr.inner().game_choice(&choice);
}

/// Opens the web page a download came from (to start it again when its link expired).
#[tauri::command]
pub fn open_source_page(app: AppHandle, mgr: Mgr<'_>, id: String) -> R<()> {
    let rec = mgr.record(&id).map_err(anyhow_err)?;
    let page = rec
        .referrer
        .filter(|p| crate::util::web_link(p))
        .or(rec.source_url.filter(|p| crate::util::web_link(p)))
        .ok_or("the page this download came from is not known")?;
    app.opener().open_url(page, None::<&str>).map_err(err)
}

#[tauri::command]
pub fn open_path(app: AppHandle, path: String) -> R<()> {
    app.opener().open_path(path, None::<&str>).map_err(err)
}

#[tauri::command]
pub fn language_list() -> Vec<crate::i18n::LanguageInfo> {
    crate::i18n::list()
}

#[tauri::command]
pub fn language_strings(code: String) -> std::collections::HashMap<String, String> {
    crate::i18n::strings(&code)
}

#[tauri::command]
pub fn language_reload() -> Vec<crate::i18n::LanguageInfo> {
    crate::i18n::reload();
    crate::i18n::list()
}

#[tauri::command]
pub fn language_folder(app: AppHandle) -> R<String> {
    let dir = crate::i18n::dir().ok_or("The language folder was not found")?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(err)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_url(app: AppHandle, url: String) -> R<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only web links can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[tauri::command]
pub async fn torrent_details(mgr: Mgr<'_>, id: String) -> R<TorrentDetails> {
    mgr.torrent_details(&id).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn smartscreen_status() -> String {
    tauri::async_runtime::spawn_blocking(crate::security::smartscreen_status)
        .await
        .unwrap_or("unsupported")
        .to_string()
}

#[tauri::command]
pub async fn virustotal_open(app: tauri::AppHandle, mgr: Mgr<'_>, id: String) -> R<String> {
    use tauri_plugin_opener::OpenerExt;
    let path = mgr.file_path(&id).map_err(anyhow_err)?;
    if !path.is_file() {
        return Err("this download is a folder; VirusTotal checks one file at a time".into());
    }
    if path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("part"))
    {
        return Err("the download has not finished yet; check it with VirusTotal once it has".into());
    }
    let sha = tauri::async_runtime::spawn_blocking(move || crate::virustotal::sha256_file(&path))
        .await
        .map_err(err)?
        .map_err(anyhow_err)?;
    app.opener()
        .open_url(
            format!("https://www.virustotal.com/gui/file/{sha}"),
            None::<&str>,
        )
        .map_err(err)?;
    Ok(sha)
}

#[tauri::command]
pub async fn virustotal_check(
    mgr: Mgr<'_>,
    id: String,
    upload: bool,
) -> R<crate::virustotal::VtResult> {
    let key = mgr.settings().virustotal_key.clone();
    if key.is_empty() {
        return Err("add your VirusTotal API key in Settings → VirusTotal first".into());
    }
    let path = mgr.file_path(&id).map_err(anyhow_err)?;
    if !path.is_file() {
        return Err("this download is a folder; VirusTotal checks one file at a time".into());
    }
    if path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("part"))
    {
        return Err("the download has not finished yet; check it with VirusTotal once it has".into());
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let hashed = path.clone();
    let sha = tauri::async_runtime::spawn_blocking(move || crate::virustotal::sha256_file(&hashed))
        .await
        .map_err(err)?
        .map_err(anyhow_err)?;
    let client = mgr.api();
    let result = if upload {
        crate::virustotal::upload(&client, &key, &path, &sha, &name).await
    } else {
        crate::virustotal::lookup(&client, &key, &sha, &name).await
    };
    result.map_err(anyhow_err)
}

#[tauri::command]
pub async fn tor_detect() -> Option<String> {
    crate::tor::detect().await
}

#[tauri::command]
pub async fn tor_check(proxy: String) -> R<crate::tor::TorCheck> {
    crate::tor::check(&proxy).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn stop_all(mgr: Mgr<'_>) -> R<()> {
    mgr.inner().clone().stop_all().await;
    Ok(())
}

#[tauri::command]
pub async fn set_download_login(
    mgr: Mgr<'_>,
    id: String,
    user: String,
    password: String,
    remember: bool,
) -> R<()> {
    mgr.inner()
        .clone()
        .set_download_login(&id, &user, &password, remember)
        .await
        .map_err(err)
}

#[tauri::command]
pub fn background_store(mgr: Mgr<'_>, path: String) -> R<String> {
    crate::wallpaper::store(&mgr.paths.data, std::path::Path::new(&path))
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(err)
}

#[tauri::command]
pub fn background_data(mgr: Mgr<'_>, path: String) -> Option<String> {
    crate::wallpaper::data_url(&mgr.paths.data, std::path::Path::new(&path))
}

#[tauri::command]
pub fn set_download_meta(mgr: Mgr<'_>, id: String, tags: Vec<String>, note: String) -> R<()> {
    mgr.set_download_meta(&id, tags, note).map_err(anyhow_err)
}

#[tauri::command]
pub fn set_download_category(mgr: Mgr<'_>, ids: Vec<String>, category: Option<String>) -> R<()> {
    mgr.set_download_category(&ids, category)
        .map_err(anyhow_err)
}

#[tauri::command]
pub fn set_download_mirrors(mgr: Mgr<'_>, id: String, mirrors: Vec<String>) -> R<()> {
    mgr.set_download_mirrors(&id, mirrors).map_err(anyhow_err)
}

#[tauri::command]
pub fn download_history(mgr: Mgr<'_>) -> Vec<crate::extras::HistoryItem> {
    mgr.history.list()
}

#[tauri::command]
pub fn download_history_remove(mgr: Mgr<'_>, id: String) {
    mgr.history.remove(&id);
}

#[tauri::command]
pub fn download_history_clear(mgr: Mgr<'_>) {
    mgr.history.clear();
}

/// Where the library's files are now; files moved within the usual folders are found and remembered.
#[tauri::command]
pub async fn library_check(
    app: AppHandle,
    mgr: Mgr<'_>,
    ids: Vec<String>,
) -> R<Vec<crate::library::FileState>> {
    use tauri::Manager as _;
    let m = mgr.inner().clone();
    let mut roots = vec![std::path::PathBuf::from(&m.settings().download_dir)];
    let p = app.path();
    roots.extend(
        [
            p.download_dir(),
            p.desktop_dir(),
            p.document_dir(),
            p.video_dir(),
            p.audio_dir(),
            p.picture_dir(),
        ]
        .into_iter()
        .flatten(),
    );
    tauri::async_runtime::spawn_blocking(move || crate::library::check(&m.history, &ids, &roots))
        .await
        .map_err(err)
}

/// Library files that can probably go: installers of installed programs, extracted archives,
/// big files untouched for months.
#[tauri::command]
pub async fn library_cleanup(mgr: Mgr<'_>) -> R<Vec<crate::library::CleanupItem>> {
    let m = mgr.inner().clone();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || crate::library::cleanup(&m.history, now))
        .await
        .map_err(err)
}

/// Sends the chosen library files to the Recycle Bin (never deletes them outright).
#[tauri::command]
pub async fn library_trash(mgr: Mgr<'_>, ids: Vec<String>) -> R<usize> {
    let m = mgr.inner().clone();
    let (done, failed) =
        tauri::async_runtime::spawn_blocking(move || crate::library::trash(&m.history, &ids))
            .await
            .map_err(err)?;
    if done == 0 && !failed.is_empty() {
        return Err(failed.join("
"));
    }
    Ok(done)
}

#[tauri::command]
pub fn library_rule_hints(mgr: Mgr<'_>) -> Vec<crate::library::RuleHint> {
    let s = mgr.settings();
    crate::library::rule_hints(&mgr.history, &s.file_rules, &s.rule_hints_dismissed)
}

fn library_path(mgr: &Manager, id: &str) -> R<std::path::PathBuf> {
    let item = mgr
        .history
        .get(id)
        .ok_or("this file is no longer in the library")?;
    Ok(item.location())
}

#[tauri::command]
pub fn library_open(app: AppHandle, mgr: Mgr<'_>, id: String, confirmed: Option<bool>) -> R<()> {
    let path = library_path(&mgr, &id)?;
    if !path.exists() {
        return Err("the file is not where it was; it may have been moved or deleted".into());
    }
    let confirmed = confirmed == Some(true);
    // Same checks as opening it from the download list while it is still there.
    if mgr.record(&id).is_ok() {
        mgr.open_check(&id, confirmed).map_err(|e| e.to_string())?;
    }
    let s = mgr.settings();
    if (s.ask_before_opening_files
        || (crate::security::risky_to_open(&path) && s.ask_before_starting_programs))
        && !confirmed
    {
        return Err(CONFIRM_START.into());
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub fn library_reveal(app: AppHandle, mgr: Mgr<'_>, id: String) -> R<()> {
    let path = library_path(&mgr, &id)?;
    if path.is_file() {
        return app.opener().reveal_item_in_dir(path).map_err(err);
    }
    let dir = if path.is_dir() {
        path
    } else {
        path.parent().map(|p| p.to_path_buf()).unwrap_or_default()
    };
    if !dir.is_dir() {
        return Err("that folder no longer exists".into());
    }
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub fn backup_export(mgr: Mgr<'_>, path: String, secrets: bool) -> R<()> {
    mgr.export_backup(std::path::Path::new(&path), secrets)
        .map_err(err)
}

#[tauri::command]
pub fn auto_backups(mgr: Mgr<'_>) -> (String, Vec<crate::extras::BackupFile>) {
    let dir = mgr.auto_backup_dir();
    let list = crate::extras::auto_backups(&dir);
    (dir.to_string_lossy().into_owned(), list)
}

#[tauri::command]
pub fn auto_backup_now(mgr: Mgr<'_>) -> R<crate::extras::BackupFile> {
    mgr.auto_backup_now().map_err(err)
}

#[tauri::command]
pub async fn backup_import(mgr: Mgr<'_>, path: String) -> R<(usize, Settings)> {
    mgr.inner()
        .clone()
        .import_backup(std::path::Path::new(&path))
        .await
        .map_err(err)
}

#[tauri::command]
pub fn captcha_list(mgr: Mgr<'_>) -> Vec<crate::captcha::Request> {
    mgr.captcha_list()
}

#[tauri::command]
pub fn captcha_open(mgr: Mgr<'_>, id: u64) -> R<()> {
    mgr.captcha_open(id).map_err(err)
}

#[tauri::command]
pub fn captcha_dismiss(mgr: Mgr<'_>, id: u64) {
    mgr.captcha_dismiss(id);
}

#[tauri::command]
pub fn extract_download(mgr: Mgr<'_>, id: String) -> R<()> {
    mgr.inner().clone().extract_download(&id).map_err(err)
}

#[tauri::command]
pub fn ask_request(mgr: Mgr<'_>, window: tauri::WebviewWindow) -> Option<(AddRequest, Settings)> {
    let key = crate::askwin::key_of(window.label())?;
    crate::askwin::request(key).map(|r| (r, mgr.settings_copy()))
}

#[tauri::command]
pub fn ask_progress(mgr: Mgr<'_>, window: tauri::WebviewWindow) -> Option<(String, Settings)> {
    let key = crate::askwin::key_of(window.label())?;
    crate::askwin::progress(key).map(|id| (id, mgr.settings_copy()))
}

#[tauri::command]
pub fn ask_confirm(window: tauri::WebviewWindow) -> Option<String> {
    crate::askwin::confirm(crate::askwin::key_of(window.label())?)
}

#[tauri::command]
pub fn open_confirm_window(app: AppHandle, mgr: Mgr<'_>, id: String) -> R<()> {
    mgr.record(&id).map_err(anyhow_err)?;
    crate::askwin::open_confirm(&app, &id);
    Ok(())
}

#[tauri::command]
pub fn ask_started(window: tauri::WebviewWindow) {
    if let Some(key) = crate::askwin::key_of(window.label()) {
        crate::askwin::forget(key);
    }
    let _ = window.set_always_on_top(false);
}

#[tauri::command]
pub fn notice_list() -> Vec<crate::notice::Notice> {
    crate::notice::list()
}

#[tauri::command]
pub fn notice_dismiss(app: AppHandle, id: u64) {
    crate::notice::dismiss(&app, id);
}

#[tauri::command]
pub fn notice_layout(app: AppHandle, height: f64) -> R<()> {
    crate::notice::layout(&app, height).map_err(err)
}

#[tauri::command]
pub fn notice_show_download(app: AppHandle, id: Option<String>, start: bool, report: Option<bool>) {
    crate::show_and_select(
        &app,
        serde_json::json!({ "id": id, "start": start, "report": report.unwrap_or(false) }),
    );
}

/// The download a just-opened main window should select (see show_and_select).
#[tauri::command]
pub fn take_selection() -> Option<Value> {
    crate::take_selection()
}

#[tauri::command]
pub fn find_duplicate(mgr: Mgr<'_>, request: AddRequest) -> Option<crate::model::Duplicate> {
    mgr.find_duplicate(&request)
}

#[tauri::command]
pub async fn torrent_recheck(mgr: Mgr<'_>, id: String) -> R<()> {
    mgr.torrent_recheck(&id).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn torrent_export(mgr: Mgr<'_>, id: String, dest: String) -> R<()> {
    let file = mgr.torrent_file_path(&id).map_err(anyhow_err)?;
    std::fs::copy(file, dest).map(|_| ()).map_err(err)
}

#[tauri::command]
pub async fn create_torrent(
    mgr: Mgr<'_>,
    source: String,
    trackers: Vec<String>,
    piece_kib: Option<u32>,
    save_to: String,
    seed: bool,
) -> R<String> {
    let trackers = trackers
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .collect();
    mgr.create_torrent(
        std::path::PathBuf::from(source),
        trackers,
        piece_kib,
        std::path::PathBuf::from(save_to),
        seed,
    )
    .await
    .map_err(err)
}

#[tauri::command]
pub fn rss_feeds(mgr: Mgr<'_>) -> Vec<crate::manager::FeedView> {
    mgr.rss_views()
}

#[tauri::command]
pub async fn rss_refresh(mgr: Mgr<'_>) -> R<usize> {
    mgr.inner().clone().refresh_rss().await.map_err(anyhow_err)
}

#[tauri::command]
pub fn extract_with_password(mgr: Mgr<'_>, id: String, password: Option<String>) -> R<()> {
    mgr.inner()
        .clone()
        .extract_with_password(&id, password)
        .map_err(anyhow_err)
}

#[tauri::command]
pub async fn site_rule_test(
    mgr: Mgr<'_>,
    rule: crate::settings::SiteRule,
    url: String,
) -> R<crate::crawl::PageScan> {
    mgr.test_site_rule(rule, &url).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn rss_resolve(mgr: Mgr<'_>, url: String) -> R<crate::feeds::ResolvedFeed> {
    crate::feeds::resolve(&mgr.api(), &url)
        .await
        .map_err(anyhow_err)
}

#[tauri::command]
pub async fn discover_feeds(mgr: Mgr<'_>, url: String) -> R<Vec<crate::feeds::FoundFeed>> {
    crate::feeds::discover(&mgr.api(), &url)
        .await
        .map_err(anyhow_err)
}

#[tauri::command]
pub async fn podcast_search(mgr: Mgr<'_>, term: String) -> R<Vec<crate::feeds::Podcast>> {
    crate::feeds::search_podcasts(&mgr.api(), &term)
        .await
        .map_err(anyhow_err)
}

#[tauri::command]
pub async fn rss_download(mgr: Mgr<'_>, feed: String, item: String) -> R<String> {
    mgr.rss_download(&feed, &item).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn rss_mark(mgr: Mgr<'_>, feed: String, item: String) -> R<()> {
    mgr.rss_mark(&feed, &item).map_err(anyhow_err)
}

#[tauri::command]
pub async fn torrent_set_files(mgr: Mgr<'_>, id: String, files: Vec<usize>) -> R<()> {
    mgr.torrent_set_files(&id, files).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn torrent_session_status(mgr: Mgr<'_>) -> R<Value> {
    let running = mgr.global_stats().torrent;
    Ok(json!({
        "status": running.unwrap_or_default(),
        "error": mgr.torrent_error(),
    }))
}

#[tauri::command]
pub async fn start_torrent_engine(mgr: Mgr<'_>) -> R<()> {
    mgr.torrent_engine().await.map(|_| ()).map_err(anyhow_err)
}

#[tauri::command]
pub async fn public_trackers(mgr: Mgr<'_>) -> R<Vec<String>> {
    crate::trackers::fetch_public_trackers(&mgr.api())
        .await
        .map_err(err)
}

#[tauri::command]
pub fn get_settings(mgr: Mgr<'_>) -> Settings {
    mgr.settings_copy()
}

#[tauri::command]
pub async fn save_settings(mgr: Mgr<'_>, settings: Settings) -> R<Settings> {
    mgr.save_settings(settings).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn reset_settings(mgr: Mgr<'_>) -> R<Settings> {
    let current = mgr.settings();
    let fresh = Settings {
        trusted_extensions: current.trusted_extensions.clone(),
        bridge_port: current.bridge_port,
        ..Settings::default()
    };
    mgr.save_settings(fresh).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn apply_category_language(mgr: Mgr<'_>, rename: bool) -> R<usize> {
    mgr.apply_category_language(rename).map_err(anyhow_err)
}

#[tauri::command]
pub async fn tools_status(mgr: Mgr<'_>) -> R<ToolStatus> {
    Ok(mgr.tools.status().await)
}

#[tauri::command]
pub async fn update_ytdlp(app: AppHandle, mgr: Mgr<'_>) -> R<String> {
    mgr.tools
        .install_ytdlp(move |p| {
            let _ = app.emit(EVT_TOOLS, p);
        })
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn install_ffmpeg(app: AppHandle, mgr: Mgr<'_>) -> R<()> {
    mgr.tools
        .install_ffmpeg(
            move |p| {
                let _ = app.emit(EVT_TOOLS, p);
            },
            &tokio_util::sync::CancellationToken::new(),
        )
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn install_deno(app: AppHandle, mgr: Mgr<'_>) -> R<String> {
    mgr.tools
        .install_deno(
            move |p| {
                let _ = app.emit(EVT_TOOLS, p);
            },
            &tokio_util::sync::CancellationToken::new(),
        )
        .await
        .map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReport {
    components: Vec<crate::media::ComponentUpdate>,
    checked_at: i64,
}

#[tauri::command]
pub async fn check_updates(mgr: Mgr<'_>) -> R<UpdateReport> {
    let (ytdlp, ffmpeg, deno) = tokio::join!(
        mgr.tools.ytdlp_update(),
        mgr.tools.ffmpeg_update(),
        mgr.tools.deno_update()
    );
    Ok(UpdateReport {
        components: vec![ytdlp, ffmpeg, deno],
        checked_at: crate::util::now_ms(),
    })
}

#[tauri::command]
pub async fn check_component(mgr: Mgr<'_>, id: String) -> R<crate::media::ComponentUpdate> {
    match id.as_str() {
        "ytdlp" => Ok(mgr.tools.ytdlp_update().await),
        "ffmpeg" => Ok(mgr.tools.ffmpeg_update().await),
        "deno" => Ok(mgr.tools.deno_update().await),
        other => Err(format!("unknown component {other}")),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskSpace {
    free: u64,
    total: u64,
}

#[tauri::command]
pub fn disk_space(mgr: Mgr<'_>, path: Option<String>) -> R<DiskSpace> {
    let mut p =
        std::path::PathBuf::from(path.unwrap_or_else(|| mgr.settings().download_dir.clone()));
    while !p.exists() {
        if !p.pop() {
            break;
        }
    }
    Ok(DiskSpace {
        free: fs4::available_space(&p).map_err(err)?,
        total: fs4::total_space(&p).map_err(err)?,
    })
}

#[tauri::command]
pub async fn reload_ip_filter(mgr: Mgr<'_>) -> R<FilterStatus> {
    Ok(mgr.reload_ip_filter(true).await)
}

#[tauri::command]
pub fn ip_filter_status(mgr: Mgr<'_>) -> FilterStatus {
    mgr.filter_status.lock().clone()
}

#[tauri::command]
pub fn bridge_status(mgr: Mgr<'_>) -> BridgeStatus {
    mgr.bridge.lock().clone()
}

#[tauri::command]
pub fn take_pending(mgr: Mgr<'_>) -> Vec<Pending> {
    mgr.take_pending()
}

#[tauri::command]
pub async fn approve_extension(mgr: Mgr<'_>, origin: String, allow: bool) -> R<Settings> {
    let mut s = mgr.settings_copy();
    s.trusted_extensions.retain(|o| o != &origin);
    if allow {
        s.trusted_extensions.push(origin);
    }
    mgr.save_settings(s).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn remove_extension(mgr: Mgr<'_>, origin: String) -> R<Settings> {
    mgr.uninstall_requests.lock().insert(origin.clone());
    let mut s = mgr.settings_copy();
    s.trusted_extensions.retain(|o| o != &origin);
    mgr.save_settings(s).await.map_err(anyhow_err)
}

#[tauri::command]
pub async fn remove_extension_everywhere(mgr: Mgr<'_>) -> R<Settings> {
    let mut s = mgr.settings_copy();
    {
        let mut pending = mgr.uninstall_requests.lock();
        for o in &s.trusted_extensions {
            pending.insert(o.clone());
        }
        pending.extend(crate::nativehost::known_origins());
    }
    s.trusted_extensions.clear();
    s.extension_setup_done = false;
    let saved = mgr.save_settings(s).await.map_err(anyhow_err)?;
    let data = mgr.paths.data.clone();
    let _ = tokio::task::spawn_blocking(move || crate::nativehost::unregister(&data)).await;
    Ok(saved)
}

#[tauri::command]
pub fn clear_cookies(mgr: Mgr<'_>) -> R<usize> {
    let mut removed = 0;
    if let Ok(dir) = std::fs::read_dir(&mgr.paths.cookies) {
        for entry in dir.flatten() {
            if std::fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

#[tauri::command]
pub async fn find_sha256(mgr: Mgr<'_>, url: String, filename: Option<String>) -> R<Option<Value>> {
    Ok(
        crate::manager::find_sha256(&mgr.api(), &url, filename.as_deref())
            .await
            .map(|(hash, source)| json!({ "hash": hash, "source": source })),
    )
}

#[tauri::command]
pub fn extension_dir(app: AppHandle, firefox: Option<bool>) -> R<String> {
    crate::browsers::extension_folder(&app, firefox.unwrap_or(false))
        .map(|d| d.to_string_lossy().into_owned())
        .map_err(err)
}

#[tauri::command]
pub fn appearance_support() -> crate::appearance::Support {
    crate::appearance::support()
}

#[tauri::command]
pub fn apply_appearance(
    window: tauri::WebviewWindow,
    theme: String,
    transparency: bool,
    material: String,
    tint: Option<[u8; 4]>,
) -> bool {
    crate::appearance::apply(&window, &theme, transparency, &material, tint)
}

#[tauri::command]
pub async fn browser_list() -> Vec<crate::browsers::Browser> {
    tauri::async_runtime::spawn_blocking(crate::browsers::detect)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn setup_extension(
    app: AppHandle,
    mgr: Mgr<'_>,
    browser: String,
    store: Option<bool>,
) -> R<String> {
    mgr.pair_asked.lock().clear();
    tauri::async_runtime::spawn_blocking(move || {
        let b = crate::browsers::detect()
            .into_iter()
            .find(|b| b.id == browser)
            .ok_or_else(|| anyhow::anyhow!("{browser} is not installed"))?;
        let folder = crate::browsers::extension_folder_for(&app, &b)?;
        if store.unwrap_or(false) {
            crate::browsers::open_store(&b)?;
        } else {
            crate::browsers::open_page(&b)?;
        }
        Ok::<_, anyhow::Error>(folder.to_string_lossy().into_owned())
    })
    .await
    .map_err(err)?
    .map_err(err)
}

#[tauri::command]
pub async fn install_firefox_xpi(app: AppHandle, mgr: Mgr<'_>, browser: String) -> R<String> {
    mgr.pair_asked.lock().clear();
    let b = tauri::async_runtime::spawn_blocking(move || {
        crate::browsers::detect()
            .into_iter()
            .find(|b| b.id == browser)
            .ok_or_else(|| anyhow::anyhow!("{browser} is not installed"))
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    let dir = crate::browsers::xpi_dir(&app, &b).map_err(err)?;
    let file = crate::browsers::download_signed_xpi(&mgr.api(), &dir)
        .await
        .map_err(err)?;
    crate::browsers::open_xpi(&b, &file).map_err(err)?;
    Ok(file.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn move_in_queue(mgr: Mgr<'_>, id: String, to: String) -> R<()> {
    mgr.move_in_queue(&id, &to).map_err(anyhow_err)
}

#[tauri::command]
pub fn set_priority(mgr: Mgr<'_>, ids: Vec<String>, priority: i8) -> R<()> {
    mgr.set_priority(&ids, priority).map_err(anyhow_err)
}

/// Windows' default browser (chrome, edge, firefox, brave, opera, operagx), if Segirt knows it.
#[tauri::command]
pub fn default_browser() -> Option<String> {
    crate::browserskin::default_browser().map(str::to_string)
}

/// Moves downloads to a named queue, or back to the main queue with `None` / "main".
#[tauri::command]
pub fn set_queue(mgr: Mgr<'_>, ids: Vec<String>, queue: Option<String>) -> R<()> {
    mgr.set_queue(&ids, queue).map_err(anyhow_err)
}

/// Starts every paused or failed download of a queue; returns how many.
#[tauri::command]
pub async fn queue_start(mgr: Mgr<'_>, queue: String) -> R<usize> {
    mgr.queue_start(&queue).await.map_err(anyhow_err)
}

/// Pauses every running or waiting download of a queue; returns how many.
#[tauri::command]
pub async fn queue_stop(mgr: Mgr<'_>, queue: String) -> R<usize> {
    mgr.queue_stop(&queue).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn power_status(mgr: Mgr<'_>) -> Option<crate::manager::automation::PowerCountdown> {
    mgr.power_countdown()
}

#[tauri::command]
pub fn power_cancel(mgr: Mgr<'_>) {
    mgr.cancel_power_action();
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsPresetView {
    id: &'static str,
    name: &'static str,
    servers: String,
    note: &'static str,
}

#[tauri::command]
pub fn dns_presets() -> Vec<DnsPresetView> {
    crate::net::DNS_PRESETS
        .iter()
        .map(|p| DnsPresetView {
            id: p.id,
            name: p.name,
            servers: p.servers.join(", "),
            note: p.note,
        })
        .collect()
}

#[tauri::command]
pub async fn dns_test(targets: Vec<crate::net::DnsTestTarget>) -> Vec<crate::net::DnsTestResult> {
    crate::net::test_dns(targets).await
}

#[tauri::command]
pub async fn proxy_test(settings: Settings) -> R<crate::net::ProxyCheck> {
    let client = crate::manager::build_engine_client(&settings.normalized());
    crate::net::test_proxy(client).await.map_err(anyhow_err)
}

#[tauri::command]
pub fn qr_svg(text: String) -> R<String> {
    let code = qrcode::QrCode::new(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(180, 180)
        .quiet_zone(true)
        .build())
}

#[tauri::command]
pub fn network_adapters() -> Vec<crate::net::Adapter> {
    crate::net::adapters()
}

#[tauri::command]
pub fn remote_status() -> crate::remote::RemoteStatus {
    crate::remote::status()
}

/// A new pairing link and its QR code. The device secret is in the link's
/// `#fragment`, which the phone's browser never sends over the network.
#[tauri::command]
pub fn remote_pair() -> R<serde_json::Value> {
    let status = crate::remote::status();
    let Some(base) = status.addresses.first().cloned().filter(|_| status.running) else {
        return Err("turn on remote control first".into());
    };
    let (id, secret) = crate::remote_devices::pair();
    let url = format!("{base}/#pair={id}.{secret}");
    let svg = qr_svg(url.clone())?;
    Ok(serde_json::json!({ "id": id, "url": url, "svg": svg }))
}

#[tauri::command]
pub fn remote_devices() -> Vec<crate::remote_devices::DeviceView> {
    crate::remote_devices::list()
}

#[tauri::command]
pub fn remote_revoke(id: String) -> bool {
    crate::remote_devices::revoke(&id)
}

#[tauri::command]
pub fn remote_new_password() -> String {
    const CHARS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let a = uuid::Uuid::new_v4().as_u128();
    let b = uuid::Uuid::new_v4().as_u128();
    (0..14)
        .map(|i| {
            let n = if i < 7 {
                a >> (i * 16)
            } else {
                b >> ((i - 7) * 16)
            };
            CHARS[(n % CHARS.len() as u128) as usize] as char
        })
        .collect()
}

#[tauri::command]
pub async fn login_test(mgr: Mgr<'_>, login: crate::settings::SiteLogin) -> R<u16> {
    mgr.test_login(login).await.map_err(anyhow_err)
}
