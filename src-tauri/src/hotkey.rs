//! The global quick-add shortcut. OWNER: R1.
//!
//! The Rust side always toggles the quick panel itself when the shortcut is pressed, and also emits `hotkey://quick`
//! for the UI's information (the UI must not toggle the panel again). The last choice is kept in
//! `%APPDATA%\Plume\native.json` so the shortcut works from the moment the app starts.
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const DEFAULT: &str = "Ctrl+Alt+Space";

/// The accelerator registered now.
static CURRENT: Mutex<Option<String>> = Mutex::new(None);

fn native_file() -> std::path::PathBuf {
    crate::workspace::anchor_dir().join("native.json")
}

fn saved() -> Option<Option<String>> {
    let text = std::fs::read_to_string(native_file()).ok()?;
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let key = v.as_object()?.get("hotkey")?;
    Some(key.as_str().map(str::to_string))
}

fn save(accelerator: Option<&str>) {
    let mut v = std::fs::read_to_string(native_file()).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}));
    v["hotkey"] = accelerator.map(Value::from).unwrap_or(Value::Null);
    let _ = crate::workspace::atomic_write(&native_file(), &v.to_string());
}

/// Registers `accelerator` (or nothing). Not for the main thread: the plugin waits for it.
fn apply(app: &AppHandle, accelerator: Option<&str>) -> Result<(), String> {
    let keys = app.global_shortcut();
    let mut current = CURRENT.lock().unwrap_or_else(|e| e.into_inner());
    let accelerator = accelerator.map(str::trim).filter(|a| !a.is_empty());
    if current.as_deref() == accelerator {
        return Ok(());
    }
    if let Some(old) = current.take() {
        let _ = keys.unregister(old.as_str());
    }
    if let Some(new) = accelerator {
        keys.on_shortcut(new, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                let app = app.clone();
                // Not on the event thread: showing a window from here can hang.
                std::thread::spawn(move || {
                    crate::window::toggle_panel(&app, None);
                    let _ = app.emit("hotkey://quick", ());
                });
            }
        })
        .map_err(|e| format!("{new} could not be taken: {e}. Another program may be using it."))?;
        *current = Some(new.to_string());
    }
    Ok(())
}

/// At start-up: the saved shortcut, else the default.
pub fn start(app: &AppHandle) {
    let wanted = saved().unwrap_or_else(|| Some(DEFAULT.to_string()));
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = apply(&app, wanted.as_deref());
    });
}

#[tauri::command]
pub async fn hotkey_set(app: AppHandle, accelerator: Option<String>) -> Result<(), String> {
    let result = apply(&app, accelerator.as_deref());
    save(accelerator.as_deref().map(str::trim).filter(|a| !a.is_empty()));
    result
}
