//! Send a finished download to a phone: a short-lived link on the local network, shown as a QR code.
//!
//! One file at a time, on a random port of the computer's LAN address, behind a random 128-bit token
//! in the path. The link stops after `LIFETIME` or when another file is shared or sharing is stopped.
//! Nothing else on the computer is reachable through it. Range requests are served so a phone can
//! resume a big file.

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use axum::body::Body;
use axum::extract::{Path as UrlPath, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use parking_lot::Mutex;
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::sync::CancellationToken;

/// How long a shared link works.
const LIFETIME: Duration = Duration::from_secs(15 * 60);

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Shared {
    pub url: String,
    pub name: String,
    pub size: u64,
    /// Unix ms when the link stops working.
    pub expires_at: i64,
    /// The QR code for `url`, as SVG.
    pub qr: String,
}

static CURRENT: Mutex<Option<CancellationToken>> = Mutex::new(None);

#[derive(Clone)]
struct Served {
    token: String,
    path: PathBuf,
    name: String,
}

/// Stops the current share, if any.
pub fn stop() {
    if let Some(c) = CURRENT.lock().take() {
        c.cancel();
    }
}

fn lan_address() -> Option<IpAddr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    // The file server has only its link as a password. It must not open on an
    // address the internet can reach (a public IP, some VPN adapters).
    is_private(&ip).then_some(ip)
}

fn is_private(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_private()
                || v4.is_link_local()
                // Carrier-grade NAT range, also used by Tailscale.
                || (o[0] == 100 && (64..128).contains(&o[1]))
        }
        IpAddr::V6(v6) => {
            let first = v6.segments()[0];
            (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80
        }
    }
}

fn token() -> String {
    format!("{:032x}", uuid::Uuid::new_v4().as_u128() ^ (uuid::Uuid::new_v4().as_u128() >> 1))
}

/// Path-safe file name for the URL: the phone saves the file under the Content-Disposition name,
/// this one only has to look right in the address.
fn url_name(name: &str) -> String {
    url::form_urlencoded::byte_serialize(name.as_bytes()).collect::<String>().replace('+', "%20")
}

pub async fn share(path: PathBuf) -> Result<Shared> {
    let meta = tokio::fs::metadata(&path).await.context("the file is not there any more")?;
    if !meta.is_file() {
        bail!("only files can be sent to a phone");
    }
    let ip = lan_address().context(
        "this computer is not on a home or office network (it may use a public address or a VPN), so the file is not shared",
    )?;
    let listener = tokio::net::TcpListener::bind(SocketAddr::new(ip, 0))
        .await
        .context("could not open a port on the local network")?;
    let port = listener.local_addr()?.port();
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "download".into());
    let served = Served { token: token(), path, name: name.clone() };
    let url = format!("http://{ip}:{port}/{}/{}", served.token, url_name(&name));
    let qr = crate::commands::qr_svg(url.clone()).map_err(anyhow::Error::msg)?;

    let cancel = CancellationToken::new();
    if let Some(old) = CURRENT.lock().replace(cancel.clone()) {
        old.cancel();
    }
    let app = Router::new()
        .route("/{token}/{name}", get(file).head(file))
        .with_state(served);
    let until = cancel.clone();
    tauri::async_runtime::spawn(async move {
        let stop = async move {
            tokio::select! {
                _ = until.cancelled() => {}
                _ = tokio::time::sleep(LIFETIME) => {}
            }
        };
        if let Err(e) = axum::serve(listener, app).with_graceful_shutdown(stop).await {
            tracing::warn!("phone share stopped: {e}");
        }
    });
    tracing::info!("sharing {name} with a phone on port {port} for {} minutes", LIFETIME.as_secs() / 60);
    Ok(Shared {
        url,
        name,
        size: meta.len(),
        expires_at: chrono::Utc::now().timestamp_millis() + LIFETIME.as_millis() as i64,
        qr,
    })
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// `bytes=start-end` for a file of `len` bytes; one range only.
fn parse_range(value: &str, len: u64) -> Option<(u64, u64)> {
    let spec = value.strip_prefix("bytes=")?;
    if spec.contains(',') || len == 0 {
        return None;
    }
    let (a, b) = spec.split_once('-')?;
    let (start, end) = if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        (len.saturating_sub(n), len - 1)
    } else {
        let start: u64 = a.parse().ok()?;
        let end = if b.is_empty() { len - 1 } else { b.parse::<u64>().ok()?.min(len - 1) };
        (start, end)
    };
    (start <= end && start < len).then_some((start, end))
}

