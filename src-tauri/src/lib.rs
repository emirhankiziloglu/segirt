#[doc(hidden)]
pub mod bench;
mod appearance;
mod askwin;
mod bridge;
mod browsers;
mod browserskin;
mod captcha;
mod clicknload;
mod clipboard;
mod commands;
mod crawl;
mod datacap;
mod dragout;
mod engine;
mod extras;
mod hostlimits;
mod i18n;
mod ipfilter;
mod library;
mod manager;
mod media;
mod model;
pub mod nativehost;
mod net;
mod notice;
mod phoneshare;
pub mod packaged;
mod portable;
mod protection;
mod remote_archive;
mod resolver;
mod secret;
mod security;
mod settings;
mod share;
mod shred;
mod spinner;
mod tor;
mod torrent;
mod trackers;
mod tray;
mod unpack;
mod update;
mod util;
mod virustotal;
mod wallpaper;

use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager as _, RunEvent, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

use manager::{Manager, Pending};
use model::AddRequest;

/// Where the main window was when it was closed to the tray: position, size, maximized.
type Place = (tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>, bool);
static MAIN_PLACE: std::sync::Mutex<Option<Place>> = std::sync::Mutex::new(None);

/// The main window, built from its tauri.conf.json definition when it does not exist.
///
/// Closing to the tray closes the window for real instead of hiding it: a hidden window keeps its
/// WebView2 processes (300+ MB) while Segirt sits in the tray all day, whereas the download engine
/// itself needs about 50 MB. Opening it again takes a moment longer and puts it back where it was.
pub fn main_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window("main") {
        return Some(w);
    }
    let config = app.config().app.windows.iter().find(|w| w.label == "main")?.clone();
    let w = match tauri::WebviewWindowBuilder::from_config(app, &config).and_then(|b| b.build()) {
        Ok(w) => w,
        Err(e) => {
            tracing::warn!("could not open the main window: {e}");
            return None;
        }
    };
    if let Some(mgr) = app.try_state::<Arc<Manager>>() {
        appearance::apply_settings(&w, &mgr.settings());
    }
    // The main window draws its own title bar (decorations: false in tauri.conf.json).
    #[cfg(windows)]
    notice::round_corners(&w);
    let place = MAIN_PLACE.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some((position, size, maximized)) = place {
        let _ = w.set_size(size);
        let _ = w.set_position(position);
        if maximized {
            let _ = w.maximize();
        }
    }
    // A new webview starts visible at normal memory use.
    WEBVIEW_ACTIVE.store(true, std::sync::atomic::Ordering::SeqCst);
    Some(w)
}

/// Set while a thread is building the main window, so a second click does not build another.
static BUILDING_MAIN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        reveal_main_window(app, &w);
        return;
    }
    // Building a webview window in an event handler (the tray icon, its menu) or in a synchronous
    // command (a notice's "show") deadlocks on Windows: WebView2 needs the very event loop that is
    // waiting (tauri's WebviewWindowBuilder::build docs). That froze Segirt when it was opened from
    // the tray. The window is built on a thread of its own instead.
    if BUILDING_MAIN.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(w) = main_window(&app) {
            reveal_main_window(&app, &w);
        }
        BUILDING_MAIN.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

fn reveal_main_window(app: &AppHandle, w: &tauri::WebviewWindow) {
    set_webview_active(app, true);
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    report_visibility(app, true);
}

/// A download to select in a main window that was opened for it and is still loading.
static PENDING_SELECT: std::sync::Mutex<Option<serde_json::Value>> = std::sync::Mutex::new(None);

/// Opens the main window on a download. A window created just now is still loading and would miss
/// the event, so it picks the selection up itself when it starts (take_selection).
pub fn show_and_select(app: &AppHandle, payload: serde_json::Value) {
    let created = app.get_webview_window("main").is_none();
    show_main_window(app);
    if created {
        *PENDING_SELECT.lock().unwrap_or_else(|e| e.into_inner()) = Some(payload);
    } else {
        let _ = app.emit_to("main", "app://select", payload);
    }
}

/// The selection a just-opened main window was opened for, once.
pub fn take_selection() -> Option<serde_json::Value> {
    PENDING_SELECT.lock().unwrap_or_else(|e| e.into_inner()).take()
}

pub fn report_visibility(app: &AppHandle, shown: bool) {
    let _ = app.emit("main-visibility", shown);
    set_webview_active(app, shown);
}

static WEBVIEW_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

fn set_webview_active(app: &AppHandle, active: bool) {
    if WEBVIEW_ACTIVE.swap(active, std::sync::atomic::Ordering::SeqCst) == active {
        return;
    }
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    #[cfg(windows)]
    let _ = window.with_webview(move |w| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;
        let controller = w.controller();
        unsafe {
            let _ = controller.SetIsVisible(active);
            if let Ok(core) = controller
                .CoreWebView2()
                .and_then(|c| c.cast::<ICoreWebView2_19>())
            {
                let _ = core.SetMemoryUsageTargetLevel(if active {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                });
            }
        }
    });
    #[cfg(not(windows))]
    let _ = window;
}

