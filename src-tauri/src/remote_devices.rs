//! Phones and tablets paired with the remote control.
//!
//! The remote control speaks plain HTTP on the local network, so anything sent
//! over it can be read by others on that network. A paired device therefore
//! never sends its secret: the secret reaches the phone inside the QR code's
//! `#fragment` (browsers do not send fragments to the server) and every request
//! carries only an HMAC signature over the request, a timestamp and a nonce.
//! Someone listening can read the answers but cannot make requests of their own,
//! and cannot replay the ones they saw.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const DEVICE_HEADER: &str = "x-segirt-device";
pub const TIME_HEADER: &str = "x-segirt-time";
pub const NONCE_HEADER: &str = "x-segirt-nonce";
pub const SIG_HEADER: &str = "x-segirt-sig";

const FILE: &str = "remote-devices.json";
/// How far a request's clock may be from this computer's.
const CLOCK_SKEW_MS: i64 = 60_000;
/// A pairing code nobody scanned stops working after this long.
const UNUSED_LIFETIME_MS: i64 = 10 * 60 * 1000;
const MAX_DEVICES: usize = 32;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Device {
    id: String,
    name: String,
    /// Sealed with DPAPI on disk where available.
    secret: String,
    created: i64,
    #[serde(default)]
    last_seen: Option<i64>,
    #[serde(default)]
    used: bool,
}

/// What the settings page shows; never the secret.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceView {
    pub id: String,
    pub name: String,
    pub created: i64,
    pub last_seen: Option<i64>,
    pub used: bool,
}

#[derive(Default)]
struct Store {
    path: Option<PathBuf>,
    devices: Vec<Device>,
    /// Nonces seen recently, so a captured request cannot be sent again.
    nonces: HashMap<String, Instant>,
    /// Last time `last_seen` was written to disk.
    saved_seen: Option<Instant>,
}

static STORE: LazyLock<Mutex<Store>> = LazyLock::new(|| Mutex::new(Store::default()));

fn now_ms() -> i64 {
    crate::util::now_ms()
}

/// Reads the paired devices from `data`. Called when the remote control (re)starts.
pub fn load(data: &Path) {
    let path = data.join(FILE);
    let mut devices: Vec<Device> = crate::util::read_json_recover(&path).unwrap_or_default();
    for d in &mut devices {
        if d.secret.starts_with(crate::secret::PREFIX) {
            match crate::secret::unprotect(&d.secret) {
                Some(plain) => d.secret = plain,
                // Sealed for another Windows user or PC: this device must pair again.
                None => d.secret.clear(),
            }
        }
    }
    devices.retain(|d| !d.secret.is_empty());
    let mut store = STORE.lock();
    store.path = Some(path);
    store.devices = devices;
    store.nonces.clear();
}

fn save(store: &Store) {
    let Some(path) = &store.path else {
        return;
    };
    let sealed: Vec<Device> = store
        .devices
        .iter()
        .map(|d| Device {
            secret: crate::secret::protect(&d.secret).unwrap_or_else(|| d.secret.clone()),
            ..d.clone()
        })
        .collect();
    if let Ok(bytes) = serde_json::to_vec_pretty(&sealed) {
        if let Err(e) = crate::util::write_durable(path, &bytes) {
            tracing::warn!("could not save paired devices: {e}");
        }
        crate::secret::restrict_file(path);
    }
}

fn prune(store: &mut Store) -> bool {
    let now = now_ms();
    let before = store.devices.len();
    store
        .devices
        .retain(|d| d.used || now - d.created < UNUSED_LIFETIME_MS);
    let window = Duration::from_millis((CLOCK_SKEW_MS * 2) as u64);
    store.nonces.retain(|_, at| at.elapsed() < window);
    store.devices.len() != before
}

