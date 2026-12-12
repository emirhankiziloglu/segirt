use std::path::Path;
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

use crate::manager::{BridgeStatus, Manager, Pending};
use crate::model::AddRequest;

const EXTENSION_SCHEMES: [&str; 4] = [
    "chrome-extension://",
    "moz-extension://",
    "safari-web-extension://",
    "extension://",
];

/// File in the data folder that holds the bridge token.
pub const TOKEN_FILE: &str = "bridge-token";
/// Header a paired extension sends the token in.
pub const TOKEN_HEADER: &str = "x-segirt-token";

/// The bridge only checks the `Origin` header, which any program on this
/// computer (another Windows user too) can fake. A paired extension also
/// sends this token. It gets it from the native messaging host, which the
/// browser lets only the allowed extensions start, and which reads it from
/// this user's own data folder.
pub fn load_or_create_token(data: &Path) -> String {
    let path = data.join(TOKEN_FILE);
    if let Ok(t) = std::fs::read_to_string(&path) {
        let t = t.trim();
        if t.len() >= 32 && t.chars().all(|c| c.is_ascii_hexdigit()) {
            return t.to_string();
        }
    }
    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let _ = std::fs::create_dir_all(data);
    if let Err(e) = crate::util::write_durable(&path, token.as_bytes()) {
        tracing::warn!("could not save the bridge token: {e}");
    }
    crate::secret::restrict_file(&path);
    token
}

fn token_ok(mgr: &Manager, headers: &HeaderMap) -> bool {
    headers
        .get(TOKEN_HEADER)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|t| crate::util::same_secret(t.trim(), &mgr.bridge_token))
}

/// A paired extension that did not send the token (or sent an old one).
/// Without pairing required, the bridge stays open as the user chose.
fn token_missing(mgr: &Manager, origin: Option<&str>, headers: &HeaderMap) -> bool {
    mgr.settings().bridge_require_pairing && paired(mgr, origin) && !token_ok(mgr, headers)
}

fn origin(headers: &HeaderMap) -> Option<String> {
    headers
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim_end_matches('/').to_string())
}

fn is_extension(origin: &str) -> bool {
    EXTENSION_SCHEMES.iter().any(|s| origin.starts_with(s))
}

pub fn restart(mgr: Arc<Manager>) {
    let token = CancellationToken::new();
    {
        let mut current = mgr.bridge_cancel.lock();
        current.cancel();
        *current = token.clone();
    }
    let settings = mgr.settings();
    if !settings.bridge_enabled {
        *mgr.bridge.lock() = BridgeStatus {
            running: false,
            port: settings.bridge_port,
            error: None,
        };
        return;
    }
    tauri::async_runtime::spawn(serve(mgr, settings.bridge_port, token));
}

async fn serve(mgr: Arc<Manager>, port: u16, cancel: CancellationToken) {
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) => {
            *mgr.bridge.lock() = BridgeStatus {
                running: false,
                port,
                error: Some(format!("could not listen on 127.0.0.1:{port}: {e}")),
            };
            return;
        }
    };
    *mgr.bridge.lock() = BridgeStatus {
        running: true,
        port,
        error: None,
    };
    let app = Router::new()
        .route("/api/ping", get(ping).post(ping))
        .route("/api/pair", post(pair))
        .route("/api/download", post(download))
        .route("/api/sizes", post(sizes))
        .route("/api/batch", post(batch))
        .route("/api/activity", post(activity))
        .layer(middleware::from_fn_with_state(mgr.clone(), guard))
        .with_state(mgr.clone());
    let result = axum::serve(listener, app)
        .with_graceful_shutdown(cancel.clone().cancelled_owned())
        .await;
    let mut status = mgr.bridge.lock();
    if status.port == port {
        status.running = false;
        if let Err(e) = result {
            status.error = Some(e.to_string());
        }
    }
}