fn is_web_link(lower: &str) -> bool {
    ["http://", "https://"]
        .iter()
        .any(|p| lower.starts_with(p) && lower.len() > p.len())
}

fn handle_args(app: &AppHandle, args: impl IntoIterator<Item = String>) {
    let Some(mgr) = app.try_state::<Arc<Manager>>() else {
        return;
    };
    for arg in args {
        let lower = arg.to_ascii_lowercase();
        if lower == "--setup-extensions" {
            mgr.push_pending(Pending::SetupExtensions);
        } else if lower.starts_with("magnet:") {
            mgr.push_pending(Pending::Add {
                request: Box::new(AddRequest {
                    url: arg,
                    kind: Some("torrent".into()),
                    ..Default::default()
                }),
            });
        } else if lower.ends_with(".torrent") && std::path::Path::new(&arg).is_file() {
            mgr.push_pending(Pending::OpenTorrent { path: arg });
        } else if is_web_link(&lower) {
            mgr.push_pending(Pending::Add {
                request: Box::new(AddRequest {
                    url: arg,
                    ..Default::default()
                }),
            });
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,librqbit=warn,librqbit_dht=warn".into()),
        )
        .try_init();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let args: Vec<String> = argv.into_iter().skip(1).collect();
            // "segirt.exe --quit" (the installer, before it replaces the files): close cleanly. In the
            // tray Segirt has no window the installer could ask to close.
            if args.iter().any(|a| a.eq_ignore_ascii_case("--quit")) {
                app.exit(0);
                return;
            }
            show_main_window(app);
            handle_args(app, args);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .setup(|app| {
            // --quit with no Segirt running: nothing to close.
            if std::env::args().any(|a| a.eq_ignore_ascii_case("--quit")) {
                std::process::exit(0);
            }
            let handle = app.handle().clone();
            if let Ok(dir) = handle.path().resource_dir() {
                i18n::set_dir(dir.join("lang"));
            }
            let mgr = Manager::new(handle.clone())?;
            app.manage(mgr.clone());
            let settings = mgr.settings_copy();
            if portable::dir().is_none() {
                use tauri_plugin_autostart::ManagerExt;
                // Packaged (Microsoft Store) builds use the manifest's startup task, not the Run key.
                let enabled = match packaged::startup_enabled() {
                    Some(on) => Ok(on),
                    None => handle.autolaunch().is_enabled(),
                };
                if let Ok(on) = enabled {
                    if on != settings.launch_at_startup {
                        let mut synced = settings.clone();
                        synced.launch_at_startup = on;
                        let m = mgr.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = m.save_settings(synced).await;
                        });
                    }
                }
            }
            tray::create(&handle, &settings.language)?;
            tray::start_animation(&handle);
            // Started minimized, the window is not even created until it is opened from the tray.
            let minimized =
                std::env::args().any(|a| a == "--minimized") || settings.start_minimized;
            if !minimized {
                show_main_window(&handle);
            }
            bridge::restart(mgr.clone());
            update::clean_up();
            tauri::async_runtime::spawn(check_for_updates(mgr.clone()));
            clicknload::restart(mgr.clone());
            tauri::async_runtime::spawn(mgr.clone().background());
            handle_args(&handle, std::env::args().skip(1));

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { .. } => {
                    // To the tray: the window closes for real (see main_window) and the app keeps
                    // running, because ExitRequested is turned down below. Its place is kept.
                    let mgr = window.state::<Arc<Manager>>();
                    if mgr.settings().close_to_tray {
                        if let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) {
                            let maximized = window.is_maximized().unwrap_or(false);
                            *MAIN_PLACE.lock().unwrap_or_else(|e| e.into_inner()) =
                                Some((position, size, maximized));
                        }
                    }
                }
                WindowEvent::Destroyed => {
                    WEBVIEW_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
                    let _ = window.app_handle().emit("main-visibility", false);
                }
                WindowEvent::Resized(_) | WindowEvent::Focused(_) => {
                    let shown = window.is_visible().unwrap_or(true)
                        && !window.is_minimized().unwrap_or(false);
                    report_visibility(window.app_handle(), shown);
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap,
            commands::get_downloads,
            commands::get_global_stats,
            commands::probe_url,
            commands::archive_list,
            commands::check_link,
            commands::scan_page,
            commands::reset_settings,
            commands::virustotal_open,
            commands::site_rule_test,
            commands::auto_backups,
            commands::auto_backup_now,
            commands::extract_with_password,
            commands::media_probe,
            commands::torrent_inspect,
            commands::add_download,
            commands::pause_download,
            commands::resume_download,
            commands::remove_download,
            commands::remove_downloads,
            commands::shred_drive,
            commands::pause_all,
            commands::resume_all,
            commands::clear_finished,
            commands::set_threads,
            commands::set_speed_limit,
            commands::set_expected_hash,
            commands::open_file,
            commands::show_in_folder,
            commands::drag_out,
            commands::drag_out_supported,
            commands::open_path,
            commands::open_source_page,
            commands::take_selection,
            commands::share_game_choice,
            commands::language_list,
            commands::language_strings,
            commands::language_reload,
            commands::language_folder,
            commands::open_url,
            commands::torrent_details,
            commands::torrent_set_files,
            commands::torrent_session_status,
            commands::start_torrent_engine,
            commands::public_trackers,
            commands::get_settings,
            commands::save_settings,
            commands::apply_category_language,
            commands::tools_status,
            commands::update_ytdlp,
            commands::install_deno,
            commands::install_ffmpeg,
            commands::check_updates,
            commands::check_component,
            commands::disk_space,
            commands::reload_ip_filter,
            commands::ip_filter_status,
            commands::bridge_status,
            commands::take_pending,
            commands::approve_extension,
            commands::remove_extension,
            commands::remove_extension_everywhere,
            commands::clear_cookies,
            commands::find_sha256,
            commands::extension_dir,
            commands::browser_list,
            commands::extension_seen,
            commands::setup_extension,
            commands::install_firefox_xpi,
            commands::appearance_support,
            commands::apply_appearance,
            commands::move_in_queue,
            commands::set_priority,
            commands::set_queue,
            commands::default_browser,
            commands::queue_start,
            commands::queue_stop,
            commands::power_status,
            commands::power_cancel,
            commands::smartscreen_status,
            commands::torrent_recheck,
            commands::find_duplicate,
            commands::notice_list,
            commands::ask_request,
            commands::extract_download,
            commands::captcha_list,
            commands::set_download_meta,
            commands::set_download_mirrors,
            commands::set_download_category,
            commands::download_history,
            commands::download_history_remove,
            commands::download_history_clear,
            commands::library_check,
            commands::library_open,
            commands::library_reveal,
            commands::library_cleanup,
            commands::library_trash,
            commands::library_rule_hints,
            commands::backup_export,
            commands::backup_import,
            commands::background_store,
            commands::background_data,
            commands::stop_all,
            commands::set_download_login,
            commands::tor_detect,
            commands::tor_check,
            commands::dns_presets,
            commands::dns_test,
            commands::proxy_test,
            commands::network_adapters,
            commands::qr_svg,
            commands::update_status,
            commands::update_check,
            commands::update_install,
            commands::share_to_phone,
            commands::stop_phone_share,
            commands::login_test,
            commands::virustotal_check,
            commands::captcha_open,
            commands::captcha_dismiss,
            commands::ask_started,
            commands::ask_progress,
            commands::ask_confirm,
            commands::open_confirm_window,
            commands::notice_dismiss,
            commands::notice_layout,
            commands::notice_show_download,
            commands::torrent_export,
            commands::create_torrent,
            commands::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Segirt");

    app.run(|app, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            let args = urls.into_iter().map(|u| {
                u.to_file_path()
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_else(|_| u.to_string())
            });
            handle_args(app, args);
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_main_window(app),
        RunEvent::ExitRequested { api, code, .. } => {
            if code.is_none() {
                if let Some(mgr) = app.try_state::<Arc<Manager>>() {
                    if mgr.settings().close_to_tray {
                        api.prevent_exit();
                    }
                }
            }
        }
        RunEvent::Exit => {
            // Last resort: whatever else might still hold the process, it ends 10 s after it was
            // asked to (the download list is saved at the start of the shutdown).
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_secs(10));
                std::process::exit(0);
            });
            if let Some(mgr) = app.try_state::<Arc<Manager>>() {
                let mgr = mgr.inner().clone();
                tauri::async_runtime::block_on(async move { mgr.shutdown().await });
            }
        }
        _ => {}
    });
}

