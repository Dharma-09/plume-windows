//! workspace.json on disk, its watcher, page history and the small `appdata` files beside it. OWNER: backend agent R1.
//!
//! Where it lives: `%APPDATA%\Plume` unless `%APPDATA%\Plume\location.json` (`{"folder": "<path>"}`) says otherwise.
//! `folder()`, `workspace_path()` and `modified_ms()` are plain functions (no Tauri state), so the `--mcp` process can use them.

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const FILE: &str = "workspace.json";
const KEEP_VERSIONS: usize = 40;
/// Files in the folder that belong to Plume itself and are not reachable through `appdata_*`.
const RESERVED: [&str; 3] = [FILE, "location.json", "native.json"];

/// Serialises writes and the watcher's reading, so a write is always recorded as ours before the watcher judges it.
static LOCK: Mutex<()> = Mutex::new(());
/// The modified time (ms) of workspace.json as we last wrote or announced it. 0 = absent.
static SEEN_WORKSPACE: AtomicU64 = AtomicU64::new(0);
static SEEN_OTHER: Mutex<Option<HashMap<String, u64>>> = Mutex::new(None);
static COUNTER: AtomicU64 = AtomicU64::new(0);

/// Keeps the watcher alive; replacing it stops the old one.
#[derive(Default)]
pub struct Watch(Mutex<Option<RecommendedWatcher>>);

// ---------------- where things are ----------------

/// `%APPDATA%\Plume`: always where `location.json` is kept.
pub fn anchor_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("AppData").join("Roaming")))
        .unwrap_or_else(std::env::temp_dir);
    base.join("Plume")
}

fn location_file() -> PathBuf {
    anchor_dir().join("location.json")
}

/// The folder holding workspace.json (not created here).
pub fn folder() -> PathBuf {
    let chosen = fs::read_to_string(location_file())
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok())
        .and_then(|v| v["folder"].as_str().map(str::to_string))
        .filter(|s| !s.trim().is_empty());
    chosen.map(PathBuf::from).unwrap_or_else(anchor_dir)
}

pub fn workspace_path() -> PathBuf {
    folder().join(FILE)
}

/// Modified time in ms since the epoch; `None` when the file does not exist.
pub fn modified_ms(path: &Path) -> Option<u64> {
    let t = fs::metadata(path).ok()?.modified().ok()?;
    Some(t.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// True when a write that expected `expected` must be refused because the file is at `current`.
pub fn is_conflict(current: Option<u64>, expected: Option<u64>) -> bool {
    current != expected
}

// ---------------- atomic writing ----------------

/// Temp file in the same folder, then rename over the target. Retries a few times: OneDrive and virus scanners can
/// hold the target open for a moment.
pub fn atomic_write(path: &Path, text: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let temp = path.with_file_name(format!("{name}.{}.{}.tmp", std::process::id(), COUNTER.fetch_add(1, Ordering::Relaxed)));
    {
        let mut f = fs::File::create(&temp)?;
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
    }
    let mut last = None;
    for attempt in 0..8 {
        match fs::rename(&temp, path) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(Duration::from_millis(40 * (attempt + 1)));
            }
        }
    }
    let _ = fs::remove_file(&temp);
    Err(last.unwrap_or_else(|| std::io::Error::other("rename failed")))
}

/// `expected`: `None` = no check (force); `Some(stamp)` = the file must be at that stamp (`Some(None)` = absent).
fn write_workspace(json: &str, expected: Option<Option<u64>>) -> Result<u64, String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = workspace_path();
    if let Some(expected) = expected {
        if is_conflict(modified_ms(&path), expected) {
            return Err("conflict".into());
        }
    }
    atomic_write(&path, json).map_err(|e| e.to_string())?;
    let now = modified_ms(&path).unwrap_or_else(|| SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(1));
    SEEN_WORKSPACE.store(now, Ordering::SeqCst);
    Ok(now)
}

// ---------------- commands: workspace.json ----------------

