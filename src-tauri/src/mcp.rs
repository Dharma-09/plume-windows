//! `plume.exe --mcp`: a Model Context Protocol server on stdin and stdout, so Claude Desktop, Claude Code and other MCP
//! clients can read and change the person's tasks, notes and calendar. OWNER: R2.
//! Port of Sources/Plume/MCP.swift; the tools are in `mcp_tools.rs` (Planner.swift's WorkspaceTools).
//!
//! It works on the same workspace.json as the app (`crate::workspace`: `%APPDATA%\Plume\location.json` may name another
//! folder), reads and writes it as JSON values so fields it does not know survive, checks the file's modified time before the
//! write and writes atomically; the app picks the change up through its file watcher. `PLUME_WORKSPACE` names a folder
//! instead (tests, screenshots). `--read-only` offers only the tools that read.

#[path = "mcp_tools.rs"]
pub mod tools;

use chrono::{DateTime, Local};
use serde_json::{json, Map, Value};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use tools::{Cal, Row};

const INSTRUCTIONS: &str = "Plume holds the user's tasks, habits, notes and calendar. Look with get_day, list_tasks or search before changing things.";
/// Newer clients ask for a newer version and are answered with it, as the Mac app does; this is for one that names none.
const DEFAULT_PROTOCOL: &str = "2024-11-05";
/// How many times a tool is run again because the file changed under it.
const ATTEMPTS: usize = 5;

// ---------------------------------------------------------------------------------------------------------------------
// the calendar, live

/// The Windows calendar and the downloaded feeds.
struct Live;

impl Live {
    /// Whether there is any calendar to read: the Windows calendar answers, or feeds were downloaded.
    fn detect() -> Option<Live> {
        let now = Local::now().timestamp_millis();
        let windows = crate::calendar::windows_events_between(now, now + 3_600_000).is_ok();
        let feeds = std::fs::read_dir(crate::calendar::ics::cache_dir()).is_ok_and(|d| d.flatten().any(|e| e.path().extension().is_some_and(|x| x == "ics")));
        (windows || feeds).then_some(Live)
    }
}

fn row_of(e: crate::calendar::Ev) -> Option<Row> {
    let at = |key: &str| DateTime::parse_from_rfc3339(e.cal[key].as_str()?).ok().map(|d| d.with_timezone(&Local));
    Some(Row {
        title: e.cal["title"].as_str()?.to_string(),
        all_day: e.cal["allDay"] == true,
        calendar: e.calendar.clone(),
        start: at("start")?,
        end: at("end")?,
        location: e.cal["location"].as_str().map(str::to_string),
        video_call: e.cal["callLink"].is_string(),
        busy: e.busy,
    })
}

impl Cal for Live {
    fn events(&self, from: DateTime<Local>, to: DateTime<Local>) -> Vec<Row> {
        crate::calendar::events_between(from.timestamp_millis(), to.timestamp_millis()).into_iter().filter_map(row_of).collect()
    }

    fn create(&self, title: &str, start: DateTime<Local>, end: DateTime<Local>, location: Option<&str>) -> String {
        crate::calendar::create_event(title, start.timestamp_millis(), end.timestamp_millis(), location)
    }

    fn work_hours(&self) -> (u32, u32) {
        work_hours()
    }
}

/// Working hours: PLUME_WORK_START / PLUME_WORK_END, else `prefs.json` beside the workspace (`{"workStart":9,"workEnd":18}`,
/// which the app may keep up to date), else 9 to 18 like the app's own default.
fn work_hours() -> (u32, u32) {
    let env = |name: &str| std::env::var(name).ok().and_then(|v| v.trim().parse::<u32>().ok());
    let prefs: Value = std::fs::read_to_string(crate::workspace::folder().join("prefs.json")).ok().and_then(|t| serde_json::from_str(t.trim_start_matches('\u{feff}')).ok()).unwrap_or(Value::Null);
    let file = |key: &str| prefs[key].as_u64().map(|v| v as u32);
    let start = env("PLUME_WORK_START").or_else(|| file("workStart")).unwrap_or(9).min(23);
    let end = env("PLUME_WORK_END").or_else(|| file("workEnd")).unwrap_or(18).min(24).max(start + 1);
    (start, end)
}