async fn guard(State(mgr): State<Arc<Manager>>, req: Request, next: Next) -> Response {
    let origin = origin(req.headers());
    if let Some(o) = &origin {
        if !is_extension(o) {
            return (StatusCode::FORBIDDEN, Json(json!({ "error": "forbidden" }))).into_response();
        }
    }
    let (method, path) = (req.method().clone(), req.uri().path().to_string());
    // Ping and pair work without the token: they are how an extension finds
    // Segirt and asks to be paired. Everything else needs it.
    let open = matches!(path.as_str(), "/api/ping" | "/api/pair");
    let mut resp = if req.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else if !open && token_missing(&mgr, origin.as_deref(), req.headers()) {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "token_required" })),
        )
            .into_response()
    } else {
        next.run(req).await
    };
    tracing::debug!(
        "bridge {method} {path} from {} -> {}",
        origin.as_deref().unwrap_or("no origin"),
        resp.status().as_u16()
    );
    if let Some(o) = origin.and_then(|o| HeaderValue::from_str(&o).ok()) {
        let h = resp.headers_mut();
        h.insert("access-control-allow-origin", o);
        h.insert(
            "access-control-allow-methods",
            HeaderValue::from_static("GET, POST, OPTIONS"),
        );
        h.insert(
            "access-control-allow-headers",
            HeaderValue::from_static("content-type, x-segirt-token"),
        );
        h.insert("vary", HeaderValue::from_static("origin"));
    }
    resp
}

/// Which browser a request comes from, as far as its user agent tells. Brave,
/// Chromium and most others send Chrome's user agent and count as "chrome".
pub fn browser_family(ua: &str) -> &'static str {
    if ua.contains("Firefox/") {
        "firefox"
    } else if ua.contains("Edg/") {
        "edge"
    } else if ua.contains("OPR/") {
        "opera"
    } else if ua.contains("Vivaldi/") {
        "vivaldi"
    } else {
        "chrome"
    }
}

/// A paired extension without the token gets it from the native host, which
/// works only while the browser's registry key points at this copy. When that
/// registration was lost (another Segirt copy removed it, a cleaner deleted
/// the key), write it again; the extension asks once more on its next ping.
/// `register` leaves the registry alone while every key still points here.
fn repair_native_host(mgr: &Manager) {
    {
        let mut last = mgr.host_repaired.lock();
        if last.is_some_and(|t| t.elapsed() < std::time::Duration::from_secs(120)) {
            return;
        }
        *last = Some(std::time::Instant::now());
    }
    let data = mgr.paths.data.clone();
    let trusted = mgr.settings().trusted_extensions.clone();
    std::thread::spawn(move || crate::nativehost::sync(&data, &trusted));
}

fn paired(mgr: &Manager, origin: Option<&str>) -> bool {
    let s = mgr.settings();
    if !s.bridge_require_pairing {
        return true;
    }
    origin
        .map(|o| s.trusted_extensions.iter().any(|t| t == o))
        .unwrap_or(false)
}

async fn ping(State(mgr): State<Arc<Manager>>, headers: HeaderMap) -> Json<Value> {
    let o = origin(&headers);
    let s = mgr.settings();
    let uninstall = o
        .as_deref()
        .map(|o| mgr.uninstall_requests.lock().remove(o))
        .unwrap_or(false);
    let is_paired = paired(&mgr, o.as_deref());
    let has_token = token_ok(&mgr, &headers);
    if is_paired && o.as_deref().is_some_and(is_extension) {
        if has_token {
            let ua = headers
                .get("user-agent")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            mgr.extension_seen
                .lock()
                .insert(browser_family(ua).into(), chrono::Utc::now().timestamp_millis());
        } else if s.bridge_require_pairing {
            repair_native_host(&mgr);
        }
    }
    if let Some(o) = o
        .as_deref()
        .filter(|o| !is_paired && !uninstall && is_extension(o))
    {
        if mgr.pair_asked.lock().insert(o.to_string()) {
            mgr.push_pending(Pending::Pair {
                origin: o.to_string(),
            });
        }
    }
    Json(json!({
        "name": "segirt",
        "version": env!("CARGO_PKG_VERSION"),
        "uninstall": uninstall,
        "paired": is_paired,
        // Whether this request carried the right token; a paired extension
        // that sees false asks the native host for it.
        "token": has_token,
        "askSha256": s.ask_sha256,
        "mediaEnabled": s.media_enabled,
        "torrentEnabled": s.torrent_enabled,
        "fullscreenButton": s.fullscreen_video_button,
        "availableQualities": s.media_available_qualities,
        "preloadSizes": s.media_preload_sizes,
        "siteOptions": s.site_options,
        "language": crate::i18n::resolve(&s.language),
        "theme": s.theme,
        "appearance": {
            "theme": s.theme,
            "accent": s.accent_hex(),
            "revision": format!("{}:{}", s.theme, s.accent_hex()),
        },
        "extensionBuild": crate::browsers::extension_build(&mgr.app),
    }))
}