#[tauri::command]
pub fn workspace_read() -> Result<Value, String> {
    let path = workspace_path();
    let shown = path.to_string_lossy().into_owned();
    // The stamp is read before the text: if the file is rewritten in between, the caller holds an old stamp and
    // gets a "conflict" on its next save instead of silently overwriting.
    let modified = modified_ms(&path);
    match fs::read(&path) {
        Ok(bytes) => {
            let text = String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string();
            Ok(json!({ "json": text, "modified": modified, "path": shown }))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({ "json": null, "modified": null, "path": shown })),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn workspace_write(json: String, expected: Option<u64>) -> Result<u64, String> {
    write_workspace(&json, Some(expected))
}

#[tauri::command]
pub fn workspace_write_force(json: String) -> Result<u64, String> {
    write_workspace(&json, None)
}

#[tauri::command]
pub fn workspace_folder() -> Result<String, String> {
    let dir = folder();
    let _ = fs::create_dir_all(&dir);
    Ok(dir.to_string_lossy().into_owned())
}

/// `None` (or an empty string) goes back to `%APPDATA%\Plume`. The workspace file itself is not moved: the caller
/// reads again, and keeps whatever is already in the new folder. An `Attachments` folder is copied over when the new
/// place has none.
#[tauri::command]
pub fn workspace_set_folder(app: AppHandle, path: Option<String>) -> Result<(), String> {
    let old = folder();
    let wanted = path.filter(|p| !p.trim().is_empty());
    if let Some(p) = &wanted {
        fs::create_dir_all(p).map_err(|e| e.to_string())?;
    }
    let value = match &wanted {
        Some(p) => json!({ "folder": p }),
        None => json!({ "folder": null }),
    };
    atomic_write(&location_file(), &value.to_string()).map_err(|e| e.to_string())?;
    let new = folder();
    let _ = fs::create_dir_all(&new);
    if old != new && old.join("Attachments").is_dir() && !new.join("Attachments").exists() {
        let _ = copy_dir(&old.join("Attachments"), &new.join("Attachments"));
    }
    if let Ok(mut seen) = SEEN_OTHER.lock() {
        *seen = None;
    }
    start_watch(&app);
    Ok(())
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

// ---------------- commands: small files beside the workspace ----------------

/// A plain file name ("events.json"): no folders, no `..`, nothing hidden, not one of Plume's own.
pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.starts_with('.')
        && !name.contains("..")
        && !name.chars().any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
        && !name.ends_with(' ')
        && !name.ends_with('.')
        && !RESERVED.iter().any(|r| r.eq_ignore_ascii_case(name))
}

#[tauri::command]
pub fn appdata_read(name: String) -> Result<Option<String>, String> {
    if !valid_name(&name) {
        return Err(format!("not a plain file name: {name}"));
    }
    match fs::read(folder().join(&name)) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn appdata_write(name: String, json: String) -> Result<(), String> {
    if !valid_name(&name) {
        return Err(format!("not a plain file name: {name}"));
    }
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = folder().join(&name);
    atomic_write(&path, &json).map_err(|e| e.to_string())?;
    if let Some(m) = modified_ms(&path) {
        SEEN_OTHER.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(name, m);
    }
    Ok(())
}

// ---------------- history ----------------

fn history_file(id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.len() > 80 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("bad page id".into());
    }
    Ok(folder().join("History").join(format!("{id}.json")))
}

#[tauri::command]
pub fn history_versions(id: String) -> Result<String, String> {
    match fs::read(history_file(&id)?) {
        Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok("[]".into()),
        Err(e) => Err(e.to_string()),
    }
}

/// The caller sends the whole list, newest first (as the Mac app keeps it). Only the newest 40 are kept.
#[tauri::command]
pub fn history_keep(id: String, json: String) -> Result<(), String> {
    let path = history_file(&id)?;
    atomic_write(&path, &trim_history(&json)).map_err(|e| e.to_string())
}

pub fn trim_history(json: &str) -> String {
    match serde_json::from_str::<Value>(json) {
        Ok(Value::Array(mut list)) if list.len() > KEEP_VERSIONS => {
            list.truncate(KEEP_VERSIONS);
            Value::Array(list).to_string()
        }
        _ => json.to_string(),
    }
}

// ---------------- attachments (pictures of pages) ----------------

/// A picture id as the Mac writes it: a UUID, 36 characters of hex and dashes.
fn attachment_id(id: &str) -> Option<String> {
    let ok = id.len() == 36
        && id.chars().enumerate().all(|(i, c)| if matches!(i, 8 | 13 | 18 | 23) { c == '-' } else { c.is_ascii_hexdigit() });
    ok.then(|| id.to_ascii_uppercase())
}

/// Stores a picture (PNG bytes, base64) as `Attachments/<UUID>.png` beside workspace.json, the way the Mac app does,
/// so a page keeps only the id. Never overwrites an existing file. Returns the path written.
#[tauri::command]
pub fn attachment_write(id: String, base64: String) -> Result<String, String> {
    use base64::Engine;
    let id = attachment_id(&id).ok_or("not a picture id")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64.trim()).map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err("empty picture".into());
    }
    let dir = folder().join("Attachments");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{id}.png"));
    if !path.exists() {
        let temp = dir.join(format!("{id}.{}.tmp", COUNTER.fetch_add(1, Ordering::Relaxed)));
        fs::write(&temp, &bytes).map_err(|e| e.to_string())?;
        fs::rename(&temp, &path).map_err(|e| {
            let _ = fs::remove_file(&temp);
            e.to_string()
        })?;
    }
    Ok(path.to_string_lossy().into_owned())
}

