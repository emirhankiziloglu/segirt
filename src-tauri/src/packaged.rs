//! MSIX / Microsoft Store packaging support.
//!
//! A packaged (MSIX) app differs from the installer build in three ways:
//! - Browsers cannot start `...\WindowsApps\<package>\segirt.exe` directly, so the native
//!   messaging manifest must point at the App Execution Alias in
//!   `%LOCALAPPDATA%\Microsoft\WindowsApps` (declared in packaging/msix/AppxManifest.xml).
//! - Writes to `HKCU\Run` are virtualized and Windows never sees them, so "start with Windows"
//!   goes through the manifest's `windows.startupTask` (StartupTask API) instead of the Run key.
//! - There is no self-update; the Store updates the package.
//!
//! Everything here is a no-op for the installer and portable builds (no package identity).
use std::path::{Path, PathBuf};

/// Id of the `desktop:StartupTask` in packaging/msix/AppxManifest.xml.
#[cfg_attr(not(windows), allow(dead_code))]
pub const STARTUP_TASK_ID: &str = "SegirtStartup";
/// File name of the App Execution Alias declared in the manifest.
pub const ALIAS_FILE: &str = "segirt.exe";

/// True when the process runs with MSIX package identity.
#[cfg(windows)]
pub fn is_packaged() -> bool {
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{APPMODEL_ERROR_NO_PACKAGE, ERROR_INSUFFICIENT_BUFFER};
    use windows_sys::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
    static PACKAGED: OnceLock<bool> = OnceLock::new();
    *PACKAGED.get_or_init(|| {
        let mut len = 0u32;
        // SAFETY: a null buffer with length 0 only asks for the required size.
        let rc = unsafe { GetCurrentPackageFullName(&mut len, std::ptr::null_mut()) };
        rc != APPMODEL_ERROR_NO_PACKAGE && (rc == ERROR_INSUFFICIENT_BUFFER || rc == 0)
    })
}

#[cfg(not(windows))]
pub fn is_packaged() -> bool {
    false
}

/// `%LOCALAPPDATA%\Microsoft\WindowsApps\segirt.exe`
pub fn alias_path(local_app_data: &Path) -> PathBuf {
    local_app_data
        .join("Microsoft")
        .join("WindowsApps")
        .join(ALIAS_FILE)
}

/// The executable browsers should start for native messaging when packaged.
pub fn host_alias() -> Option<PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from)?;
    Some(alias_path(&local))
}

/// Start-with-Windows through the package's startup task. Returns `None` when the app is not
/// packaged (the caller then uses the autostart plugin).
#[cfg(windows)]
pub fn startup_enabled() -> Option<bool> {
    if !is_packaged() {
        return None;
    }
    run_startup(|task| {
        use windows::ApplicationModel::StartupTaskState;
        let state = task.State()?;
        Ok(state == StartupTaskState::Enabled || state == StartupTaskState::EnabledByPolicy)
    })
}

/// Enables or disables the startup task. `None` when not packaged. `Some(false)` when Windows
/// refused (the user turned it off in Settings > Apps > Startup, or policy blocks it).
#[cfg(windows)]
pub fn set_startup(on: bool) -> Option<bool> {
    if !is_packaged() {
        return None;
    }
    run_startup(move |task| {
        use windows::ApplicationModel::StartupTaskState;
        if on {
            let state = task.RequestEnableAsync()?.join()?;
            Ok(state == StartupTaskState::Enabled || state == StartupTaskState::EnabledByPolicy)
        } else {
            task.Disable()?;
            Ok(true)
        }
    })
}

#[cfg(windows)]
fn run_startup(
    f: impl FnOnce(&windows::ApplicationModel::StartupTask) -> windows::core::Result<bool> + Send + 'static,
) -> Option<bool> {
    // WinRT calls need an initialized apartment and `join()` blocks, so use a short-lived thread.
    std::thread::spawn(move || {
        use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
        let init = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let result = (|| {
            let task = windows::ApplicationModel::StartupTask::GetAsync(&windows::core::HSTRING::from(
                STARTUP_TASK_ID,
            ))?
            .join()?;
            f(&task)
        })();
        if init.is_ok() {
            unsafe { CoUninitialize() };
        }
        result.unwrap_or(false)
    })
    .join()
    .ok()
}

#[cfg(not(windows))]
pub fn startup_enabled() -> Option<bool> {
    None
}

#[cfg(not(windows))]
pub fn set_startup(_on: bool) -> Option<bool> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alias_lives_in_windowsapps() {
        let p = alias_path(Path::new(r"C:\Users\a\AppData\Local"));
        assert_eq!(
            p,
            Path::new(r"C:\Users\a\AppData\Local")
                .join("Microsoft")
                .join("WindowsApps")
                .join("segirt.exe")
        );
    }

    #[test]
    fn tests_run_without_package_identity() {
        assert!(!is_packaged());
        assert_eq!(startup_enabled(), None);
        assert_eq!(set_startup(true), None);
    }
}
