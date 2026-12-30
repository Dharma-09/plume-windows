//! Main window, tray icon and menu, quick panel, join bar. OWNER: R1.
//!
//! Windows are made lazily from tauri.conf.json (`create:false`). Making a window from the main thread (a synchronous
//! command, a tray or menu callback) can hang Windows, so everything here that may make one runs on its own thread
//! or in an async command.
use crate::state::Shared;
use serde_json::Value;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Listener, Manager, Monitor, PhysicalPosition, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const MAIN: &str = "main";
pub const PANEL: &str = "panel";
pub const JOIN: &str = "join";
const TRAY: &str = "plume";

const PANEL_SIZE: (f64, f64) = (380.0, 560.0);
const JOIN_SIZE: (f64, f64) = (260.0, 44.0);
/// A page that has finished loading still needs a moment before React has attached its listeners.
const GRACE: Duration = Duration::from_millis(450);

static MAKING: Mutex<()> = Mutex::new(());
static PANEL_SHOWN_AT: Mutex<Option<Instant>> = Mutex::new(None);

fn shared(app: &AppHandle) -> tauri::State<'_, Shared> {
    app.state::<Shared>()
}

// ---------------- making windows, knowing when their page is up ----------------

/// Called by the page-load hook of the app builder.
pub fn page_loaded(app: &AppHandle, label: &str) {
    shared(app).ready.lock().unwrap_or_else(|e| e.into_inner()).insert(label.to_string(), Instant::now());
    if label == MAIN {
        let s = shared(app);
        // Launched by hand (or the first launch): show the window. Started by Windows at sign-in: stay in the tray.
        if !s.autostart && !s.shown_first.swap(true, Ordering::SeqCst) {
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(GRACE);
                show_main(&app, None);
            });
        }
    }
}

