//! What Settings needs from Windows. OWNER: settings agent.
//!
//! - `onedrive_folders`: the OneDrive folders on this PC (the real ones, from the registry and the environment), so
//!   Settings > Workspace can keep Plume's folder inside one. The Mac asks iCloud Drive for its folder the same way.
//! - `pc_details`: short, non-identifying details for a bug report ("Windows 11 24H2 (build 26200), x64"), as the Mac
//!   sends its macOS version, model and chip.
//! - `notify_status`: whether Windows lets Plume show notifications (UNUserNotificationCenter's status on the Mac).
//! - `settings_quiet_start`: remembers "Quiet mode" where Rust can read it before any page has loaded, so a launch by
//!   hand stays in the tray, as the Mac's quiet mode starts in the menu bar. Kept in `%APPDATA%\Plume\native.json`.
use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

// ---------------------------------------------------------------------------------------------------------------------
// OneDrive

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OneDrive {
    /// The OneDrive root, e.g. `C:\Users\me\OneDrive` or `C:\Users\me\OneDrive - Contoso`.
    pub path: String,
    /// A short name for a picker: "Personal" or the organisation's name.
    pub label: String,
    /// The account's email, when Windows says it.
    pub email: Option<String>,
}

/// One OneDrive found: where it is and what to call it. Pure, so it can be tested.
pub fn merge_found(found: Vec<(String, Option<String>, Option<String>)>, exists: impl Fn(&str) -> bool) -> Vec<OneDrive> {
    let mut out: Vec<OneDrive> = Vec::new();
    for (path, name, email) in found {
        let path = path.trim().trim_end_matches(['\\', '/']).to_string();
        if path.is_empty() || !exists(&path) {
            continue;
        }
        if let Some(seen) = out.iter_mut().find(|o| o.path.eq_ignore_ascii_case(&path)) {
            // The same folder from two sources: keep whichever knew more.
            if seen.email.is_none() {
                seen.email = email;
            }
            if seen.label.is_empty() {
                seen.label = name.unwrap_or_default();
            }
            continue;
        }
        out.push(OneDrive { label: name.unwrap_or_default(), email, path });
    }
    for o in &mut out {
        if o.label.is_empty() {
            o.label = label_of(&o.path);
        }
    }
    // Personal first: it is what "OneDrive" means to most people.
    out.sort_by_key(|o| o.label != "Personal");
    out
}

/// "Personal" for `...\OneDrive`, "Contoso" for `...\OneDrive - Contoso`.
pub fn label_of(path: &str) -> String {
    let leaf = path.rsplit(['\\', '/']).next().unwrap_or("");
    match leaf.split_once(" - ") {
        Some((_, org)) if !org.trim().is_empty() => org.trim().to_string(),
        _ => "Personal".to_string(),
    }
}

#[cfg(windows)]
mod reg {
    use windows::core::HSTRING;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};

    fn get(hive: HKEY, sub: &str, name: &str) -> Option<String> {
        let (sub, name) = (HSTRING::from(sub), HSTRING::from(name));
        let mut buffer = [0u16; 1024];
        let mut size = (buffer.len() * 2) as u32;
        // SAFETY: the buffer is local and its true size in bytes is given.
        let done = unsafe { RegGetValueW(hive, &sub, &name, RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut size)) };
        let text = done.is_ok().then(|| String::from_utf16_lossy(&buffer[..(size as usize / 2).saturating_sub(1)]))?;
        Some(text).filter(|t| !t.trim().is_empty())
    }

    pub fn user(sub: &str, name: &str) -> Option<String> {
        get(HKEY_CURRENT_USER, sub, name)
    }

    pub fn machine(sub: &str, name: &str) -> Option<String> {
        get(HKEY_LOCAL_MACHINE, sub, name)
    }
}

#[cfg(not(windows))]
mod reg {
    pub fn user(_: &str, _: &str) -> Option<String> {
        None
    }
    pub fn machine(_: &str, _: &str) -> Option<String> {
        None
    }
}

/// Every OneDrive folder this person has: the accounts OneDrive keeps in the registry, then the environment variables
/// Windows sets (a fallback for a OneDrive that has not written its accounts yet).
fn detect_onedrive() -> Vec<OneDrive> {
    let mut found: Vec<(String, Option<String>, Option<String>)> = Vec::new();
    let mut names = vec!["Personal".to_string()];
    names.extend((1..=9).map(|n| format!("Business{n}")));
    for name in names {
        let sub = format!("Software\\Microsoft\\OneDrive\\Accounts\\{name}");
        if let Some(folder) = reg::user(&sub, "UserFolder") {
            let label = if name == "Personal" { Some("Personal".to_string()) } else { reg::user(&sub, "DisplayName") };
            found.push((folder, label, reg::user(&sub, "UserEmail")));
        }
    }
    for var in ["OneDriveConsumer", "OneDriveCommercial", "OneDrive"] {
        if let Some(path) = std::env::var_os(var).map(|p| p.to_string_lossy().into_owned()) {
            let label = (var == "OneDriveConsumer").then(|| "Personal".to_string());
            found.push((path, label, None));
        }
    }
    merge_found(found, |p| Path::new(p).is_dir())
}

#[tauri::command]
pub fn onedrive_folders() -> Vec<OneDrive> {
    detect_onedrive()
}

