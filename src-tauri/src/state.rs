//! State shared between window.rs, hotkey.rs, notify.rs and lib.rs. OWNER: R1.
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
use std::time::Instant;
use tauri::menu::MenuItem;

pub struct Shared {
    /// When the app started.
    pub launch: Instant,
    /// Started by Windows at sign-in (`--autostart`), or Quiet mode is on: stays in the tray, no window.
    pub autostart: bool,
    /// The quick panel stays when it loses focus.
    pub pinned: AtomicBool,
    /// When each window's page finished loading.
    pub ready: Mutex<HashMap<String, Instant>>,
    /// When the panel last hid itself because it lost focus (so the tray click that caused it does not reopen it).
    pub blur_hid: Mutex<Option<Instant>>,
    /// The day number currently drawn on the tray icon.
    pub tray_day: Mutex<Option<u32>>,
    /// The main window has been shown for this launch.
    pub shown_first: AtomicBool,
    /// The disabled licence line of the tray menu.
    pub license_item: Mutex<Option<MenuItem<tauri::Wry>>>,
    /// The last payload sent to the join bar.
    pub join_payload: Mutex<Option<Value>>,
}

impl Default for Shared {
    fn default() -> Self {
        Self {
            launch: Instant::now(),
            autostart: std::env::args().any(|a| a == "--autostart") || crate::settings::quiet_start(),
            pinned: AtomicBool::new(false),
            ready: Mutex::new(HashMap::new()),
            blur_hid: Mutex::new(None),
            tray_day: Mutex::new(None),
            shown_first: AtomicBool::new(false),
            license_item: Mutex::new(None),
            join_payload: Mutex::new(None),
        }
    }
}