/// Waits (blocking) until the page of `label` has loaded and had its grace period.
pub fn wait_ready(app: &AppHandle, label: &str, timeout: Duration) -> bool {
    let start = Instant::now();
    loop {
        let at = shared(app).ready.lock().unwrap_or_else(|e| e.into_inner()).get(label).copied();
        if let Some(at) = at {
            std::thread::sleep((at + GRACE).saturating_duration_since(Instant::now()));
            return true;
        }
        if start.elapsed() > timeout {
            return false;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

/// Emits to one window (or all) once its page is up. Returns at once.
pub fn emit_when_ready(app: &AppHandle, label: Option<&'static str>, event: &'static str, payload: Value) {
    let app = app.clone();
    std::thread::spawn(move || {
        wait_ready(&app, label.unwrap_or(MAIN), Duration::from_secs(15));
        let _ = match label {
            Some(l) => app.emit_to(l, event, payload),
            None => app.emit(event, payload),
        };
    });
}

fn make(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    let _one_at_a_time = MAKING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(w) = app.get_webview_window(label) {
        return Some(w);
    }
    let config = app.config().app.windows.iter().find(|w| w.label == label)?.clone();
    WebviewWindowBuilder::from_config(app, &config).ok()?.build().map_err(|_error| {
        #[cfg(debug_assertions)]
        eprintln!("window {label}: {_error}");
    }).ok()
}

fn ensure(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label).or_else(|| make(app, label))
}

// ---------------- where windows go ----------------

/// Left, top, width, height in physical pixels.
pub type Area = (i32, i32, i32, i32);

fn monitor_at(app: &AppHandle, x: f64, y: f64) -> Option<Monitor> {
    let all = app.available_monitors().unwrap_or_default();
    all.iter()
        .find(|m| {
            let (l, t) = (m.position().x as f64, m.position().y as f64);
            x >= l && x < l + m.size().width as f64 && y >= t && y < t + m.size().height as f64
        })
        .cloned()
        .or_else(|| app.primary_monitor().ok().flatten())
        .or_else(|| all.into_iter().next())
}

fn work_area(m: &Monitor) -> Area {
    let w = m.work_area();
    (w.position.x, w.position.y, w.size.width as i32, w.size.height as i32)
}

/// Where a window of `size` goes inside `work`: the bottom-right corner, or centred over `anchor` (the tray icon),
/// always kept inside the work area.
pub fn place_in(work: Area, size: (i32, i32), anchor: Option<Area>, margin: i32) -> (i32, i32) {
    let (wl, wt, ww, wh) = work;
    let (right, bottom) = (wl + ww, wt + wh);
    let max_x = (right - size.0 - margin).max(wl);
    let max_y = (bottom - size.1 - margin).max(wt);
    let (mut x, mut y) = (max_x, max_y);
    if let Some((al, at, aw, ah)) = anchor {
        x = al + aw / 2 - size.0 / 2;
        // A taskbar along the top: open below the icon.
        y = if at + ah / 2 < wt + wh / 2 { wt + margin } else { max_y };
    }
    (x.min(max_x).max(wl + margin.min(max_x - wl).max(0)), y.min(max_y).max(wt))
}

fn place_window(app: &AppHandle, window: &WebviewWindow, logical: (f64, f64), anchor: Option<Area>, primary: bool) {
    let centre = anchor.map(|(l, t, w, h)| (f64::from(l + w / 2), f64::from(t + h / 2))).or_else(|| app.cursor_position().ok().map(|p| (p.x, p.y)));
    let monitor = centre.filter(|_| !primary).and_then(|(x, y)| monitor_at(app, x, y)).or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let scale = monitor.scale_factor();
    let size = ((logical.0 * scale).round() as i32, (logical.1 * scale).round() as i32);
    let _ = window.set_size(LogicalSize::new(logical.0, logical.1));
    let (x, y) = place_in(work_area(&monitor), size, anchor, (12.0 * scale).round() as i32);
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

// ---------------- the main window ----------------

fn locked() -> bool {
    crate::license::locked()
}

/// Shows and focuses the main window; `route` goes to the UI as `route://go`.
pub fn show_main(app: &AppHandle, route: Option<String>) {
    let Some(window) = ensure(app, MAIN) else { return };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    if let Some(route) = route {
        emit_when_ready(app, Some(MAIN), "route://go", Value::String(route));
    }
}

#[tauri::command]
pub async fn window_show_main(app: AppHandle, route: Option<String>) -> Result<(), String> {
    show_main(&app, route);
    Ok(())
}

// ---------------- the quick panel ----------------

pub fn show_panel(app: &AppHandle, anchor: Option<Area>) {
    let Some(window) = ensure(app, PANEL) else { return };
    wait_ready(app, PANEL, Duration::from_secs(4));
    place_window(app, &window, PANEL_SIZE, anchor, false);
    *shared(app).blur_hid.lock().unwrap_or_else(|e| e.into_inner()) = None;
    *PANEL_SHOWN_AT.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    let _ = window.show();
    let _ = window.set_focus();
    let _ = app.emit_to(PANEL, "panel://shown", ());
}

/// Tray click and the shortcut: show the panel, or hide it if it is up. With an expired licence the full window opens
/// instead (it carries the lock screen).
pub fn toggle_panel(app: &AppHandle, anchor: Option<Area>) {
    if locked() {
        return show_main(app, None);
    }
    if let Some(window) = app.get_webview_window(PANEL) {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
            return;
        }
    }
    // The click that is toggling us just took the focus off the panel, which hid it: that click means "close".
    let just_hid = shared(app).blur_hid.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|t| t.elapsed() < Duration::from_millis(400));
    if just_hid {
        return;
    }
    show_panel(app, anchor);
}

#[tauri::command]
pub async fn window_toggle_panel(app: AppHandle) -> Result<(), String> {
    toggle_panel(&app, None);
    Ok(())
}

#[tauri::command]
pub fn window_hide_panel(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(PANEL) {
        let _ = w.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn window_pin_panel(app: AppHandle, on: bool) -> Result<(), String> {
    shared(&app).pinned.store(on, Ordering::SeqCst);
    Ok(())
}

// ---------------- the join bar ----------------

pub fn show_join(app: &AppHandle, payload: Option<Value>) {
    let payload = payload.filter(|p| !p.is_null());
    let Some(payload) = payload else {
        if let Some(w) = app.get_webview_window(JOIN) {
            let _ = app.emit_to(JOIN, "join://state", Value::Null);
            let _ = w.hide();
        }
        *shared(app).join_payload.lock().unwrap_or_else(|e| e.into_inner()) = None;
        return;
    };
    let Some(window) = ensure(app, JOIN) else { return };
    wait_ready(app, JOIN, Duration::from_secs(4));
    // A prompt must never take the keyboard away from whatever is being typed.
    let _ = window.set_focusable(false);
    place_window(app, &window, JOIN_SIZE, None, true);
    let _ = window.show();
    *shared(app).join_payload.lock().unwrap_or_else(|e| e.into_inner()) = Some(payload.clone());
    let _ = app.emit_to(JOIN, "join://state", payload.clone());
    // For a page that was only just made, once more after its listeners are surely up.
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        if let Some(current) = shared(&app).join_payload.lock().unwrap_or_else(|e| e.into_inner()).clone() {
            let _ = app.emit_to(JOIN, "join://state", current);
        }
    });
}

#[tauri::command]
pub async fn window_join(app: AppHandle, o: Option<Value>) -> Result<(), String> {
    show_join(&app, o);
    Ok(())
}

// ---------------- window events ----------------

/// Closing hides (the app lives in the tray). The panel hides when it loses focus unless it is pinned.
pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = window.hide();
        }
        WindowEvent::Focused(false) if window.label() == PANEL => {
            let app = window.app_handle();
            let s = shared(app);
            if s.pinned.load(Ordering::SeqCst) {
                return;
            }
            // Focus can flicker while the panel is only just appearing.
            let fresh = PANEL_SHOWN_AT.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|t| t.elapsed() < Duration::from_millis(250));
            if !fresh && window.is_visible().unwrap_or(false) {
                let _ = window.hide();
                *s.blur_hid.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
            }
        }
        _ => {}
    }
}

