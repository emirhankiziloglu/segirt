//! How much Segirt downloaded this calendar month, for the monthly data limit.
//!
//! Counted from the download speed every tick, so it is close but not byte exact. Kept in
//! `data-usage.json` in the data folder and saved about once a minute while downloading.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
struct Usage {
    month: String,
    bytes: u64,
}

pub struct DataUsage {
    path: PathBuf,
    state: Mutex<Usage>,
    dirty: AtomicBool,
}

fn this_month() -> String {
    chrono::Local::now().format("%Y-%m").to_string()
}

impl DataUsage {
    pub fn load(path: PathBuf) -> Self {
        let state: Usage = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Self { path, state: Mutex::new(state), dirty: AtomicBool::new(false) }
    }

    fn add_in(&self, month: &str, bytes: u64) -> u64 {
        let mut s = self.state.lock();
        if s.month != month {
            *s = Usage { month: month.to_string(), bytes: 0 };
            self.dirty.store(true, Ordering::Relaxed);
        }
        if bytes > 0 {
            s.bytes = s.bytes.saturating_add(bytes);
            self.dirty.store(true, Ordering::Relaxed);
        }
        s.bytes
    }

    /// Adds downloaded bytes and returns the month's total.
    pub fn add(&self, bytes: u64) -> u64 {
        self.add_in(&this_month(), bytes)
    }

    /// Bytes downloaded this month.
    pub fn month_bytes(&self) -> u64 {
        self.add(0)
    }

    pub fn save_if_changed(&self) {
        if !self.dirty.swap(false, Ordering::Relaxed) {
            return;
        }
        let Ok(json) = serde_json::to_string(&*self.state.lock()) else {
            return;
        };
        let tmp = self.path.with_extension("json.tmp");
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, &self.path);
        }
    }
}

/// Whether the month's downloads reached the limit (`cap_gb` 0 = no limit).
pub fn over_cap(month_bytes: u64, cap_gb: u32) -> bool {
    cap_gb > 0 && month_bytes >= u64::from(cap_gb) * 1_000_000_000
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_per_month_and_starts_over_in_a_new_one() {
        let p = std::env::temp_dir().join(format!("segirt-usage-{}.json", std::process::id()));
        let u = DataUsage::load(p.clone());
        assert_eq!(u.add_in("2026-11", 500), 500);
        assert_eq!(u.add_in("2026-11", 250), 750);
        u.save_if_changed();
        let again = DataUsage::load(p.clone());
        assert_eq!(again.add_in("2026-11", 0), 750, "kept across restarts");
        assert_eq!(again.add_in("2026-12", 10), 10, "a new month starts at zero");
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn the_cap_is_in_gigabytes_and_zero_means_off() {
        assert!(!over_cap(u64::MAX, 0));
        assert!(!over_cap(9_999_999_999, 10));
        assert!(over_cap(10_000_000_000, 10));
    }
}