/// A new device and its secret. The caller turns them into the pairing link.
pub fn pair() -> (String, String) {
    let id = uuid::Uuid::new_v4().simple().to_string()[..16].to_string();
    let secret = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let mut store = STORE.lock();
    prune(&mut store);
    // Unused codes first, then the oldest device, make room.
    while store.devices.len() >= MAX_DEVICES {
        let victim = store
            .devices
            .iter()
            .enumerate()
            .min_by_key(|(_, d)| (d.used, d.last_seen.unwrap_or(d.created)))
            .map(|(i, _)| i);
        match victim {
            Some(i) => {
                store.devices.remove(i);
            }
            None => break,
        }
    }
    store.devices.push(Device {
        id: id.clone(),
        name: "New device".into(),
        secret: secret.clone(),
        created: now_ms(),
        last_seen: None,
        used: false,
    });
    save(&store);
    (id, secret)
}

pub fn list() -> Vec<DeviceView> {
    let mut store = STORE.lock();
    if prune(&mut store) {
        save(&store);
    }
    store
        .devices
        .iter()
        .map(|d| DeviceView {
            id: d.id.clone(),
            name: d.name.clone(),
            created: d.created,
            last_seen: d.last_seen,
            used: d.used,
        })
        .collect()
}

pub fn revoke(id: &str) -> bool {
    let mut store = STORE.lock();
    let before = store.devices.len();
    store.devices.retain(|d| d.id != id);
    let removed = store.devices.len() != before;
    if removed {
        save(&store);
    }
    removed
}

pub fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    const BLOCK: usize = 64;
    let mut k = [0u8; BLOCK];
    if key.len() > BLOCK {
        k[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut inner = Sha256::new();
    inner.update(k.map(|b| b ^ 0x36));
    inner.update(message);
    let mut outer = Sha256::new();
    outer.update(k.map(|b| b ^ 0x5c));
    outer.update(inner.finalize());
    outer.finalize().into()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// What a device signs: method, path with query, its clock, a nonce and the
/// SHA-256 of the body, one per line.
pub fn signing_text(method: &str, path: &str, time: &str, nonce: &str, body: &[u8]) -> String {
    format!(
        "{}\n{}\n{}\n{}\n{}",
        method.to_ascii_uppercase(),
        path,
        time,
        nonce,
        hex(&Sha256::digest(body))
    )
}

/// Checks a signed request. On success returns the device id.
pub fn verify(
    method: &str,
    path: &str,
    headers: &axum::http::HeaderMap,
    body: &[u8],
    user_agent: Option<&str>,
) -> Result<String, &'static str> {
    let get = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|v| !v.is_empty())
    };
    let (Some(id), Some(time), Some(nonce), Some(sig)) = (
        get(DEVICE_HEADER),
        get(TIME_HEADER),
        get(NONCE_HEADER),
        get(SIG_HEADER),
    ) else {
        return Err("unsigned request");
    };
    let at: i64 = time.parse().map_err(|_| "bad time")?;
    if (now_ms() - at).abs() > CLOCK_SKEW_MS {
        return Err("the clock of this device is off by more than a minute");
    }
    if nonce.len() < 16 || nonce.len() > 64 {
        return Err("bad nonce");
    }
    let mut store = STORE.lock();
    prune(&mut store);
    let Some(secret) = store
        .devices
        .iter()
        .find(|d| d.id == id)
        .map(|d| d.secret.clone())
    else {
        return Err("this device is not paired");
    };
    let expected = hex(&hmac_sha256(
        secret.as_bytes(),
        signing_text(method, path, time, nonce, body).as_bytes(),
    ));
    if !crate::remote::same(&expected, &sig.to_ascii_lowercase()) {
        return Err("bad signature");
    }
    let key = format!("{id}:{nonce}");
    if store.nonces.contains_key(&key) {
        return Err("this request was already used");
    }
    store.nonces.insert(key, Instant::now());
    let first_use = {
        let d = store
            .devices
            .iter_mut()
            .find(|d| d.id == id)
            .expect("found above");
        let first = !d.used;
        d.used = true;
        d.last_seen = Some(now_ms());
        if first {
            d.name = device_name(user_agent);
        }
        first
    };
    // `last_seen` does not need every request on disk; once a minute is enough.
    let due = store
        .saved_seen
        .is_none_or(|t| t.elapsed() > Duration::from_secs(60));
    if first_use || due {
        store.saved_seen = Some(Instant::now());
        save(&store);
    }
    Ok(id.to_string())
}

