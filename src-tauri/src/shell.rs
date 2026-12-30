//! Opening things, file dialogs, autostart, print, locale, version. OWNER: R1.
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

// ---------------- opening ----------------

/// Files that run code when opened. Documents, images, folders and links are fine; these are not.
const RUNNABLE: [&str; 24] = [
    "exe", "com", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "msi", "msp", "scr", "pif", "hta", "cpl", "reg", "lnk", "jar", "dll", "appx", "msix",
];
/// Links that are not for opening from a note.
const BLOCKED_SCHEMES: [&str; 8] = ["file", "javascript", "vbscript", "data", "ms-msdt", "search-ms", "search", "ms-officecmd"];

/// Whether `target` (a link or a path) may be handed to Windows to open.
pub fn may_open(target: &str) -> bool {
    let t = target.trim();
    if t.is_empty() || t.contains('\0') {
        return false;
    }
    if let Some((scheme, _)) = t.split_once(':') {
        // "C:\folder" is a path; anything longer before the colon is a link scheme.
        if scheme.len() > 1 && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')) {
            return !BLOCKED_SCHEMES.iter().any(|b| b.eq_ignore_ascii_case(scheme));
        }
    }
    let ext = std::path::Path::new(t).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    !RUNNABLE.contains(&ext.as_str())
}

#[tauri::command]
pub fn shell_open(target: String) -> Result<(), String> {
    if !may_open(&target) {
        return Err("That kind of link or file is not opened from Plume.".into());
    }
    open::that_detached(target.trim()).map_err(|e| e.to_string())
}

/// Opens File Explorer with the file selected.
#[tauri::command]
pub fn shell_reveal(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let path = path.replace('/', "\\");
        std::process::Command::new("explorer").raw_arg(format!("/select,\"{path}\"")).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let parent = std::path::Path::new(&path).parent().map(|p| p.to_path_buf()).unwrap_or_default();
        open::that_detached(parent).map_err(|e| e.to_string())
    }
}

// ---------------- dialogs ----------------

#[derive(Deserialize, Debug, Default)]
pub struct Filter {
    name: String,
    #[serde(default)]
    extensions: Vec<String>,
}

#[derive(Deserialize, Debug, Default)]
pub struct PickOptions {
    #[serde(default)]
    filters: Vec<Filter>,
    #[serde(default)]
    multiple: bool,
}

fn dialog(app: &AppHandle, window: &WebviewWindow, filters: &[Filter]) -> FileDialogBuilder<tauri::Wry> {
    let mut d = app.dialog().file();
    // Over the main window; the panel hides when it loses focus, so it cannot be a parent.
    if window.label() == crate::window::MAIN {
        d = d.set_parent(window);
    }
    for f in filters {
        let ext: Vec<&str> = f.extensions.iter().map(|e| e.trim_start_matches(['*', '.'])).collect();
        d = d.add_filter(&f.name, &ext);
    }
    d
}

