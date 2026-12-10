//! Remembers, per server, how many connections it accepted after refusing more.
//!
//! A server that answers extra connections with 429/503 does the same on the next download. Starting
//! that download with the count it took last time skips the burst of refused requests (and the
//! slow regain that follows) instead of opening 16 connections again. Entries expire after a week so
//! a server that raised its limit is tried at full width again.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

/// How long a learned limit is trusted.
const KEEP_SECS: u64 = 7 * 24 * 3600;
/// Hosts kept at most; the oldest go first.
const MAX_HOSTS: usize = 500;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
struct Learned {
    connections: u32,
    at: u64,
}

pub struct HostLimits {
    path: PathBuf,
    map: Mutex<HashMap<String, Learned>>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// The host part used as the key: lower case, without port or a leading "www.".
pub fn host_key(url: &str) -> Option<String> {
    let host = url::Url::parse(url).ok()?.host_str()?.to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host).to_string();
    (!host.is_empty()).then_some(host)
}

impl HostLimits {
    pub fn load(path: PathBuf) -> Self {
        let map: HashMap<String, Learned> = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let t = now();
        let map = map
            .into_iter()
            .filter(|(_, l)| t.saturating_sub(l.at) < KEEP_SECS && l.connections > 0)
            .collect();
        Self { path, map: Mutex::new(map) }
    }

    /// The connection count this server accepted recently, if it refused more.
    pub fn get(&self, url: &str) -> Option<u32> {
        let key = host_key(url)?;
        let map = self.map.lock();
        let l = map.get(&key)?;
        (now().saturating_sub(l.at) < KEEP_SECS).then_some(l.connections)
    }

    /// Stores what a finished or paused download learned. `accepted` is `None` when the server
    /// refused nothing.
    pub fn learn(&self, url: &str, accepted: Option<u32>) {
        let (Some(key), Some(n)) = (host_key(url), accepted) else {
            return;
        };
        let n = n.max(1);
        {
            let mut map = self.map.lock();
            if map.get(&key).is_some_and(|l| l.connections == n && now().saturating_sub(l.at) < 3600) {
                return;
            }
            map.insert(key, Learned { connections: n, at: now() });
            if map.len() > MAX_HOSTS {
                if let Some(oldest) = map.iter().min_by_key(|(_, l)| l.at).map(|(k, _)| k.clone()) {
                    map.remove(&oldest);
                }
            }
        }
        self.save();
    }

    /// Forgets every learned limit (Settings → reset).
    #[allow(dead_code)]
    pub fn clear(&self) {
        self.map.lock().clear();
        self.save();
    }

    fn save(&self) {
        let json = match serde_json::to_string(&*self.map.lock()) {
            Ok(j) => j,
            Err(_) => return,
        };
        let tmp = self.path.with_extension("json.tmp");
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, &self.path);
        }
    }
}

/// Connections to start a download with: the learned count wins over fast start and the setting,
/// but never raises a lower count the user chose.
pub fn start_with(threads: u32, learned: Option<u32>) -> u32 {
    match learned {
        Some(n) => threads.min(n).max(1),
        None => threads,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        // Tests run in parallel: the time alone can repeat within a second.
        static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "segirt-hostlimits-{}-{}-{n}.json",
            std::process::id(),
            now()
        ))
    }

    #[test]
    fn remembers_what_a_server_accepted_across_restarts() {
        let p = temp();
        let h = HostLimits::load(p.clone());
        assert_eq!(h.get("https://www.Example.com:8443/a.iso"), None);
        h.learn("https://www.example.com/a.iso", None);
        assert_eq!(h.get("https://example.com/b.iso"), None, "nothing refused: nothing learned");
        h.learn("https://www.example.com/a.iso", Some(4));
        assert_eq!(h.get("https://example.com/b.iso"), Some(4));
        assert_eq!(h.get("https://other.example.com/b.iso"), None);
        let again = HostLimits::load(p.clone());
        assert_eq!(again.get("http://EXAMPLE.com/c"), Some(4));
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn old_entries_are_dropped() {
        let p = temp();
        let mut m = HashMap::new();
        m.insert("old.example".to_string(), Learned { connections: 2, at: now() - KEEP_SECS - 10 });
        m.insert("new.example".to_string(), Learned { connections: 3, at: now() });
        std::fs::write(&p, serde_json::to_string(&m).unwrap()).unwrap();
        let h = HostLimits::load(p.clone());
        assert_eq!(h.get("https://old.example/x"), None);
        assert_eq!(h.get("https://new.example/x"), Some(3));
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn the_learned_count_caps_but_never_raises() {
        assert_eq!(start_with(16, Some(4)), 4);
        assert_eq!(start_with(2, Some(4)), 2);
        assert_eq!(start_with(8, None), 8);
        assert_eq!(start_with(8, Some(0)), 1);
    }
}