async fn pair(State(mgr): State<Arc<Manager>>, headers: HeaderMap) -> (StatusCode, Json<Value>) {
    let Some(o) = origin(&headers) else {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "missing origin" })),
        );
    };
    if paired(&mgr, Some(&o)) {
        return (StatusCode::OK, Json(json!({ "paired": true })));
    }
    mgr.push_pending(Pending::Pair { origin: o });
    (
        StatusCode::ACCEPTED,
        Json(
            json!({ "paired": false, "message": "Approve the connection in Segirt" }),
        ),
    )
}

async fn batch(
    State(mgr): State<Arc<Manager>>,
    headers: HeaderMap,
    Json(batch): Json<crate::model::PageBatch>,
) -> (StatusCode, Json<Value>) {
    let o = origin(&headers);
    if !paired(&mgr, o.as_deref()) {
        if let Some(o) = o {
            mgr.push_pending(Pending::Pair { origin: o });
        }
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "pairing_required" })),
        );
    }
    if batch.items.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "nothing to download on this page" })),
        );
    }
    let count = batch.items.len();
    mgr.push_pending(Pending::Batch {
        batch: Box::new(batch),
    });
    (StatusCode::OK, Json(json!({ "ok": true, "items": count })))
}

#[derive(serde::Deserialize)]
struct SizesRequest {
    url: String,
}

async fn sizes(
    State(mgr): State<Arc<Manager>>,
    headers: HeaderMap,
    Json(req): Json<SizesRequest>,
) -> (StatusCode, Json<Value>) {
    if !paired(&mgr, origin(&headers).as_deref()) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "pairing_required" })),
        );
    }
    let browser = mgr.settings().cookies_from_browser.clone();
    match mgr.tools.probe(req.url.trim(), None, &browser).await {
        Ok(info) => (
            StatusCode::OK,
            Json(json!({
                "sizes": info.sizes,
                "heights": info.heights,
                "audioOnly": info.audio_only,
            })),
        ),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("{e:#}") })),
        ),
    }
}

#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct ActivityReport {
    playing: bool,
    height: u32,
    site: String,
}

/// The extension says a video is playing (and at what quality), so downloads leave room for it.
async fn activity(
    State(mgr): State<Arc<Manager>>,
    headers: HeaderMap,
    Json(r): Json<ActivityReport>,
) -> (StatusCode, Json<Value>) {
    if !paired(&mgr, origin(&headers).as_deref()) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "pairing_required" })));
    }
    let site: String = r.site.chars().take(40).collect();
    mgr.browser_video(r.playing, r.height.min(8640), site);
    (StatusCode::OK, Json(json!({ "ok": true })))
}

/// The bridge trusts the caller only by its `Origin` header, which any local
/// program can set. The extension never sends a folder, a file on disk or
/// passwords, so those are cleared: a caller pretending to be the extension
/// cannot choose where files go or feed Segirt a local torrent file.
fn only_browser_fields(req: &mut AddRequest) {
    req.dir = None;
    req.torrent_file = None;
    req.login_user = None;
    req.login_password = None;
    req.remember_login = false;
    req.extract_password = None;
    req.archive = None;
}

