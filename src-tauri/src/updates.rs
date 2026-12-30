//! In-app updates. The app looks for a newer signed release on GitHub (the address in tauri.conf.json), tells the page, and
//! installs it only when the person says so. The update is checked against the public key in tauri.conf.json before it runs.

use serde_json::{json, Value};
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

/// The newer version, if there is one: {version, notes, date}. None when up to date.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Value>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await {
        Ok(Some(u)) => Ok(Some(json!({ "version": u.version, "notes": u.body, "date": u.date.map(|d| d.to_string()) }))),
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Downloads and installs the newer version, then the installer restarts Plume. The page saves its work first.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else { return Err("Plume is up to date.".into()) };
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}

/// Asks, with a Windows message box, whether to install the newer version. True for "Install and restart". Shown even when
/// Plume's window is hidden in the tray.
#[tauri::command]
pub async fn update_ask(app: AppHandle, version: String, notes: Option<String>) -> Result<bool, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let mut text = format!("Plume {version} is ready to install. Plume will save your work, update and restart.");
    if let Some(n) = notes.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()) {
        text.push_str("\n\nWhat's new:\n");
        text.push_str(&n.chars().take(600).collect::<String>());
    }
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .message(text)
            .title("Plume update")
            .kind(MessageDialogKind::Info)
            .buttons(MessageDialogButtons::OkCancelCustom("Install and restart".into(), "Later".into()))
            .blocking_show()
    })
    .await
    .map_err(|e| e.to_string())
}