// ---------------- the watcher ----------------

/// (Re)starts watching the current workspace folder. `workspace://changed` for workspace.json and
/// `appdata://changed` {name} for other top-level .json files, both only for changes that are not our own.
pub fn start_watch(app: &AppHandle) {
    let dir = folder();
    let _ = fs::create_dir_all(&dir);
    SEEN_WORKSPACE.store(modified_ms(&dir.join(FILE)).unwrap_or(0), Ordering::SeqCst);
    let (tx, rx) = channel::<String>();
    let made = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else { return };
        if !matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_) | EventKind::Any) {
            return;
        }
        for path in event.paths {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.to_ascii_lowercase().ends_with(".json") {
                    let _ = tx.send(name.to_string());
                }
            }
        }
    });
    let Ok(mut watcher) = made else { return };
    if watcher.watch(&dir, RecursiveMode::NonRecursive).is_err() {
        return;
    }
    // The old watcher (if any) drops here: its sender closes, so its thread ends.
    *app.state::<Watch>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(watcher);
    let app = app.clone();
    std::thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut names: HashSet<String> = HashSet::from([first]);
            // Coalesce: wait until things go quiet for a moment.
            loop {
                match rx.recv_timeout(Duration::from_millis(250)) {
                    Ok(n) => {
                        names.insert(n);
                    }
                    Err(RecvTimeoutError::Timeout) | Err(RecvTimeoutError::Disconnected) => break,
                }
            }
            for name in names {
                judge(&app, &dir, &name);
            }
        }
    });
}

fn judge(app: &AppHandle, dir: &Path, name: &str) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let now = modified_ms(&dir.join(name)).unwrap_or(0);
    if name.eq_ignore_ascii_case(FILE) {
        if SEEN_WORKSPACE.swap(now, Ordering::SeqCst) != now {
            let _ = app.emit("workspace://changed", ());
        }
    } else if !RESERVED.iter().any(|r| r.eq_ignore_ascii_case(name)) {
        let mut seen = SEEN_OTHER.lock().unwrap_or_else(|e| e.into_inner());
        let old = seen.get_or_insert_with(HashMap::new).insert(name.to_string(), now);
        if old != Some(now) {
            let _ = app.emit("appdata://changed", json!({ "name": name }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conflict_rules() {
        assert!(!is_conflict(None, None));
        assert!(!is_conflict(Some(5), Some(5)));
        assert!(is_conflict(Some(6), Some(5)));
        assert!(is_conflict(Some(6), None));
        assert!(is_conflict(None, Some(5)));
    }

    #[test]
    fn names() {
        assert!(valid_name("events.json"));
        assert!(!valid_name("../x.json"));
        assert!(!valid_name("a/b.json"));
        assert!(!valid_name("a\\b.json"));
        assert!(!valid_name(""));
        assert!(!valid_name(".hidden"));
        assert!(!valid_name("workspace.json"));
        assert!(!valid_name("C:evil.json"));
    }

    #[test]
    fn history_is_trimmed_to_forty() {
        let list: Vec<u32> = (0..60).collect();
        let out = trim_history(&serde_json::to_string(&list).unwrap());
        let back: Vec<u32> = serde_json::from_str(&out).unwrap();
        assert_eq!(back.len(), 40);
        assert_eq!(back[0], 0);
        assert_eq!(trim_history("not json"), "not json");
    }

    #[test]
    fn attachment_ids() {
        assert_eq!(attachment_id("0e6d3a52-4d5a-4b5a-9f00-123456789abc").as_deref(), Some("0E6D3A52-4D5A-4B5A-9F00-123456789ABC"));
        assert!(attachment_id("../x").is_none());
        assert!(attachment_id("0E6D3A52-4D5A-4B5A-9F00-12345678ZZZZ").is_none());
    }

    #[test]
    fn atomic_write_replaces() {
        let dir = std::env::temp_dir().join(format!("plume-test-{}", std::process::id()));
        let file = dir.join("a.json");
        atomic_write(&file, "one").unwrap();
        atomic_write(&file, "two").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "two");
        assert!(fs::read_dir(&dir).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().ends_with(".tmp")));
        let _ = fs::remove_dir_all(&dir);
    }
}