async fn download(
    State(mgr): State<Arc<Manager>>,
    headers: HeaderMap,
    Json(mut req): Json<AddRequest>,
) -> (StatusCode, Json<Value>) {
    let o = origin(&headers);
    if !paired(&mgr, o.as_deref()) {
        if let Some(o) = o {
            mgr.push_pending(Pending::Pair { origin: o });
        }
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "pairing_required" })),
        );
    }
    if req.url.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "missing url" })),
        );
    }
    only_browser_fields(&mut req);
    let s = mgr.settings();
    if s.block_private_links && crate::util::resolves_private(&req.url, s.direct_dns()).await {
        return (
            StatusCode::FORBIDDEN,
            Json(
                json!({ "error": "links to your local network are blocked in Settings → Security" }),
            ),
        );
    }
    if mgr.check_browser_link(&mut req).await == crate::manager::LinkCheck::Browser {
        return (
            StatusCode::OK,
            Json(json!({ "ok": false, "browser": true })),
        );
    }
    // The browser sent a file a download is waiting for (its link expired): that one continues.
    if let Some(id) = mgr.adopt(&req).await {
        return (StatusCode::OK, Json(json!({ "ok": true, "id": id, "continued": true })));
    }
    if let Some(existing) = mgr.find_duplicate(&req) {
        mgr.push_pending(Pending::Duplicate {
            request: Box::new(req),
            existing,
        });
        return (StatusCode::OK, Json(json!({ "ok": true, "confirm": true })));
    }
    let s = mgr.settings();
    let program = s.ask_for_programs
        && req
            .filename
            .clone()
            .filter(|f| !f.trim().is_empty())
            .or_else(|| crate::util::filename_from_url(&req.url))
            .is_some_and(|f| crate::security::is_program(std::path::Path::new(&f)));
    if s.confirm_browser_downloads || s.ask_sha256 || program {
        crate::askwin::open(&mgr.app, req);
        return (StatusCode::OK, Json(json!({ "ok": true, "confirm": true })));
    }
    match mgr.add(req).await {
        Ok(id) => {
            if s.progress_window && !id.is_empty() {
                crate::askwin::open_progress(&mgr.app, &id);
            }
            (StatusCode::OK, Json(json!({ "ok": true, "id": id })))
        }
        Err(e) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": format!("{e:#}") })),
        ),
    }
}

#[cfg(test)]
mod token_tests {
    use super::*;

    #[test]
    fn tells_browsers_apart_by_user_agent() {
        let chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
        assert_eq!(browser_family(chrome), "chrome");
        assert_eq!(browser_family(&format!("{chrome} Edg/143.0.0.0")), "edge");
        assert_eq!(browser_family(&format!("{chrome} OPR/120.0.0.0")), "opera");
        assert_eq!(browser_family(&format!("{chrome} Vivaldi/7.5")), "vivaldi");
        assert_eq!(
            browser_family("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0"),
            "firefox"
        );
        assert_eq!(browser_family(""), "chrome");
    }

    #[test]
    fn the_token_is_random_long_and_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("segirt-token-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let first = load_or_create_token(&dir);
        assert_eq!(first.len(), 64);
        assert!(first.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(load_or_create_token(&dir), first, "a restart keeps the token");
        // A damaged file gets a new token instead of an empty or short one.
        std::fs::write(dir.join(TOKEN_FILE), b"x").unwrap();
        let fresh = load_or_create_token(&dir);
        assert_ne!(fresh, first);
        assert_eq!(fresh.len(), 64);
        let other = std::env::temp_dir().join(format!("segirt-token-b-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&other);
        assert_ne!(load_or_create_token(&other), fresh, "every install gets its own");
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&other);
    }
}