/// Quit Plume (main.swift applicationShouldTerminate): the windows that can hold edits (the main window, the quick panel) are
/// asked to save first (`app://quit`) and answer with `app://saved` (the `app_saved` command); then the app exits. Waits at most
/// three seconds, and not at all for a window whose page never loaded. Not for the event loop: it blocks.
pub fn quit(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let targets: Vec<&str> = [MAIN, PANEL]
            .into_iter()
            .filter(|l| app.get_webview_window(l).is_some() && shared(&app).ready.lock().unwrap_or_else(|e| e.into_inner()).contains_key(*l))
            .collect();
        if !targets.is_empty() {
            let (tx, rx) = std::sync::mpsc::channel::<()>();
            let id = app.listen("app://saved", move |_| {
                let _ = tx.send(());
            });
            for label in &targets {
                let _ = app.emit_to(*label, "app://quit", ());
            }
            let deadline = Instant::now() + Duration::from_secs(3);
            let mut answered = 0;
            while answered < targets.len() {
                let left = deadline.saturating_duration_since(Instant::now());
                if rx.recv_timeout(left).is_err() {
                    break;
                }
                answered += 1;
            }
            app.unlisten(id);
        }
        app.exit(0);
    });
}

#[tauri::command]
pub async fn app_quit(app: AppHandle) {
    quit(&app)
}

/// A window has saved what it held (answer to `app://quit`).
#[tauri::command]
pub async fn app_saved(app: AppHandle) {
    let _ = app.emit("app://saved", ());
}

// ---------------- the tray ----------------

fn spawn(app: &AppHandle, f: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    std::thread::spawn(move || f(&app));
}

#[cfg(windows)]
fn alt_or_shift_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU, VK_SHIFT};
    // SAFETY: plain query of key state.
    unsafe { (GetAsyncKeyState(VK_MENU.0 as i32) as u16 | GetAsyncKeyState(VK_SHIFT.0 as i32) as u16) & 0x8000 != 0 }
}

#[cfg(not(windows))]
fn alt_or_shift_down() -> bool {
    false
}

fn license_title() -> String {
    crate::license::current()["menuTitle"].as_str().unwrap_or("Plume").to_string()
}

pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let quick = MenuItem::with_id(app, "quick", "Quick Add…", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Plume", true, None::<&str>)?;
    let ask = MenuItem::with_id(app, "ask", "Ask Plume…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let licence = MenuItem::with_id(app, "license", license_title(), false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Plume", true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&quick, &open, &ask, &settings, &line, &licence, &quit])?;
    *shared(app).license_item.lock().unwrap_or_else(|e| e.into_inner()) = Some(licence);

    let mut builder = TrayIconBuilder::with_id(TRAY)
        .tooltip("Plume")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quick" => spawn(app, |a| show_panel(a, None)),
            "open" => spawn(app, |a| show_main(a, None)),
            "ask" => spawn(app, |a| show_main(a, Some("ask".into()))),
            "settings" => spawn(app, |a| show_main(a, Some("settings".into()))),
            "quit" => crate::window::quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event {
                let p = rect.position.to_physical::<i32>(1.0);
                let s = rect.size.to_physical::<u32>(1.0);
                let anchor = (p.x, p.y, s.width as i32, s.height as i32);
                let big = alt_or_shift_down();
                spawn(tray.app_handle(), move |a| if big { show_main(a, None) } else { toggle_panel(a, Some(anchor)) });
            }
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    } else {
        let (rgba, w, h) = date_icon(app_day());
        builder = builder.icon(Image::new_owned(rgba, w, h));
    }
    builder.build(app)?;

    // The licence line follows the licence.
    let handle = app.clone();
    app.listen("license://changed", move |_| {
        if let Some(item) = shared(&handle).license_item.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            let _ = item.set_text(license_title());
        }
    });
    Ok(())
}

fn app_day() -> u32 {
    use chrono::Datelike;
    chrono::Local::now().day()
}

fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        s.chars().take(max.saturating_sub(1)).collect::<String>() + "…"
    }
}

/// The tooltip text: the title (next event) first, then the tooltip. Windows allows 127 characters.
pub fn tooltip_text(tooltip: &str, title: Option<&str>) -> String {
    let title = title.map(str::trim).filter(|t| !t.is_empty());
    let tooltip = tooltip.trim();
    let text = match (title, tooltip.is_empty()) {
        (Some(t), false) => format!("{t}\n{tooltip}"),
        (Some(t), true) => t.to_string(),
        (None, false) => tooltip.to_string(),
        (None, true) => "Plume".to_string(),
    };
    clip(&text, 120)
}

#[derive(serde::Deserialize, Debug)]
pub struct TrayOptions {
    #[serde(default)]
    tooltip: String,
    day: Option<i64>,
    title: Option<String>,
}

#[tauri::command]
pub async fn tray_set(app: AppHandle, o: TrayOptions) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY) else { return Ok(()) };
    tray.set_tooltip(Some(tooltip_text(&o.tooltip, o.title.as_deref()))).map_err(|e| e.to_string())?;
    let want = o.day.filter(|d| (1..=31).contains(d)).map(|d| d as u32);
    let s = shared(&app);
    let mut current = s.tray_day.lock().unwrap_or_else(|e| e.into_inner());
    if *current != want {
        match want {
            Some(day) => {
                let (rgba, w, h) = date_icon(day);
                tray.set_icon(Some(Image::new_owned(rgba, w, h))).map_err(|e| e.to_string())?;
            }
            None => {
                if let Some(icon) = app.default_window_icon().cloned() {
                    tray.set_icon(Some(icon)).map_err(|e| e.to_string())?;
                }
            }
        }
        *current = want;
    }
    Ok(())
}

/// No Windows tray equivalent of a count badge: accepted and ignored.
#[tauri::command]
pub fn tray_badge(n: i64) -> Result<(), String> {
    let _ = n;
    Ok(())
}

// ---------------- the calendar-date tray icon ----------------

