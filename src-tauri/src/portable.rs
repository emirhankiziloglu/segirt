//! Portable mode: a `portable.txt` next to segirt.exe keeps all data in a `data` folder beside it.
use std::path::PathBuf;

pub const MARKER: &str = "portable.txt";
const DATA: &str = "data";

pub fn dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?.to_path_buf();
    dir.join(MARKER).is_file().then_some(dir)
}

pub fn data_dir() -> Option<PathBuf> {
    dir().map(|d| d.join(DATA))
}