async fn file(
    State(s): State<Served>,
    UrlPath((token, _name)): UrlPath<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !same(&token, &s.token) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Ok(mut f) = tokio::fs::File::open(&s.path).await else {
        return StatusCode::GONE.into_response();
    };
    let len = f.metadata().await.map(|m| m.len()).unwrap_or(0);
    let range = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|v| parse_range(v, len));
    let (status, start, end) = match range {
        None => (StatusCode::OK, 0, len.saturating_sub(1)),
        Some(Some((a, b))) => (StatusCode::PARTIAL_CONTENT, a, b),
        Some(None) => {
            let mut r = StatusCode::RANGE_NOT_SATISFIABLE.into_response();
            if let Ok(v) = HeaderValue::from_str(&format!("bytes */{len}")) {
                r.headers_mut().insert(header::CONTENT_RANGE, v);
            }
            return r;
        }
    };
    let count = if len == 0 { 0 } else { end - start + 1 };
    let mut out = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .header(header::CONTENT_LENGTH, count)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store")
        .header("X-Content-Type-Options", "nosniff")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename*=UTF-8''{}", url_name(&s.name)),
        );
    if status == StatusCode::PARTIAL_CONTENT {
        out = out.header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"));
    }
    if method == Method::HEAD || count == 0 {
        return out.body(Body::empty()).unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    if f.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let stream = tokio_util::io::ReaderStream::with_capacity(f.take(count), 256 * 1024);
    out.body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shares_only_on_private_networks() {
        for ip in ["192.168.1.5", "10.0.0.2", "172.20.1.1", "169.254.3.4", "100.101.1.1", "fd00::1", "fe80::1"] {
            assert!(is_private(&ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "81.82.83.84", "100.200.1.1", "2a02:1810::1"] {
            assert!(!is_private(&ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn reads_single_byte_ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=900-", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=990-5000", 1000), Some((990, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("bytes=0-1,5-6", 1000), None);
        assert_eq!(parse_range("items=0-1", 1000), None);
    }

    #[test]
    fn tokens_compare_in_full() {
        assert!(same("abc", "abc"));
        assert!(!same("abc", "abd"));
        assert!(!same("abc", "ab"));
        assert_eq!(token().len(), 32);
    }

    /// Shares a real file and downloads it over HTTP, whole and in a range; skipped without a LAN.
    #[tokio::test]
    async fn a_phone_can_download_the_shared_file() {
        if lan_address().is_none() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("segirt-share-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("Yaz tatili.bin");
        let data: Vec<u8> = (0..300_000u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(&path, &data).unwrap();
        let shared = share(path.clone()).await.unwrap();
        assert!(shared.qr.contains("<svg"));
        let client = reqwest::Client::new();
        let whole = client.get(&shared.url).send().await.unwrap();
        assert_eq!(whole.status(), 200);
        assert!(whole.headers()[header::CONTENT_DISPOSITION].to_str().unwrap().contains("Yaz%20tatili.bin"));
        assert_eq!(whole.bytes().await.unwrap().as_ref(), &data[..]);
        let part = client.get(&shared.url).header("Range", "bytes=1000-1999").send().await.unwrap();
        assert_eq!(part.status(), 206);
        assert_eq!(part.bytes().await.unwrap().as_ref(), &data[1000..2000]);
        let wrong = shared.url.replacen(&shared.url.split('/').nth(3).unwrap().to_string(), "0".repeat(32).as_str(), 1);
        assert_eq!(client.get(&wrong).send().await.unwrap().status(), 404);
        stop();
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(client.get(&shared.url).timeout(Duration::from_secs(2)).send().await.is_err(), "stopped");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn names_are_safe_in_the_address() {
        assert_eq!(url_name("Yaz tatili ğ.mp4"), "Yaz%20tatili%20%C4%9F.mp4");
        assert_eq!(url_name("../x"), "..%2Fx");
    }
}