// ---------------------------------------------------------------------------------------------------------------------
// the server

pub struct Server {
    /// Where workspace.json is.
    pub file: PathBuf,
    pub read_only: bool,
    /// The calendar, found the first time a tool needs it. `Some(None)`: there is none.
    cal: Option<Option<Box<dyn Cal>>>,
    /// A calendar given from outside (tests).
    fixed: bool,
}

impl Server {
    pub fn new(file: PathBuf, read_only: bool) -> Server {
        Server { file, read_only, cal: None, fixed: false }
    }

    pub fn with_calendar(file: PathBuf, read_only: bool, cal: Option<Box<dyn Cal>>) -> Server {
        Server { file, read_only, cal: Some(cal), fixed: true }
    }

    fn tools(&self) -> Vec<(&'static str, &'static str, Value)> {
        tools::list().into_iter().filter(|t| !self.read_only || tools::READ_ONLY.contains(&t.0)).collect()
    }

    /// Finds the calendar the first time it is needed.
    fn find_calendar(&mut self) {
        if self.cal.is_none() && !self.fixed {
            self.cal = Some(Live::detect().map(|l| Box::new(l) as Box<dyn Cal>));
        }
    }

    /// Reads the workspace as JSON; a missing file is a first run (a starter workspace, not written until something changes).
    fn read(&self) -> Result<Value, String> {
        match std::fs::read(&self.file) {
            Ok(bytes) => {
                let text = String::from_utf8_lossy(&bytes);
                serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("workspace.json could not be read ({e}), so it was left alone."))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(tools::starter(Local::now())),
            Err(e) => Err(e.to_string()),
        }
    }

    /// Runs a tool on the file. Returns the text and whether it is an error.
    fn call_tool(&mut self, name: &str, args: &Value) -> (String, bool) {
        if !self.tools().iter().any(|t| t.0 == name) {
            return ("Tool unavailable for this connection.".into(), true);
        }
        let needs_calendar = matches!(name, "get_day" | "create_event" | "find_free_time");
        if needs_calendar {
            self.find_calendar();
        }
        let cal: Option<&dyn Cal> = if needs_calendar { self.cal.as_ref().and_then(|c| c.as_deref()) } else { None };
        for _ in 0..ATTEMPTS {
            let stamp = crate::workspace::modified_ms(&self.file);
            let mut ws = match self.read() {
                Ok(ws) => ws,
                Err(e) => return (e, true),
            };
            let before = ws.clone();
            let out = tools::run(name, args, &mut ws, cal, Local::now());
            let failed = out.starts_with("{\"error\"");
            if ws == before {
                return (out, failed);
            }
            // The file changed while this ran (the app saved): do it again on the new content.
            if crate::workspace::modified_ms(&self.file) != stamp {
                continue;
            }
            let text = match serde_json::to_string_pretty(&ws) {
                Ok(t) => t,
                Err(e) => return (e.to_string(), true),
            };
            return match crate::workspace::atomic_write(&self.file, &text) {
                Ok(()) => (out, failed),
                Err(e) => (format!("Could not save the workspace: {e}"), true),
            };
        }
        ("The workspace file kept changing, so nothing was saved. Try again.".into(), true)
    }

    /// One line of input, and the line to answer with (None for a notification, or a line that is not a message).
    pub fn handle_line(&mut self, line: &str) -> Option<String> {
        let line = line.trim().trim_start_matches('\u{feff}');
        if !(line.starts_with('{') || line.starts_with('[')) {
            return None;
        }
        let Ok(message) = serde_json::from_str::<Value>(line) else {
            return Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": "Parse error"}}).to_string());
        };
        if let Value::Array(batch) = message {
            let answers: Vec<Value> = batch.iter().filter_map(|m| self.handle(m)).collect();
            return (!answers.is_empty()).then(|| Value::Array(answers).to_string());
        }
        self.handle(&message).map(|v| v.to_string())
    }