/// A readable name from the browser's User-Agent ("iPhone", "Android tablet"…).
fn device_name(user_agent: Option<&str>) -> String {
    let ua = user_agent.unwrap_or_default();
    let has = |s: &str| ua.contains(s);
    let kind = if has("iPhone") {
        "iPhone"
    } else if has("iPad") {
        "iPad"
    } else if has("Android") && has("Mobile") {
        "Android phone"
    } else if has("Android") {
        "Android tablet"
    } else if has("Windows") {
        "Windows computer"
    } else if has("Macintosh") {
        "Mac"
    } else if has("Linux") {
        "Linux computer"
    } else {
        "Device"
    };
    let browser = if has("Edg/") {
        " (Edge)"
    } else if has("Firefox/") || has("FxiOS") {
        " (Firefox)"
    } else if has("Chrome/") || has("CriOS") {
        " (Chrome)"
    } else if has("Safari/") {
        " (Safari)"
    } else {
        ""
    };
    format!("{kind}{browser}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::{HeaderMap, HeaderValue};

    #[test]
    fn hmac_matches_rfc_4231() {
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(
            hex(&mac),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        // Key longer than a block (RFC 4231 test case 6).
        let mac = hmac_sha256(&[0xaa; 131], b"Test Using Larger Than Block-Size Key - Hash Key First");
        assert_eq!(
            hex(&mac),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    fn signed(id: &str, secret: &str, path: &str, body: &[u8], time: i64, nonce: &str) -> HeaderMap {
        let sig = hex(&hmac_sha256(
            secret.as_bytes(),
            signing_text("POST", path, &time.to_string(), nonce, body).as_bytes(),
        ));
        let mut h = HeaderMap::new();
        h.insert(DEVICE_HEADER, HeaderValue::from_str(id).unwrap());
        h.insert(TIME_HEADER, HeaderValue::from_str(&time.to_string()).unwrap());
        h.insert(NONCE_HEADER, HeaderValue::from_str(nonce).unwrap());
        h.insert(SIG_HEADER, HeaderValue::from_str(&sig).unwrap());
        h
    }

    #[test]
    fn signed_requests_pass_once_and_forgeries_fail() {
        let dir = std::env::temp_dir().join(format!("segirt-devices-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        load(&dir);
        let (id, secret) = pair();
        let body = br#"{"action":"pause","ids":["x"]}"#;
        let h = signed(&id, &secret, "/api/action", body, now_ms(), "0123456789abcdef01");
        let ua = Some("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1");
        assert_eq!(verify("POST", "/api/action", &h, body, ua), Ok(id.clone()));
        assert_eq!(list().iter().find(|d| d.id == id).unwrap().name, "iPhone (Safari)");
        // The same request again (a replay) is refused.
        assert!(verify("POST", "/api/action", &h, body, ua).is_err());
        // A changed body, path or secret does not match the signature.
        let h = signed(&id, &secret, "/api/action", body, now_ms(), "0123456789abcdef02");
        assert!(verify("POST", "/api/action", &h, br#"{"action":"delete"}"#, ua).is_err());
        let h = signed(&id, &secret, "/api/action", body, now_ms(), "0123456789abcdef03");
        assert!(verify("POST", "/api/all", &h, body, ua).is_err());
        let h = signed(&id, "not-the-secret", "/api/action", body, now_ms(), "0123456789abcdef04");
        assert!(verify("POST", "/api/action", &h, body, ua).is_err());
        // An old request is refused even if it was never seen.
        let h = signed(&id, &secret, "/api/action", body, now_ms() - 5 * 60_000, "0123456789abcdef05");
        assert!(verify("POST", "/api/action", &h, body, ua).is_err());
        // Survives a restart, sealed on disk.
        let on_disk = std::fs::read_to_string(dir.join(FILE)).unwrap();
        assert!(!on_disk.contains(&secret) || crate::secret::protect("x").is_none());
        load(&dir);
        let h = signed(&id, &secret, "/api/action", body, now_ms(), "0123456789abcdef06");
        assert!(verify("POST", "/api/action", &h, body, ua).is_ok());
        // A revoked device is refused.
        assert!(revoke(&id));
        let h = signed(&id, &secret, "/api/action", body, now_ms(), "0123456789abcdef07");
        assert!(verify("POST", "/api/action", &h, body, ua).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