/// Looks for a newer Segirt a little after startup and then once a day, when
/// the setting allows it and this copy can update itself (the Store updates
/// its own copies). A newer version is told once per version.
async fn check_for_updates(mgr: Arc<Manager>) {
    tokio::time::sleep(std::time::Duration::from_secs(20)).await;
    let mut told: Option<String> = None;
    loop {
        let view = update::view();
        if mgr.settings().check_updates_on_startup && matches!(view.how, "setup" | "portable") {
            if let Ok(true) = update::check(&mgr.api()).await {
                let latest = update::view().latest.unwrap_or_default();
                if told.as_deref() != Some(latest.as_str()) {
                    mgr.toast(
                        "info",
                        format!("Segirt {latest} is available. Settings → About → Update."),
                    );
                    told = Some(latest);
                }
            }
        }
        tokio::time::sleep(std::time::Duration::from_secs(24 * 3600)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spots_web_links_on_the_command_line() {
        assert!(is_web_link("https://example.com/file.zip"));
        assert!(is_web_link("http://a"));
        assert!(!is_web_link("https://"));
        assert!(!is_web_link("magnet:?xt=urn:btih:abc"));
        assert!(!is_web_link(r"c:\files\a.torrent"));
        assert!(!is_web_link("--minimized"));
    }
}