    fn handle(&mut self, message: &Value) -> Option<Value> {
        // No id: a notification, nothing to answer.
        let id = message.get("id").filter(|id| !id.is_null())?.clone();
        let method = message["method"].as_str().unwrap_or("");
        let params = &message["params"];
        let reply = |result: Value| Some(json!({"jsonrpc": "2.0", "id": id, "result": result}));
        match method {
            "initialize" => reply(json!({
                "protocolVersion": params["protocolVersion"].as_str().unwrap_or(DEFAULT_PROTOCOL),
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "plume", "version": env!("CARGO_PKG_VERSION")},
                "instructions": INSTRUCTIONS,
            })),
            "ping" => reply(json!({})),
            "tools/list" => reply(json!({"tools": self.tools().iter().map(|(name, description, schema)| json!({"name": name, "description": description, "inputSchema": schema})).collect::<Vec<_>>()})),
            "tools/call" => {
                let name = params["name"].as_str().unwrap_or("").to_string();
                let args = if params["arguments"].is_object() { params["arguments"].clone() } else { json!({}) };
                let (text, failed) = self.call_tool(&name, &args);
                reply(json!({"content": [{"type": "text", "text": text}], "isError": failed}))
            }
            _ => Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("Method not found: {method}")}})),
        }
    }
}

/// The workspace file: PLUME_WORKSPACE (a folder) or where the app keeps it.
fn workspace_file() -> PathBuf {
    match std::env::var_os("PLUME_WORKSPACE").filter(|v| !v.is_empty()) {
        Some(folder) => PathBuf::from(folder).join("workspace.json"),
        None => crate::workspace::workspace_path(),
    }
}