fn path_text(p: tauri_plugin_dialog::FilePath) -> Result<String, String> {
    Ok(p.into_path().map_err(|e| e.to_string())?.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn pick_file(app: AppHandle, window: WebviewWindow, o: Option<PickOptions>) -> Result<Option<Vec<String>>, String> {
    let o = o.unwrap_or_default();
    let d = dialog(&app, &window, &o.filters);
    if o.multiple {
        match d.blocking_pick_files() {
            Some(list) => Ok(Some(list.into_iter().map(path_text).collect::<Result<_, _>>()?)),
            None => Ok(None),
        }
    } else {
        match d.blocking_pick_file() {
            Some(one) => Ok(Some(vec![path_text(one)?])),
            None => Ok(None),
        }
    }
}

#[tauri::command]
pub async fn pick_folder(app: AppHandle, window: WebviewWindow) -> Result<Option<String>, String> {
    dialog(&app, &window, &[]).blocking_pick_folder().map(path_text).transpose()
}

#[derive(Deserialize, Debug)]
pub struct SaveOptions {
    name: String,
    content: String,
    #[serde(default)]
    base64: bool,
    #[serde(default)]
    filters: Vec<Filter>,
}

#[tauri::command]
pub async fn save_file(app: AppHandle, window: WebviewWindow, o: SaveOptions) -> Result<Option<String>, String> {
    let bytes = if o.base64 {
        base64::engine::general_purpose::STANDARD.decode(o.content.trim()).map_err(|e| e.to_string())?
    } else {
        o.content.clone().into_bytes()
    };
    let Some(chosen) = dialog(&app, &window, &o.filters).set_file_name(&o.name).blocking_save_file() else { return Ok(None) };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

// ---------------- reading files ----------------

#[tauri::command]
pub async fn read_file_base64(path: String) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub async fn read_file_text(path: String) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
    Ok(String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string())
}

// ---------------- autostart, print, version, locale ----------------

#[tauri::command]
pub async fn autostart_get(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn autostart_set(app: AppHandle, on: bool) -> Result<(), String> {
    let launch = app.autolaunch();
    if on { launch.enable() } else { launch.disable() }.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn print_page(window: WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

/// The current page printed to a PDF, as base64 (WebView2's PrintToPdf, no print dialog). The page's print styles apply, so
/// the notes editor can print one page of its own. Used by "Export as PDF…" to save straight to a file as the Mac does.
#[tauri::command]
pub async fn print_to_pdf(window: WebviewWindow) -> Result<String, String> {
    #[cfg(windows)]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        static N: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!("plume-print-{}-{}.pdf", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let target = path.to_string_lossy().into_owned();
        let sender = tx.clone();
        window
            .with_webview(move |webview| {
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_7;
                use webview2_com::PrintToPdfCompletedHandler;
                use windows_core_webview::{Interface, HSTRING};
                let started: Result<(), String> = (|| unsafe {
                    let core = webview.controller().CoreWebView2().map_err(|e| e.to_string())?;
                    let core: ICoreWebView2_7 = core.cast().map_err(|e| e.to_string())?;
                    let done = sender.clone();
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
                        let _ = done.send(match result {
                            Ok(()) if ok => Ok(()),
                            Ok(()) => Err("Windows could not make the PDF.".to_string()),
                            Err(e) => Err(e.to_string()),
                        });
                        Ok(())
                    }));
                    core.PrintToPdf(&HSTRING::from(target.as_str()), None, &handler).map_err(|e| e.to_string())
                })();
                if let Err(e) = started {
                    let _ = sender.send(Err(e));
                }
            })
            .map_err(|e| e.to_string())?;
        drop(tx);
        let outcome = rx.recv_timeout(std::time::Duration::from_secs(60)).map_err(|_| "Making the PDF took too long.".to_string())?;
        let bytes = outcome.and_then(|()| std::fs::read(&path).map_err(|e| e.to_string()));
        let _ = std::fs::remove_file(&path);
        Ok(base64::engine::general_purpose::STANDARD.encode(bytes?))
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Err("PDF export is only available on Windows.".into())
    }
}

#[tauri::command]
pub fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// `{language:"en-CA", region:"CA", timeZone:"America/Toronto"}`.
#[tauri::command]
pub fn system_locale() -> Result<Value, String> {
    let language = language_tag();
    let region = region_code().or_else(|| region_of(&language)).unwrap_or_else(|| "US".into());
    let time_zone = iana_time_zone::get_timezone().unwrap_or_else(|_| "UTC".into());
    // the signed-in Windows account's name, for "Good evening, Sam" on Home (the Mac uses NSFullUserName)
    let user_name = std::env::var("USERNAME").unwrap_or_default();
    Ok(json!({ "language": language, "region": region, "timeZone": time_zone, "userName": user_name }))
}

/// "en-CA" from "en-CA", "zh-Hans-CN", "en_CA.UTF-8"...: the two-letter part after the language, if any.
pub fn region_of(tag: &str) -> Option<String> {
    tag.split(['-', '_']).skip(1).find(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_alphabetic())).map(str::to_ascii_uppercase)
}

#[cfg(windows)]
fn language_tag() -> String {
    use windows::Win32::Globalization::GetUserDefaultLocaleName;
    let mut buf = [0u16; 85];
    // SAFETY: the buffer is local; the call reports the length including the closing zero.
    let n = unsafe { GetUserDefaultLocaleName(&mut buf) };
    if n > 1 {
        String::from_utf16_lossy(&buf[..n as usize - 1])
    } else {
        "en-US".into()
    }
}

#[cfg(windows)]
fn region_code() -> Option<String> {
    use windows::Win32::Globalization::GetUserDefaultGeoName;
    let mut buf = [0u16; 16];
    // SAFETY: as above.
    let n = unsafe { GetUserDefaultGeoName(&mut buf) };
    (n > 1).then(|| String::from_utf16_lossy(&buf[..n as usize - 1])).filter(|r| r.len() == 2 && r.chars().all(|c| c.is_ascii_alphabetic())).map(|r| r.to_ascii_uppercase())
}

#[cfg(not(windows))]
fn language_tag() -> String {
    std::env::var("LANG").ok().and_then(|l| l.split('.').next().map(|s| s.replace('_', "-"))).filter(|l| l.len() >= 2 && l != "C").unwrap_or_else(|| "en-US".into())
}

#[cfg(not(windows))]
fn region_code() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_and_documents_open_programs_do_not() {
        assert!(may_open("https://example.com/a?b=1"));
        assert!(may_open("mailto:a@b.c"));
        assert!(may_open("zoommtg://zoom.us/join?confno=1"));
        assert!(may_open("C:\\Users\\me\\notes.pdf"));
        assert!(may_open("C:\\Users\\me\\Documents"));
        assert!(!may_open("C:\\Windows\\System32\\calc.exe"));
        assert!(!may_open("setup.MSI"));
        assert!(!may_open("javascript:alert(1)"));
        assert!(!may_open("file:///C:/x.txt"));
        assert!(!may_open(""));
    }

    #[test]
    fn region_from_tag() {
        assert_eq!(region_of("en-CA").as_deref(), Some("CA"));
        assert_eq!(region_of("zh-Hans-CN").as_deref(), Some("CN"));
        assert_eq!(region_of("en"), None);
    }
}
