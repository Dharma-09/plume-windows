//! Plume for Windows. Module ownership: see each file's header. `lib.rs` wiring: R1.
pub mod updates;
pub mod calendar;
pub mod cli;
pub mod hotkey;
pub mod http;
pub mod license;
pub mod mcp;
pub mod notify;
pub mod secrets;
pub mod settings;
pub mod shell;
pub mod speech;
pub mod state;
pub mod window;
pub mod workspace;

use serde_json::Value;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, RunEvent};

/// What a `plume://` link asks for.
#[derive(Debug, PartialEq, Default)]
pub struct DeepLinkPlan {
    /// Show the quick panel (the composer takes the text from the `deep-link://url` event).
    pub panel: bool,
    /// Show the main window.
    pub main: bool,
    /// Where the main window goes (`route://go`).
    pub route: Option<String>,
}

/// `plume://add?text=…` (panel), `plume://window?mode=week&date=2026-12-16` (route `calendar:week:2026-12-16`),
/// `plume://ask`, `plume://settings`, `plume://join/<code>` (main window; the UI reads the code from the event),
/// anything else (`plume://open`) opens the panel. `None` when it is not a plume link.
pub fn plan_deep_link(link: &str) -> Option<DeepLinkPlan> {
    let url = url::Url::parse(link.trim()).ok()?;
    if url.scheme() != "plume" {
        return None;
    }
    let query = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned()).filter(|v| !v.is_empty());
    let host = url.host_str().map(str::to_ascii_lowercase).unwrap_or_default();
    Some(match host.as_str() {
        "add" => DeepLinkPlan { panel: true, ..Default::default() },
        "window" => {
            let mut route = "calendar".to_string();
            if let Some(mode) = query("mode") {
                route.push(':');
                route.push_str(&mode);
                if let Some(date) = query("date") {
                    route.push(':');
                    route.push_str(&date);
                }
            }
            DeepLinkPlan { main: true, route: Some(route), ..Default::default() }
        }
        "ask" => DeepLinkPlan { main: true, route: Some("ask".into()), ..Default::default() },
        "settings" => DeepLinkPlan { main: true, route: Some("settings".into()), ..Default::default() },
        "join" => DeepLinkPlan { main: true, ..Default::default() },
        _ => DeepLinkPlan { panel: true, ..Default::default() },
    })
}

/// Routes a `plume://` link and forwards it to the UI as the event `deep-link://url`.
pub fn handle_deep_link(app: &AppHandle, link: &str) {
    let Some(plan) = plan_deep_link(link) else { return };
    let (app, link) = (app.clone(), link.trim().to_string());
    std::thread::spawn(move || {
        if plan.panel {
            window::show_panel(&app, None);
        }
        if plan.main {
            window::show_main(&app, plan.route.clone());
        }
        window::emit_when_ready(&app, None, "deep-link://url", Value::String(link));
    });
}

/// Links among the command line arguments (a second launch, or the first one). With none and `raise`, the main
/// window comes up.
fn handle_args(app: &AppHandle, args: &[String], raise: bool) {
    let links: Vec<&String> = args.iter().filter(|a| a.to_ascii_lowercase().starts_with("plume:")).collect();
    if links.is_empty() {
        if raise {
            let app = app.clone();
            std::thread::spawn(move || window::show_main(&app, None));
        }
        return;
    }
    for link in links {
        handle_deep_link(app, link);
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        // Must be first. A second launch (a double click, or a plume:// link) lands here.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| handle_args(app, &argv, true)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--autostart"])))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state::Shared::default())
        .manage(workspace::Watch::default())
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                window::page_loaded(webview.app_handle(), webview.label());
            }
        })
        .on_window_event(|window, event| window::on_window_event(window, event))
        .invoke_handler(tauri::generate_handler![
            workspace::workspace_read, workspace::workspace_write, workspace::workspace_write_force, workspace::workspace_folder,
            workspace::workspace_set_folder, workspace::history_versions, workspace::history_keep, workspace::attachment_write,
            workspace::appdata_read, workspace::appdata_write, updates::update_check, updates::update_install, updates::update_ask,
            secrets::secret_get, secrets::secret_set, secrets::secret_remove,
            http::http_fetch, http::http_fetch_bytes, http::http_stream, http::http_cancel,
            notify::notify_show, hotkey::hotkey_set,
            window::window_show_main, window::window_toggle_panel, window::window_hide_panel, window::window_pin_panel,
            window::window_join, window::tray_set, window::tray_badge, window::app_quit, window::app_saved,
            shell::shell_open, shell::shell_reveal, shell::pick_file, shell::pick_folder, shell::save_file,
            shell::read_file_base64, shell::read_file_text, shell::autostart_get, shell::autostart_set, shell::print_page, shell::print_to_pdf,
            shell::app_version, shell::system_locale,
            speech::speech_start, speech::speech_stop,
            calendar::calendar_windows_events, calendar::calendar_windows_calendars, calendar::calendar_ics_events,
            license::license_state, license::license_activate, license::license_deactivate, license::license_buy,
            mcp::mcp_config, mcp::mcp_install_claude_desktop, mcp::mcp_install_claude_code,
            cli::cli_detect, cli::cli_run,
            settings::onedrive_folders, settings::pc_details, settings::notify_status, settings::settings_quiet_start,
        ])
        .setup(|app| {
            let handle = app.handle();
            notify::prepare();
            license::start(handle);
            window::build_tray(handle)?;
            workspace::start_watch(handle);
            hotkey::start(handle);
            // A development build is not installed, so it registers `plume://` itself. The installer does it otherwise.
            #[cfg(all(debug_assertions, any(windows, target_os = "linux")))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = handle.deep_link().register_all();
            }
            // Launched by hand: the window comes up when its page has loaded (window::page_loaded). If the page never
            // reports in (a dev server that is not running), show it anyway.
            if !handle.state::<state::Shared>().autostart {
                let handle = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    if !handle.state::<state::Shared>().shown_first.swap(true, std::sync::atomic::Ordering::SeqCst) {
                        window::show_main(&handle, None);
                    }
                });
            }
            // A link that started the app.
            let args: Vec<String> = std::env::args().skip(1).collect();
            handle_args(handle, &args, false);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Plume");

    app.run(|_app, event| {
        // The app lives in the tray: closing every window must not end it. Only `exit()` (Quit Plume) does.
        if let RunEvent::ExitRequested { code, api, .. } = event {
            if code.is_none() {
                api.prevent_exit();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deep_links_are_planned() {
        assert_eq!(plan_deep_link("plume://add?text=Buy%20milk"), Some(DeepLinkPlan { panel: true, main: false, route: None }));
        assert_eq!(
            plan_deep_link("plume://window?mode=week&date=2026-12-16"),
            Some(DeepLinkPlan { panel: false, main: true, route: Some("calendar:week:2026-12-16".into()) })
        );
        assert_eq!(plan_deep_link("plume://window").unwrap().route.as_deref(), Some("calendar"));
        assert_eq!(plan_deep_link("plume://ask").unwrap().route.as_deref(), Some("ask"));
        assert_eq!(plan_deep_link("plume://settings").unwrap().route.as_deref(), Some("settings"));
        assert_eq!(plan_deep_link("plume://join/ABCD-1234"), Some(DeepLinkPlan { panel: false, main: true, route: None }));
        assert!(plan_deep_link("plume://open").unwrap().panel);
        assert!(plan_deep_link("https://example.com").is_none());
        assert!(plan_deep_link("not a url").is_none());
    }
}