// ---------------------------------------------------------------------------------------------------------------------
// the PC, for a bug report

pub fn describe_pc(product: &str, display: &str, build: &str, arch: &str) -> String {
    // The registry still says "Windows 10" on Windows 11; from build 22000 it is 11.
    let number: u32 = build.trim().parse().unwrap_or(0);
    let name = if number >= 22000 { product.replacen("Windows 10", "Windows 11", 1) } else { product.to_string() };
    let name = if name.trim().is_empty() { "Windows".to_string() } else { name };
    // "Windows 11 Home Single Language" says more about the licence than about the PC: keep the family only.
    let family: String = name.split_whitespace().take(2).collect::<Vec<_>>().join(" ");
    let mut out = family;
    if !display.trim().is_empty() {
        out.push(' ');
        out.push_str(display.trim());
    }
    if number > 0 {
        out.push_str(&format!(" (build {number})"));
    }
    out.push_str(", ");
    out.push_str(arch);
    out
}

fn arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "ARM64"
    } else if cfg!(target_arch = "x86_64") {
        "x64"
    } else {
        "x86"
    }
}

#[tauri::command]
pub fn pc_details() -> String {
    const SUB: &str = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion";
    let product = reg::machine(SUB, "ProductName").unwrap_or_default();
    let display = reg::machine(SUB, "DisplayVersion").unwrap_or_default();
    let build = reg::machine(SUB, "CurrentBuildNumber").or_else(|| reg::machine(SUB, "CurrentBuild")).unwrap_or_default();
    describe_pc(&product, &display, &build, arch())
}

// ---------------------------------------------------------------------------------------------------------------------
// notifications

/// "enabled", "disabledForUser", "disabledForApplication", "disabledByGroupPolicy", "disabledByManifest", or "unknown".
#[tauri::command]
pub fn notify_status() -> String {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::UI::Notifications::ToastNotificationManager;
        let notifier = ToastNotificationManager::CreateToastNotifier()
            .or_else(|_| ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(crate::notify::AUMID)));
        if let Ok(notifier) = notifier {
            if let Ok(setting) = notifier.Setting() {
                return match setting.0 {
                    0 => "enabled",
                    1 => "disabledForApplication",
                    2 => "disabledForUser",
                    3 => "disabledByGroupPolicy",
                    4 => "disabledByManifest",
                    _ => "unknown",
                }
                .to_string();
            }
        }
    }
    "unknown".to_string()
}

// ---------------------------------------------------------------------------------------------------------------------
// quiet mode, readable at start-up

fn native_file() -> PathBuf {
    crate::workspace::anchor_dir().join("native.json")
}

fn read_native() -> Value {
    std::fs::read_to_string(native_file())
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

/// Quiet mode was on when Plume last ran: a launch by hand then starts in the tray.
pub fn quiet_start() -> bool {
    read_native()["quiet"].as_bool().unwrap_or(false)
}

#[tauri::command]
pub fn settings_quiet_start(on: bool) -> Result<(), String> {
    let mut v = read_native();
    if v["quiet"].as_bool().unwrap_or(false) == on {
        return Ok(());
    }
    v["quiet"] = Value::Bool(on);
    crate::workspace::atomic_write(&native_file(), &v.to_string()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(path: &str, name: Option<&str>, email: Option<&str>) -> (String, Option<String>, Option<String>) {
        (path.to_string(), name.map(str::to_string), email.map(str::to_string))
    }

    #[test]
    fn labels_come_from_the_folder_name() {
        assert_eq!(label_of(r"C:\Users\me\OneDrive"), "Personal");
        assert_eq!(label_of(r"C:\Users\me\OneDrive - Contoso Ltd"), "Contoso Ltd");
        assert_eq!(label_of(r"D:\Cloud\OneDrive - "), "Personal");
    }

    #[test]
    fn the_same_folder_from_two_sources_is_one() {
        let list = merge_found(
            vec![
                found(r"C:\Users\me\OneDrive\", Some("Personal"), Some("me@outlook.com")),
                found(r"c:\users\me\onedrive", None, None),
                found(r"C:\Users\me\OneDrive - Contoso", Some("Contoso"), None),
                found(r"C:\gone", None, None),
                found("", None, None),
            ],
            |p| !p.ends_with("gone"),
        );
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].path, r"C:\Users\me\OneDrive");
        assert_eq!(list[0].email.as_deref(), Some("me@outlook.com"));
        assert_eq!(list[1].label, "Contoso");
    }

    #[test]
    fn personal_comes_first_and_unnamed_ones_are_named() {
        let list = merge_found(vec![found(r"C:\Users\me\OneDrive - Contoso", None, None), found(r"C:\Users\me\OneDrive", None, None)], |_| true);
        assert_eq!(list[0].label, "Personal");
        assert_eq!(list[1].label, "Contoso");
    }

    #[test]
    fn the_pc_is_described_in_a_line() {
        assert_eq!(describe_pc("Windows 10 Home Single Language", "25H2", "26200", "x64"), "Windows 11 25H2 (build 26200), x64");
        assert_eq!(describe_pc("Windows 10 Pro", "22H2", "19045", "ARM64"), "Windows 10 22H2 (build 19045), ARM64");
        assert_eq!(describe_pc("", "", "", "x64"), "Windows, x64");
    }
}