const FONT: [[u8; 7]; 10] = [
    [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
    [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
    [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
    [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
    [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
    [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
    [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
    [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
    [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
    [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
];

pub const ICON: u32 = 32;
const HEADER: [u8; 4] = [226, 62, 62, 255];
const PAPER: [u8; 4] = [250, 250, 252, 255];
const EDGE: [u8; 4] = [190, 192, 200, 255];
const INK: [u8; 4] = [34, 36, 44, 255];

/// A small calendar page showing `day` (1-31): red header, white body, the number in a 5x7 pixel font at 2x.
/// Returns RGBA bytes, width, height.
pub fn date_icon(day: u32) -> (Vec<u8>, u32, u32) {
    let n = ICON as i32;
    let mut px = vec![0u8; (ICON * ICON * 4) as usize];
    let (left, top, right, bottom, radius) = (2, 3, n - 3, n - 3, 4);
    let mut set = |x: i32, y: i32, c: [u8; 4]| {
        if (0..n).contains(&x) && (0..n).contains(&y) {
            let i = ((y * n + x) * 4) as usize;
            px[i..i + 4].copy_from_slice(&c);
        }
    };
    for y in top..=bottom {
        for x in left..=right {
            // Rounded corners.
            let dx = (left + radius - x).max(x - (right - radius)).max(0);
            let dy = (top + radius - y).max(y - (bottom - radius)).max(0);
            if dx * dx + dy * dy > radius * radius {
                continue;
            }
            let edge = x == left || x == right || y == top || y == bottom || dx * dx + dy * dy > (radius - 1) * (radius - 1);
            let colour = if y < top + 7 { HEADER } else if edge { EDGE } else { PAPER };
            set(x, y, colour);
        }
    }
    let text = day.clamp(1, 31).to_string();
    let scale = 2;
    let glyph_w = 5 * scale;
    let gap = 2;
    let total = text.len() as i32 * glyph_w + (text.len() as i32 - 1) * gap;
    let x0 = (n - total) / 2;
    let y0 = top + 7 + (bottom - (top + 7) - 7 * scale) / 2 + 1;
    for (i, ch) in text.chars().enumerate() {
        let glyph = FONT[ch.to_digit(10).unwrap_or(0) as usize];
        let gx = x0 + i as i32 * (glyph_w + gap);
        for (row, bits) in glyph.iter().enumerate() {
            for col in 0..5 {
                if bits >> (4 - col) & 1 == 1 {
                    for sy in 0..scale {
                        for sx in 0..scale {
                            set(gx + col * scale + sx, y0 + row as i32 * scale + sy, INK);
                        }
                    }
                }
            }
        }
    }
    (px, ICON, ICON)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(px: &[u8], x: u32, y: u32) -> [u8; 4] {
        let i = ((y * ICON + x) * 4) as usize;
        [px[i], px[i + 1], px[i + 2], px[i + 3]]
    }

    #[test]
    fn icon_has_size_header_and_ink() {
        let (px, w, h) = date_icon(7);
        assert_eq!((w, h), (32, 32));
        assert_eq!(px.len(), 32 * 32 * 4);
        assert_eq!(at(&px, 16, 5), HEADER);
        assert_eq!(at(&px, 0, 0)[3], 0, "corner is transparent");
        assert_eq!(at(&px, 3, 4)[3], 0, "rounded corner");
        assert!(px.chunks(4).any(|p| p == INK), "the number is drawn");
        assert_eq!(at(&px, 16, 24)[3], 255);
    }

    #[test]
    fn every_day_looks_different() {
        let all: Vec<Vec<u8>> = (1..=31).map(|d| date_icon(d).0).collect();
        for i in 0..all.len() {
            for j in i + 1..all.len() {
                assert_ne!(all[i], all[j], "{} and {}", i + 1, j + 1);
            }
        }
    }

    #[test]
    fn digits_stay_inside_the_card() {
        for d in 1..=31 {
            let (px, _, _) = date_icon(d);
            for y in 0..ICON {
                for x in 0..ICON {
                    if at(&px, x, y) == INK {
                        assert!((3..=ICON - 3).contains(&x) && (10..ICON - 3).contains(&y), "day {d} ink at {x},{y}");
                    }
                }
            }
        }
    }

    #[test]
    fn placement_stays_in_the_work_area() {
        let work = (0, 0, 1920, 1040);
        assert_eq!(place_in(work, (380, 560), None, 12), (1920 - 380 - 12, 1040 - 560 - 12));
        // Icon near the right edge: still inside.
        let (x, y) = place_in(work, (380, 560), Some((1880, 1040, 24, 40)), 12);
        assert!(x + 380 <= 1920 - 12 && x >= 0 && y + 560 <= 1040);
        // Icon in the middle: centred over it.
        let (x, _) = place_in(work, (380, 560), Some((900, 1040, 24, 40)), 12);
        assert_eq!(x, 912 - 190);
        // Taskbar at the top: below it.
        let (_, y) = place_in((0, 40, 1920, 1040), (380, 560), Some((1800, 0, 24, 40)), 12);
        assert_eq!(y, 52);
        // A window bigger than the area does not panic.
        let _ = place_in((0, 0, 300, 300), (380, 560), None, 12);
    }

    #[test]
    fn tooltip_joins_title_and_tooltip() {
        assert_eq!(tooltip_text("Plume", None), "Plume");
        assert_eq!(tooltip_text("3 tasks", Some("Standup 10:00")), "Standup 10:00\n3 tasks");
        assert_eq!(tooltip_text("", None), "Plume");
        assert!(tooltip_text(&"x".repeat(300), None).chars().count() <= 120);
    }
}