/// `plume.exe --mcp [--read-only]`: answers messages on stdin, one JSON message a line, until it closes.
pub fn run_stdio() {
    let read_only = std::env::args().any(|a| a == "--read-only");
    let mut server = Server::new(workspace_file(), read_only);
    let (stdin, stdout) = (std::io::stdin(), std::io::stdout());
    let mut out = stdout.lock();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if let Some(answer) = server.handle_line(&line) {
            if writeln!(out, "{answer}").and_then(|()| out.flush()).is_err() {
                break;
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// connecting Claude

fn exe() -> Result<String, String> {
    std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).map_err(|e| format!("Could not find Plume's own program: {e}"))
}

/// {command, args} to paste into an MCP client's settings.
#[tauri::command]
pub fn mcp_config() -> Value {
    json!({"command": exe().unwrap_or_else(|_| "plume.exe".into()), "args": ["--mcp"]})
}

const DESKTOP_FILE: &str = "claude_desktop_config.json";

/// Where Claude Desktop keeps its settings: %APPDATA%\Claude, or inside its package when it came from the Microsoft Store.
fn desktop_config_path() -> Result<PathBuf, String> {
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from).ok_or("Windows did not say where settings are kept.")?;
    let usual = appdata.join("Claude");
    if usual.is_dir() {
        return Ok(usual.join(DESKTOP_FILE));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        if let Ok(packages) = std::fs::read_dir(local.join("Packages")) {
            for package in packages.flatten() {
                let (name, folder) = (package.file_name().to_string_lossy().to_string(), package.path().join("LocalCache").join("Roaming").join("Claude"));
                if name.starts_with("Claude_") && folder.is_dir() {
                    return Ok(folder.join(DESKTOP_FILE));
                }
            }
        }
    }
    Ok(usual.join(DESKTOP_FILE))
}

/// The settings with a "plume" server added (or updated) and everything else as it was.
pub fn merged_desktop_config(existing: Option<&str>, command: &str) -> Result<String, String> {
    let mut config = match existing.map(|t| t.trim_start_matches('\u{feff}').trim()) {
        None | Some("") => Value::Object(Map::new()),
        Some(text) => match serde_json::from_str::<Value>(text) {
            Ok(v @ Value::Object(_)) => v,
            _ => return Err("Claude Desktop's settings file is not valid JSON, so it was left alone. Fix it, or add Plume by hand.".into()),
        },
    };
    let servers = config.as_object_mut().unwrap().entry("mcpServers").or_insert_with(|| json!({}));
    let Some(servers) = servers.as_object_mut() else { return Err("\"mcpServers\" in Claude Desktop's settings is not an object, so the file was left alone.".into()) };
    servers.insert("plume".into(), json!({"command": command, "args": ["--mcp"]}));
    serde_json::to_string_pretty(&config).map(|t| t + "\n").map_err(|e| e.to_string())
}

fn add_to_desktop(path: &Path, command: &str) -> Result<(), String> {
    let existing = match std::fs::read(path) {
        Ok(bytes) => Some(String::from_utf8_lossy(&bytes).into_owned()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("Could not read {}: {e}", path.display())),
    };
    let text = merged_desktop_config(existing.as_deref(), command)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // The settings as they were before Plume first touched them are kept once.
    if existing.is_some() {
        let backup = path.with_file_name(format!("{DESKTOP_FILE}.plume-backup"));
        if !backup.exists() {
            std::fs::copy(path, &backup).map_err(|e| format!("Could not back up the settings: {e}"))?;
        }
    }
    crate::workspace::atomic_write(path, &text).map_err(|e| format!("Could not save the settings: {e}"))
}

/// Adds "plume" to Claude Desktop's claude_desktop_config.json (made if missing, other servers kept, the old file backed up).
/// Returns the file's path. Restart Claude Desktop afterwards.
#[tauri::command(async)]
pub fn mcp_install_claude_desktop() -> Result<String, String> {
    let (path, command) = (desktop_config_path()?, exe()?);
    add_to_desktop(&path, &command)?;
    Ok(path.to_string_lossy().into_owned())
}

/// Runs `claude mcp add --scope user --transport stdio plume -- <this program> --mcp`.
#[tauri::command(async)]
pub fn mcp_install_claude_code() -> Result<String, String> {
    let command = exe()?;
    let wait = std::time::Duration::from_secs(60);
    // An older "plume" is taken off first, so adding twice is not an error.
    let _ = crate::cli::run_fixed("claude", &["mcp", "remove", "--scope", "user", "plume"], wait);
    let out = crate::cli::run_fixed("claude", &["mcp", "add", "--scope", "user", "--transport", "stdio", "plume", "--", &command, "--mcp"], wait)
        .map_err(|e| if e.contains("not installed") { "Claude Code is not installed on this PC. Install it from https://code.claude.com, then try again.".to_string() } else { e })?;
    if out.code != 0 {
        let why = if out.stderr.is_empty() { out.stdout } else { out.stderr };
        return Err(format!("Claude Code could not add Plume: {}", why.chars().take(400).collect::<String>()));
    }
    Ok(if out.stdout.is_empty() { "Added Plume to Claude Code.".into() } else { out.stdout })
}

// ---------------------------------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct Fake {
        made: RefCell<Vec<String>>,
    }

    impl Cal for Fake {
        fn events(&self, from: DateTime<Local>, _: DateTime<Local>) -> Vec<Row> {
            let start = tools::start_of_day(from) + chrono::Duration::hours(11);
            vec![Row { title: "Planning".into(), all_day: false, calendar: "Work".into(), start, end: start + chrono::Duration::hours(1), location: None, video_call: false, busy: true }]
        }
        fn create(&self, title: &str, _: DateTime<Local>, _: DateTime<Local>, _: Option<&str>) -> String {
            self.made.borrow_mut().push(title.into());
            format!("Added {title}")
        }
        fn work_hours(&self) -> (u32, u32) {
            (9, 17)
        }
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("plume-mcp-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn ask(server: &mut Server, message: Value) -> Value {
        serde_json::from_str(&server.handle_line(&message.to_string()).expect("an answer")).unwrap()
    }

    fn call(server: &mut Server, id: i64, name: &str, args: Value) -> (Value, bool) {
        let out = ask(server, json!({"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": {"name": name, "arguments": args}}));
        let text = out["result"]["content"][0]["text"].as_str().unwrap();
        (serde_json::from_str(text).unwrap_or_else(|_| json!(text)), out["result"]["isError"] == true)
    }

    fn start(dir: &Path, workspace: &str) -> Server {
        std::fs::write(dir.join("workspace.json"), workspace).unwrap();
        Server::with_calendar(dir.join("workspace.json"), false, Some(Box::new(Fake { made: RefCell::new(vec![]) })))
    }

    const WORKSPACE: &str = r#"{"version":1,"tasks":[],"notes":[],"folders":[],"tags":[],"recent":[],"someNewThing":{"x":[1,2,{"y":null}]},"databases":[],"trash":[],"templates":[]}"#;

    #[test]
    fn the_handshake_the_list_and_ping() {
        let dir = temp("handshake");
        let mut server = start(&dir, WORKSPACE);
        let init = ask(&mut server, json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t"}}}));
        assert_eq!(init["id"], 1);
        assert_eq!(init["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(init["result"]["serverInfo"]["name"], "plume");
        assert_eq!(init["result"]["capabilities"], json!({"tools": {}}));
        assert_eq!(init["result"]["instructions"], INSTRUCTIONS);
        let bare = ask(&mut server, json!({"jsonrpc": "2.0", "id": "a", "method": "initialize", "params": {}}));
        assert_eq!((bare["id"].as_str(), bare["result"]["protocolVersion"].as_str()), (Some("a"), Some("2024-11-05")));
        // a notification gets no answer; ping gets an empty result
        assert!(server.handle_line(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).is_none());
        assert_eq!(ask(&mut server, json!({"jsonrpc": "2.0", "id": 2, "method": "ping"}))["result"], json!({}));
        let listed = ask(&mut server, json!({"jsonrpc": "2.0", "id": 3, "method": "tools/list"}));
        let tools = listed["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 11);
        assert_eq!(tools[0]["name"], "get_day");
        assert_eq!(tools[2]["inputSchema"]["required"], json!(["title"]));
        assert!(tools.iter().all(|t| t["description"].is_string() && t["inputSchema"]["type"] == "object"));
        let unknown = ask(&mut server, json!({"jsonrpc": "2.0", "id": 4, "method": "resources/list"}));
        assert_eq!(unknown["error"]["code"], -32601);
        // not JSON: an error with no id; blank lines and chatter are ignored
        let parse = server.handle_line("{nope").unwrap();
        assert!(parse.contains("-32700"));
        assert!(server.handle_line("").is_none() && server.handle_line("hello").is_none());
        // a batch is answered as a batch
        let batch = server.handle_line(r#"[{"jsonrpc":"2.0","id":7,"method":"ping"},{"jsonrpc":"2.0","method":"notifications/x"}]"#).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&batch).unwrap().as_array().unwrap().len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_tool_changes_the_file_and_leaves_what_it_does_not_know() {
        let dir = temp("write");
        let mut server = start(&dir, WORKSPACE);
        let (made, failed) = call(&mut server, 1, "create_task", json!({"title": "Pay rent", "due": "2026-12-18", "priority": 3}));
        assert!(!failed);
        let id = made["created"]["id"].as_str().unwrap().to_string();
        let on_disk: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("workspace.json")).unwrap()).unwrap();
        assert_eq!(on_disk["tasks"][0]["id"], id);
        assert_eq!(on_disk["tasks"][0]["priority"], 3);
        assert_eq!(on_disk["someNewThing"], json!({"x": [1, 2, {"y": null}]}));
        assert_eq!(on_disk["recent"][0], id);
        // no leftover temporary files
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        // the next call sees the change
        let (list, _) = call(&mut server, 2, "list_tasks", json!({}));
        assert_eq!(list["tasks"][0]["title"], "Pay rent");
        let (done, failed) = call(&mut server, 3, "complete_task", json!({"id": id}));
        assert!(!failed);
        assert_eq!(done["completed"]["done"], true);
        // a call that changes nothing does not rewrite the file
        let stamp = std::fs::metadata(dir.join("workspace.json")).unwrap().modified().unwrap();
        let (found, _) = call(&mut server, 4, "search", json!({"query": "rent"}));
        assert_eq!(found["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(std::fs::metadata(dir.join("workspace.json")).unwrap().modified().unwrap(), stamp);
        // errors are marked
        let (error, failed) = call(&mut server, 5, "complete_task", json!({"id": "00000000-0000-0000-0000-000000000000"}));
        assert!(failed);
        assert_eq!(error, json!({"error": "no task with that id"}));
        let (error, failed) = call(&mut server, 6, "no_such_tool", json!({}));
        assert!(failed);
        assert_eq!(error, json!("Tool unavailable for this connection."));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn notes_and_the_calendar_through_the_server() {
        let dir = temp("notes");
        let mut server = start(&dir, WORKSPACE);
        let (made, _) = call(&mut server, 1, "create_note", json!({"title": "Ideas", "text": "# Big\n- one\n[] two"}));
        let id = made["created"]["id"].as_str().unwrap().to_string();
        let (read, failed) = call(&mut server, 2, "read_note", json!({"id": id}));
        assert!(!failed);
        assert_eq!(read["text"], "# Ideas\n\n# Big\n- one\n- [ ] two");
        let (day, _) = call(&mut server, 3, "get_day", json!({"date": "2026-12-16"}));
        assert_eq!(day["events"][0]["title"], "Planning");
        assert_eq!(day["events"][0]["start"], "2026-12-16T11:00");
        let (created, failed) = call(&mut server, 4, "create_event", json!({"title": "Dentist", "start": "2026-12-18T14:00"}));
        assert!(!failed);
        assert_eq!(created, json!({"result": "Added Dentist"}));
        // the workspace is not changed by calendar tools
        let (free, _) = call(&mut server, 5, "find_free_time", json!({"date": "2027-03-01", "minutes": 120}));
        assert_eq!(free["free"], json!([{"from": "9:00 AM", "to": "11:00 AM"}, {"from": "12:00 PM", "to": "5:00 PM"}]));
        let (meeting, failed) = call(&mut server, 6, "schedule_meeting", json!({"title": "x", "start": "2026-12-18T10:00", "attendees": ["a@b.c"]}));
        assert!(failed);
        assert_eq!(meeting, json!({"error": "Meetings can be set up from the Plume app, not here."}));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_only_hides_and_refuses_the_tools_that_change_things() {
        let dir = temp("readonly");
        std::fs::write(dir.join("workspace.json"), WORKSPACE).unwrap();
        let mut server = Server::with_calendar(dir.join("workspace.json"), true, None);
        let listed = ask(&mut server, json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}));
        let names: Vec<&str> = listed["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["get_day", "list_tasks", "read_note", "search", "find_free_time"]);
        let (text, failed) = call(&mut server, 2, "create_task", json!({"title": "x"}));
        assert!(failed);
        assert_eq!(text, json!("Tool unavailable for this connection."));
        assert_eq!(std::fs::read_to_string(dir.join("workspace.json")).unwrap(), WORKSPACE);
        // no calendar: the tools say so
        let (text, _) = call(&mut server, 3, "get_day", json!({}));
        assert_eq!(text["events"], "Calendar not available");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_file_starts_from_the_starter_and_a_broken_one_is_left_alone() {
        let dir = temp("starter");
        let mut server = Server::with_calendar(dir.join("workspace.json"), false, None);
        // reading does not create the file
        let (list, _) = call(&mut server, 1, "list_tasks", json!({"filter": "all"}));
        assert_eq!(list["tasks"].as_array().unwrap().len(), 3);
        assert!(!dir.join("workspace.json").exists());
        // the first change writes the whole workspace, starter included
        call(&mut server, 2, "create_task", json!({"title": "mine"}));
        let on_disk: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("workspace.json")).unwrap()).unwrap();
        assert_eq!(on_disk["tasks"].as_array().unwrap().len(), 4);
        // a file that is not JSON is never overwritten
        std::fs::write(dir.join("workspace.json"), "{broken").unwrap();
        let (text, failed) = call(&mut server, 3, "create_task", json!({"title": "lost?"}));
        assert!(failed);
        assert!(text.as_str().unwrap().contains("left alone"));
        assert_eq!(std::fs::read_to_string(dir.join("workspace.json")).unwrap(), "{broken");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn claude_desktop_settings_are_merged_not_replaced() {
        let cmd = "C:\\Program Files\\Plume\\plume.exe";
        // no file: made
        let made = merged_desktop_config(None, cmd).unwrap();
        let v: Value = serde_json::from_str(&made).unwrap();
        assert_eq!(v["mcpServers"]["plume"], json!({"command": cmd, "args": ["--mcp"]}));
        // other servers and settings stay, the old plume entry is updated, order is kept
        let existing = "\u{feff}{\"theme\":\"dark\",\"mcpServers\":{\"other\":{\"command\":\"x\"},\"plume\":{\"command\":\"old\",\"args\":[]}},\"z\":1}";
        let merged = merged_desktop_config(Some(existing), cmd).unwrap();
        let v: Value = serde_json::from_str(&merged).unwrap();
        assert_eq!(v["theme"], "dark");
        assert_eq!(v["z"], 1);
        assert_eq!(v["mcpServers"]["other"], json!({"command": "x"}));
        assert_eq!(v["mcpServers"]["plume"]["command"], cmd);
        assert_eq!(v.as_object().unwrap().keys().collect::<Vec<_>>(), ["theme", "mcpServers", "z"]);
        // an empty file is fine; damage is not touched
        assert!(merged_desktop_config(Some("  "), cmd).is_ok());
        assert!(merged_desktop_config(Some("{oops"), cmd).unwrap_err().contains("left alone"));
        assert!(merged_desktop_config(Some("[1]"), cmd).is_err());
        assert!(merged_desktop_config(Some("{\"mcpServers\": 3}"), cmd).unwrap_err().contains("left alone"));
    }

    #[test]
    fn the_settings_file_is_backed_up_once_and_written_whole() {
        let dir = temp("desktop");
        let path = dir.join("Claude").join(DESKTOP_FILE);
        add_to_desktop(&path, "C:\\p\\plume.exe").unwrap();
        assert!(!dir.join("Claude").join(format!("{DESKTOP_FILE}.plume-backup")).exists());
        std::fs::write(&path, "{\"mcpServers\":{\"keep\":{\"command\":\"k\"}}}").unwrap();
        add_to_desktop(&path, "C:\\p\\plume.exe").unwrap();
        add_to_desktop(&path, "C:\\q\\plume.exe").unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v["mcpServers"]["keep"]["command"], "k");
        assert_eq!(v["mcpServers"]["plume"]["command"], "C:\\q\\plume.exe");
        let backup = std::fs::read_to_string(dir.join("Claude").join(format!("{DESKTOP_FILE}.plume-backup"))).unwrap();
        assert_eq!(backup, "{\"mcpServers\":{\"keep\":{\"command\":\"k\"}}}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_config_to_paste() {
        let config = mcp_config();
        assert_eq!(config["args"], json!(["--mcp"]));
        assert!(config["command"].as_str().is_some_and(|c| !c.is_empty()));
    }

    #[test]
    fn work_hours_have_sane_bounds() {
        let (start, end) = work_hours();
        assert!(start < end && end <= 24);
    }
}
