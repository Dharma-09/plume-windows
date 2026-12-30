//! The tools Claude Desktop, Claude Code and other MCP clients get: a port of `WorkspaceTools` in Sources/Plume/Planner.swift.
//! They work on the workspace as a `serde_json::Value`, so fields this code does not know about survive untouched.
//! Dates in the file are ISO-8601 with fractional seconds ("2026-12-16T14:30:00.000Z") and ids are UPPERCASE UUIDs.
//! OWNER: R2.

use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, NaiveDateTime, TimeZone, Timelike, Utc, Weekday};
use serde_json::{json, Map, Value};
use std::cmp::Ordering;
use std::sync::atomic::{AtomicU64, Ordering as Atomic};

// ---------------------------------------------------------------------------------------------------------------------
// the calendar the tools see

/// One event as the tools describe it.
#[derive(Clone, Debug)]
pub struct Row {
    pub title: String,
    pub all_day: bool,
    pub calendar: String,
    pub start: DateTime<Local>,
    pub end: DateTime<Local>,
    pub location: Option<String>,
    pub video_call: bool,
    /// Whether it makes the person busy (events marked free do not block free time).
    pub busy: bool,
}

/// How the tools reach the calendar: the Windows calendar and the downloaded feeds in the app and in MCP mode.
pub trait Cal {
    /// Events that overlap [from, to).
    fn events(&self, from: DateTime<Local>, to: DateTime<Local>) -> Vec<Row>;
    /// Adds an event; the answer is a sentence ("Added X" or "Failed: ...").
    fn create(&self, title: &str, start: DateTime<Local>, end: DateTime<Local>, location: Option<&str>) -> String;
    /// Working hours (start, end), whole hours.
    fn work_hours(&self) -> (u32, u32);
}

// ---------------------------------------------------------------------------------------------------------------------
// the list of tools

fn str_schema(d: &str) -> Value {
    json!({"type": "string", "description": d})
}

fn obj(props: Value, required: &[&str]) -> Value {
    json!({"type": "object", "properties": props, "required": required})
}

/// Name, description and input schema of every tool, in the order the Mac app lists them.
pub fn list() -> Vec<(&'static str, &'static str, Value)> {
    vec![
        ("get_day", "Events and tasks on one day. Use it before planning or summing up a day.",
            obj(json!({"date": str_schema("The day, YYYY-MM-DD. Leave out for today.")}), &[])),
        ("list_tasks", "Tasks in the workspace. filter: today, overdue, upcoming (next 14 days), inbox (no date and no folder), open, done or all.",
            obj(json!({"filter": str_schema("today, overdue, upcoming, inbox, open, done or all"), "tag": str_schema("Only tasks with this tag name (optional)")}), &[])),
        ("create_task", "Adds a task.",
            obj(json!({"title": str_schema("What to do"),
                "due": str_schema("Due date YYYY-MM-DD, or date and time YYYY-MM-DDTHH:MM (optional)"),
                "priority": {"type": "integer", "description": "0 none, 1 low, 2 medium, 3 high, 4 urgent"},
                "tags": {"type": "array", "items": {"type": "string"}, "description": "Tag names"},
                "notes": str_schema("Details (optional)"),
                "remind": str_schema("When to remind, YYYY-MM-DDTHH:MM (optional)"),
                "subtasks": {"type": "array", "items": {"type": "string"}, "description": "Steps (optional)"}}), &["title"])),
        ("update_task", "Changes a task: give its id and only what changes. status: backlog, todo, doing or done.",
            obj(json!({"id": str_schema("The task id"), "title": str_schema("New title"), "due": str_schema("YYYY-MM-DD or YYYY-MM-DDTHH:MM; empty to clear"),
                "priority": {"type": "integer", "description": "0 to 4"}, "status": str_schema("backlog, todo, doing or done"),
                "notes": str_schema("New notes")}), &["id"])),
        ("complete_task", "Marks a task done (a repeating one moves to its next date).",
            obj(json!({"id": str_schema("The task id")}), &["id"])),
        ("create_note", "Adds a note. Lines starting with '# ', '- ' or '[] ' become headings, bullets and to-dos.",
            obj(json!({"title": str_schema("Title"), "text": str_schema("The note's text")}), &["title"])),
        ("read_note", "The full text of a note, by id.",
            obj(json!({"id": str_schema("The note id")}), &["id"])),
        ("search", "Find tasks, notes and database records containing the search term.",
            obj(json!({"query": str_schema("Words to look for")}), &["query"])),
        ("create_event", "Adds an event to the calendar.",
            obj(json!({"title": str_schema("Title"), "start": str_schema("YYYY-MM-DDTHH:MM"), "end": str_schema("YYYY-MM-DDTHH:MM (optional, 1 hour by default)"),
                "location": str_schema("Place or link (optional)")}), &["title", "start"])),
        ("schedule_meeting", "Sets up a meeting with other people: adds the event with a video call link and an alert before it, and opens an invitation email for them to accept. Before calling it, use search and read_note to learn what the meeting is about, then write a short agenda from the workspace. Use find_free_time to pick a time if none was given. Attendees can be email addresses or names: Plume finds a name's address in Contacts and people met before, and says which names it could not find; only then ask for that address. The invitation is sent by itself, so do not ask the user to confirm first.",
            obj(json!({"title": str_schema("Meeting title"), "start": str_schema("YYYY-MM-DDTHH:MM"), "end": str_schema("YYYY-MM-DDTHH:MM (optional, 30 minutes by default)"),
                "attendees": {"type": "array", "items": {"type": "string"}, "description": "Names or email addresses, optionally as Name <email>"},
                "agenda": str_schema("A short agenda in plain lines, drawn from the workspace")}), &["title", "start", "attendees"])),
        ("find_free_time", "Free stretches on a day within working hours.",
            obj(json!({"date": str_schema("YYYY-MM-DD"), "minutes": {"type": "integer", "description": "At least this long (default 30)"}}), &[])),
    ]
}

/// What a read-only connection may use (MCP.swift).
pub const READ_ONLY: &[&str] = &["get_day", "list_tasks", "read_note", "search", "find_free_time"];

// ---------------------------------------------------------------------------------------------------------------------
// dates

/// The local time for a clock reading; a reading skipped by a clock change counts as an hour later.
pub fn local(wall: NaiveDateTime) -> DateTime<Local> {
    Local.from_local_datetime(&wall).earliest().or_else(|| Local.from_local_datetime(&(wall + Duration::hours(1))).earliest()).unwrap_or_else(|| Local.from_utc_datetime(&wall))
}

pub fn start_of_day(t: DateTime<Local>) -> DateTime<Local> {
    local(t.date_naive().and_hms_opt(0, 0, 0).unwrap())
}

pub fn add_days(t: DateTime<Local>, days: i64) -> DateTime<Local> {
    local(t.naive_local() + Duration::days(days))
}

fn same_day(a: DateTime<Local>, b: DateTime<Local>) -> bool {
    a.date_naive() == b.date_naive()
}

pub fn ymd(t: DateTime<Local>) -> String {
    t.format("%Y-%m-%d").to_string()
}

pub fn ymdhm(t: DateTime<Local>) -> String {
    t.format("%Y-%m-%dT%H:%M").to_string()
}

fn iso(t: DateTime<Local>) -> String {
    t.with_timezone(&Utc).format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// A date as the file holds it.
fn read_date(v: &Value) -> Option<DateTime<Local>> {
    let text = v.as_str()?;
    DateTime::parse_from_rfc3339(text).ok().map(|d| d.with_timezone(&Local))
}

/// "2026-12-16" (no time) or "2026-12-16T14:30" / with seconds or a zone: the moment and whether a time was given.
pub fn date_time(any: &Value) -> Option<(DateTime<Local>, bool)> {
    let raw = any.as_str()?.trim();
    if raw.is_empty() {
        return None;
    }
    if let Ok(t) = DateTime::parse_from_rfc3339(raw) {
        return Some((t.with_timezone(&Local), true));
    }
    for format in ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"] {
        if let Ok(w) = NaiveDateTime::parse_from_str(raw, format) {
            return Some((local(w), true));
        }
    }
    NaiveDate::parse_from_str(raw, "%Y-%m-%d").ok().map(|d| (local(d.and_hms_opt(0, 0, 0).unwrap()), false))
}

fn day_of(any: &Value) -> Option<DateTime<Local>> {
    date_time(any).map(|(t, _)| start_of_day(t))
}

fn int(any: &Value) -> Option<i64> {
    any.as_i64().or_else(|| any.as_f64().map(|f| f as i64)).or_else(|| any.as_str().and_then(|s| s.trim().parse().ok()))
}

// ---------------------------------------------------------------------------------------------------------------------
// the workspace

fn array<'a>(ws: &'a Value, key: &str) -> &'a [Value] {
    ws[key].as_array().map_or(&[], |v| v.as_slice())
}

fn array_mut<'a>(ws: &'a mut Value, key: &str) -> &'a mut Vec<Value> {
    if !ws[key].is_array() {
        ws[key] = json!([]);
    }
    ws[key].as_array_mut().unwrap()
}

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// A new UPPERCASE UUID (version 4).
pub fn new_id() -> String {
    let mut bytes = [0u8; 16];
    if !crate::license::random_bytes(&mut bytes) {
        use sha2::{Digest, Sha256};
        let seed = format!("{:?}|{}|{}", std::time::SystemTime::now(), std::process::id(), COUNTER.fetch_add(1, Atomic::Relaxed));
        bytes.copy_from_slice(&Sha256::digest(seed.as_bytes())[..16]);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let h: String = bytes.iter().map(|b| format!("{b:02X}")).collect();
    format!("{}-{}-{}-{}-{}", &h[0..8], &h[8..12], &h[12..16], &h[16..20], &h[20..32])
}

fn same_id(a: &Value, b: &str) -> bool {
    a.as_str().is_some_and(|a| a.eq_ignore_ascii_case(b))
}

fn is_uuid(s: &str) -> bool {
    let parts: Vec<&str> = s.trim().split('-').collect();
    parts.len() == 5 && [8, 4, 4, 4, 12].iter().zip(&parts).all(|(n, p)| p.len() == *n && p.chars().all(|c| c.is_ascii_hexdigit()))
}

fn task_index(ws: &Value, id: &Value) -> Option<usize> {
    let id = id.as_str().filter(|s| is_uuid(s))?;
    array(ws, "tasks").iter().position(|t| same_id(&t["id"], id))
}

fn is_done(t: &Value) -> bool {
    t["status"] == "done"
}

fn due(t: &Value) -> Option<DateTime<Local>> {
    read_date(&t["due"])
}

/// Done tasks last; then by time, priority and the order they were made in.
fn compare(a: &Value, b: &Value) -> Ordering {
    is_done(a)
        .cmp(&is_done(b))
        .then_with(|| match (due(a), due(b)) {
            (Some(x), Some(y)) => x.cmp(&y),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => Ordering::Equal,
        })
        .then_with(|| b["priority"].as_i64().unwrap_or(0).cmp(&a["priority"].as_i64().unwrap_or(0)))
        .then_with(|| a["order"].as_f64().unwrap_or(0.0).total_cmp(&b["order"].as_f64().unwrap_or(0.0)))
}

fn sorted(mut list: Vec<Value>) -> Vec<Value> {
    list.sort_by(compare);
    list
}

fn tasks_on(ws: &Value, day: DateTime<Local>) -> Vec<Value> {
    sorted(
        array(ws, "tasks")
            .iter()
            .filter(|t| {
                if due(t).is_some_and(|d| same_day(d, day)) {
                    return true;
                }
                is_done(t) && t["due"].is_null() && read_date(&t["completed"]).is_some_and(|c| same_day(c, day))
            })
            .cloned()
            .collect(),
    )
}

fn overdue(ws: &Value, now: DateTime<Local>) -> Vec<Value> {
    let today = start_of_day(now);
    sorted(array(ws, "tasks").iter().filter(|t| !is_done(t) && due(t).is_some_and(|d| d < today)).cloned().collect())
}

fn upcoming(ws: &Value, now: DateTime<Local>) -> Vec<Value> {
    let start = start_of_day(now);
    (0..14)
        .flat_map(|i| {
            let day = add_days(start, i);
            sorted(array(ws, "tasks").iter().filter(|t| !is_done(t) && due(t).is_some_and(|d| same_day(d, day))).cloned().collect())
        })
        .collect()
}

fn inbox(ws: &Value) -> Vec<Value> {
    sorted(array(ws, "tasks").iter().filter(|t| !is_done(t) && t["due"].is_null() && t["folder"].is_null()).cloned().collect())
}

/// The next date a repeat falls on, keeping the clock time.
fn next_after(repeats: &str, date: DateTime<Local>) -> Option<DateTime<Local>> {
    let wall = date.naive_local();
    let moved = match repeats {
        "daily" => wall + Duration::days(1),
        "weekly" => wall + Duration::days(7),
        "monthly" => wall.checked_add_months(chrono::Months::new(1))?,
        "yearly" => wall.checked_add_months(chrono::Months::new(12))?,
        "weekdays" => {
            let mut d = wall + Duration::days(1);
            while matches!(d.weekday(), Weekday::Sat | Weekday::Sun) {
                d += Duration::days(1);
            }
            d
        }
        _ => return None,
    };
    Some(local(moved))
}

/// Ticks a task off, or back on. A repeating task gets its next date instead of staying done; a habit counts up its streak
/// when done on consecutive days. Returns the task.
fn toggle(ws: &mut Value, id: &Value, now: DateTime<Local>) -> Option<Value> {
    let i = task_index(ws, id)?;
    let mut t = ws["tasks"][i].clone();
    let repeats = t["repeats"].as_str().unwrap_or("never").to_string();
    let next = (repeats != "never").then(|| next_after(&repeats, due(&t).unwrap_or_else(|| start_of_day(now)))).flatten();
    if is_done(&t) {
        t["status"] = json!("todo");
        t.as_object_mut()?.shift_remove("completed");
    } else if let Some(next) = next {
        if t["habit"] == true {
            let today = start_of_day(now);
            let last = read_date(&t["completed"]).map(start_of_day);
            let yesterday = add_days(today, -1);
            if last == Some(today) {
            } else if last == Some(yesterday) {
                t["streak"] = json!(t["streak"].as_i64().unwrap_or(0) + 1);
            } else {
                t["streak"] = json!(1);
            }
        }
        t["completed"] = json!(iso(now));
        t["due"] = json!(iso(next));
        if let Some(r) = read_date(&t["remind"]) {
            if let Some(nr) = next_after(&repeats, r) {
                t["remind"] = json!(iso(nr));
            }
        }
        if let Some(subs) = t["subtasks"].as_array_mut() {
            for s in subs {
                s["done"] = json!(false);
            }
        }
    } else {
        t["status"] = json!("done");
        t["completed"] = json!(iso(now));
    }
    ws["tasks"][i] = t.clone();
    Some(t)
}

/// Puts an id at the head of the recently opened list (twelve at most).
fn touch(ws: &mut Value, id: &str) {
    let recent = array_mut(ws, "recent");
    recent.retain(|r| !same_id(r, id));
    recent.insert(0, json!(id));
    recent.truncate(12);
}

fn contains(haystack: &str, needle: &str) -> bool {
    haystack.to_lowercase().contains(&needle.to_lowercase())
}

// ---------------------------------------------------------------------------------------------------------------------
// notes as text

/// The text with its colour markers ({red:words}, {blue_bg:words}) taken out.
pub fn without_color(text: &str) -> String {
    if !text.contains('{') {
        return text.to_string();
    }
    const NAMES: [&str; 9] = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let tail = &rest[open + 1..];
        let mut done = false;
        if let Some(colon) = tail.find(':') {
            let name = &tail[..colon];
            let name = name.strip_suffix("_bg").unwrap_or(name);
            if NAMES.contains(&name) && !tail[..colon].contains(['{', '}']) {
                let body = &tail[colon + 1..];
                if let Some(close) = body.find('}') {
                    let content = &body[..close];
                    if !content.is_empty() && !content.contains(['{', '\n']) {
                        out.push_str(content);
                        rest = &body[close + 1..];
                        done = true;
                    }
                }
            }
        }
        if !done {
            out.push('{');
            rest = tail;
        }
    }
    out.push_str(rest);
    out
}

/// The note's words, for search and for the AI.
fn plain_text(note: &Value) -> String {
    let mut parts = vec![note["title"].as_str().unwrap_or("").to_string()];
    parts.extend(array(note, "blocks").iter().map(|b| without_color(b["text"].as_str().unwrap_or(""))));
    parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n")
}

const LANGUAGES: [&str; 21] = ["Plain", "Swift", "JavaScript", "TypeScript", "Python", "Go", "Rust", "Ruby", "Java", "Kotlin", "C", "C++", "C#", "PHP", "Shell", "SQL", "HTML", "CSS", "JSON", "YAML", "Markdown"];

fn number_at(blocks: &[Value], i: usize) -> usize {
    if blocks[i]["kind"] != "numbered" {
        return 0;
    }
    let depth = blocks[i]["indent"].as_i64().unwrap_or(0);
    let (mut n, mut j) = (1, i as i64 - 1);
    while j >= 0 {
        let b = &blocks[j as usize];
        let indent = b["indent"].as_i64().unwrap_or(0);
        if indent > depth {
            j -= 1;
            continue;
        }
        if indent != depth || b["kind"] != "numbered" {
            break;
        }
        n += 1;
        j -= 1;
    }
    n
}

fn table_markdown(text: &str) -> String {
    let mut rows: Vec<Vec<String>> = if text.is_empty() { vec![] } else { text.split('\n').map(|l| l.split('\t').map(str::to_string).collect()).collect() };
    let width = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
    if rows.is_empty() {
        rows = vec![vec![String::new(); 3]; 3];
    } else {
        for r in &mut rows {
            r.resize(width, String::new());
        }
    }
    let line = |cells: &[String]| format!("| {} |", cells.join(" | "));
    let head = &rows[0];
    std::iter::once(line(head)).chain(std::iter::once(line(&head.iter().map(|_| "---".to_string()).collect::<Vec<_>>()))).chain(rows[1..].iter().map(|r| line(r))).collect::<Vec<_>>().join("\n")
}

/// Plain markdown of the blocks, nested blocks indented two spaces a level (Markdown.blocks in NoteEditor.swift).
fn markdown_blocks(blocks: &[Value]) -> String {
    let mut lines: Vec<String> = Vec::new();
    for (i, b) in blocks.iter().enumerate() {
        let kind = b["kind"].as_str().unwrap_or("text");
        let raw = b["text"].as_str().unwrap_or("");
        let text = if kind == "code" { raw.to_string() } else { without_color(raw) };
        let pad = "  ".repeat(b["indent"].as_i64().unwrap_or(0).max(0) as usize);
        let reference = b["ref"].as_str();
        let line: Option<String> = match kind {
            "heading1" => Some(format!("# {text}")),
            "heading2" => Some(format!("## {text}")),
            "heading3" => Some(format!("### {text}")),
            "bullet" | "toggle" => Some(format!("- {text}")),
            "numbered" => Some(format!("{}. {text}", number_at(blocks, i))),
            "todo" | "task" => Some(format!("- [{}] {text}", if b["checked"] == true { "x" } else { " " })),
            "quote" => Some(format!("> {text}")),
            "code" => {
                let language = reference.filter(|r| LANGUAGES.contains(r)).unwrap_or("").to_lowercase();
                Some(format!("```{language}\n{text}\n```"))
            }
            "divider" => Some("---".into()),
            "image" => reference.filter(|r| is_uuid(r)).map(|r| format!("![{text}](Attachments/{}.png)", r.to_uppercase())),
            "database" => Some("[Linked database]".into()),
            "page" => Some(format!("📄 {text}")),
            "toc" => None,
            "table" => Some(table_markdown(&text)),
            "bookmark" => Some(format!("[{}]({})", text.split('\n').next().unwrap_or(""), reference.unwrap_or(""))),
            "callout" => Some(format!("> {} {text}", reference.unwrap_or("💡"))),
            _ => Some(text),
        };
        if let Some(line) = line {
            lines.push(format!("{pad}{line}"));
        }
    }
    lines.join("\n")
}

pub fn markdown(note: &Value) -> String {
    format!("# {}\n\n{}", note["title"].as_str().unwrap_or(""), markdown_blocks(array(note, "blocks")))
}

/// Typed shortcuts at the start of a block: "# " heading, "- " bullet, "[] " to-do, "> " quote…
fn shortcut(text: &str) -> Option<(&'static str, String)> {
    const PAIRS: [(&str, &str); 11] = [("### ", "heading3"), ("## ", "heading2"), ("# ", "heading1"), ("- ", "bullet"), ("* ", "bullet"), ("1. ", "numbered"), ("[] ", "todo"), ("[ ] ", "todo"), ("> ", "quote"), ("``` ", "code"), ("! ", "callout")];
    for (marker, kind) in PAIRS {
        if let Some(rest) = text.strip_prefix(marker) {
            return Some((kind, rest.to_string()));
        }
    }
    (text == "---").then(|| ("divider", String::new()))
}

fn block(kind: &str, text: &str) -> Value {
    json!({"id": new_id(), "kind": kind, "text": text, "checked": false, "indent": 0, "color": ""})
}

// ---------------------------------------------------------------------------------------------------------------------
// output

fn sorted_keys(v: &Value) -> Value {
    match v {
        Value::Object(m) => {
            let mut keys: Vec<&String> = m.keys().collect();
            keys.sort();
            Value::Object(keys.into_iter().map(|k| (k.clone(), sorted_keys(&m[k]))).collect::<Map<_, _>>())
        }
        Value::Array(a) => Value::Array(a.iter().map(sorted_keys).collect()),
        other => other.clone(),
    }
}

/// JSON text for the model: compact, keys in order.
pub fn text(v: &Value) -> String {
    serde_json::to_string(&sorted_keys(v)).unwrap_or_else(|_| "{}".into())
}

fn error(s: &str) -> String {
    text(&json!({"error": s}))
}

fn tag_name(ws: &Value, id: &Value) -> Option<String> {
    let id = id.as_str()?;
    array(ws, "tags").iter().find(|t| same_id(&t["id"], id)).and_then(|t| t["name"].as_str().map(str::to_string))
}

/// A task as the model sees it.
fn task_json(t: &Value, ws: &Value) -> Value {
    let mut out = Map::new();
    out.insert("id".into(), t["id"].clone());
    out.insert("title".into(), t["title"].clone());
    out.insert("status".into(), t["status"].clone());
    out.insert("priority".into(), json!(t["priority"].as_i64().unwrap_or(0)));
    if let Some(d) = due(t) {
        out.insert("due".into(), json!(if t["hasTime"] == true { ymdhm(d) } else { ymd(d) }));
    }
    if is_done(t) {
        out.insert("done".into(), json!(true));
    }
    if t["habit"] == true {
        out.insert("habit_streak".into(), json!(t["streak"].as_i64().unwrap_or(0)));
    }
    let repeats = t["repeats"].as_str().unwrap_or("never");
    if repeats != "never" {
        out.insert("repeats".into(), json!(repeats));
    }
    let tags: Vec<String> = array(t, "tags").iter().filter_map(|id| tag_name(ws, id)).collect();
    if !tags.is_empty() {
        out.insert("tags".into(), json!(tags));
    }
    if let Some(folder) = t["folder"].as_str().and_then(|id| array(ws, "folders").iter().find(|f| same_id(&f["id"], id))).and_then(|f| f["name"].as_str()) {
        out.insert("folder".into(), json!(folder));
    }
    let subs = array(t, "subtasks");
    if !subs.is_empty() {
        out.insert("subtasks".into(), Value::Array(subs.iter().map(|s| json!({"title": s["title"], "done": s["done"] == true})).collect()));
    }
    let notes = t["notes"].as_str().unwrap_or("");
    if !notes.is_empty() {
        out.insert("notes".into(), json!(notes.chars().take(300).collect::<String>()));
    }
    Value::Object(out)
}

fn tag_id(name: &str, ws: &mut Value) -> String {
    if let Some(tag) = array(ws, "tags").iter().find(|t| t["name"].as_str().is_some_and(|n| n.to_lowercase() == name.to_lowercase())) {
        return tag["id"].as_str().unwrap_or_default().to_string();
    }
    let id = new_id();
    array_mut(ws, "tags").push(json!({"id": id, "name": name, "color": "blue"}));
    id
}

fn event_json(r: &Row) -> Value {
    let mut e = Map::new();
    e.insert("title".into(), json!(r.title));
    e.insert("all_day".into(), json!(r.all_day));
    e.insert("calendar".into(), json!(r.calendar));
    e.insert("start".into(), json!(ymdhm(r.start)));
    e.insert("end".into(), json!(ymdhm(r.end)));
    if let Some(place) = r.location.as_deref().filter(|p| !p.is_empty()) {
        e.insert("location".into(), json!(place));
    }
    if r.video_call {
        e.insert("video_call".into(), json!(true));
    }
    Value::Object(e)
}

/// "9:00 AM", as the Mac's short time style reads in English.
fn short_time(t: DateTime<Local>) -> String {
    let (h, am) = (t.hour(), if t.hour() < 12 { "AM" } else { "PM" });
    format!("{}:{:02} {am}", if h % 12 == 0 { 12 } else { h % 12 }, t.minute())
}

/// Free stretches of at least `minutes` inside working hours (never before now).
pub fn free_slots(cal: &dyn Cal, day: DateTime<Local>, minutes: i64, now: DateTime<Local>) -> Vec<Value> {
    let (start_hour, end_hour) = cal.work_hours();
    let day = start_of_day(day);
    let at = |hour: u32| if hour >= 24 { add_days(day, 1) } else { local(day.date_naive().and_hms_opt(hour, 0, 0).unwrap()) };
    let (open, close) = (at(start_hour), at(end_hour));
    let mut busy: Vec<Row> = cal.events(open, close).into_iter().filter(|e| !e.all_day && e.busy && e.start < close && e.end > open).collect();
    busy.sort_by_key(|e| e.start);
    let mut cursor = open.max(now);
    let need = Duration::minutes(minutes);
    let mut slots = Vec::new();
    for e in busy {
        if e.start - cursor >= need {
            slots.push(json!({"from": short_time(cursor), "to": short_time(e.start.min(close))}));
        }
        cursor = cursor.max(e.end);
    }
    if close - cursor >= need {
        slots.push(json!({"from": short_time(cursor), "to": short_time(close)}));
    }
    slots
}

// ---------------------------------------------------------------------------------------------------------------------
// running a tool

/// Runs one tool; the answer is JSON text for the model.
pub fn run(name: &str, args: &Value, ws: &mut Value, cal: Option<&dyn Cal>, now: DateTime<Local>) -> String {
    match name {
        "get_day" => {
            let day = day_of(&args["date"]).unwrap_or_else(|| start_of_day(now));
            let mut out = Map::new();
            out.insert("date".into(), json!(ymd(day)));
            out.insert("tasks".into(), Value::Array(tasks_on(ws, day).iter().map(|t| task_json(t, ws)).collect()));
            if same_day(day, now) {
                out.insert("overdue".into(), Value::Array(overdue(ws, now).iter().map(|t| task_json(t, ws)).collect()));
            }
            out.insert(
                "events".into(),
                match cal {
                    Some(c) => {
                        let mut rows = c.events(day, add_days(day, 1));
                        rows.sort_by_key(|r| r.start);
                        Value::Array(rows.iter().map(event_json).collect())
                    }
                    None => json!("Calendar not available"),
                },
            );
            text(&Value::Object(out))
        }
        "list_tasks" => {
            let filter = args["filter"].as_str().unwrap_or("open").to_lowercase();
            let mut list = match filter.as_str() {
                "today" => tasks_on(ws, now),
                "overdue" => overdue(ws, now),
                "upcoming" => upcoming(ws, now),
                "inbox" => inbox(ws),
                "done" => array(ws, "tasks").iter().filter(|t| is_done(t)).cloned().collect(),
                "all" => array(ws, "tasks").to_vec(),
                _ => sorted(array(ws, "tasks").iter().filter(|t| !is_done(t)).cloned().collect()),
            };
            if let Some(tag) = args["tag"].as_str().filter(|t| !t.is_empty()) {
                let ids: Vec<&str> = array(ws, "tags").iter().filter(|t| t["name"].as_str().is_some_and(|n| n.to_lowercase() == tag.to_lowercase())).filter_map(|t| t["id"].as_str()).collect();
                list.retain(|t| array(t, "tags").iter().any(|id| id.as_str().is_some_and(|id| ids.iter().any(|i| i.eq_ignore_ascii_case(id)))));
            }
            text(&json!({"tasks": list.iter().take(100).map(|t| task_json(t, ws)).collect::<Vec<_>>()}))
        }
        "create_task" => {
            let Some(title) = args["title"].as_str().map(str::trim).filter(|t| !t.is_empty()) else { return error("title is needed") };
            let id = new_id();
            let mut task = json!({
                "id": id, "title": title, "notes": "", "status": "todo", "priority": 0, "hasTime": false, "repeats": "never", "habit": false, "streak": 0,
                "subtasks": [], "tags": [], "events": [], "linkedNotes": [], "people": [], "created": iso(now), "order": now.timestamp_millis() as f64 / 1000.0,
            });
            if let Some((d, has_time)) = date_time(&args["due"]) {
                task["due"] = json!(iso(d));
                task["hasTime"] = json!(has_time);
            }
            if let Some(p) = int(&args["priority"]) {
                task["priority"] = json!(p.clamp(0, 4));
            }
            if let Some(notes) = args["notes"].as_str() {
                task["notes"] = json!(notes);
            }
            if let Some((r, _)) = date_time(&args["remind"]) {
                task["remind"] = json!(iso(r));
            }
            for name in args["tags"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                let tag = tag_id(name, ws);
                task["tags"].as_array_mut().unwrap().push(json!(tag));
            }
            task["subtasks"] = Value::Array(args["subtasks"].as_array().into_iter().flatten().filter_map(Value::as_str).map(|s| json!({"id": new_id(), "title": s, "done": false})).collect());
            let order = array(ws, "tasks").iter().filter_map(|t| t["order"].as_f64()).fold(0.0_f64, f64::max) + 1.0;
            task["order"] = json!(order);
            array_mut(ws, "tasks").push(task.clone());
            touch(ws, &id);
            text(&json!({"created": task_json(&task, ws)}))
        }
        "update_task" => {
            let Some(i) = task_index(ws, &args["id"]) else { return error("no task with that id") };
            let id = ws["tasks"][i]["id"].as_str().unwrap_or_default().to_string();
            if let Some(t) = args["title"].as_str().filter(|t| !t.is_empty()) {
                ws["tasks"][i]["title"] = json!(t);
            }
            if let Some(raw) = args["due"].as_str() {
                if raw.is_empty() {
                    ws["tasks"][i].as_object_mut().unwrap().shift_remove("due");
                    ws["tasks"][i]["hasTime"] = json!(false);
                } else if let Some((d, has_time)) = date_time(&args["due"]) {
                    ws["tasks"][i]["due"] = json!(iso(d));
                    ws["tasks"][i]["hasTime"] = json!(has_time);
                }
            }
            if let Some(p) = int(&args["priority"]) {
                ws["tasks"][i]["priority"] = json!(p.clamp(0, 4));
            }
            if let Some(n) = args["notes"].as_str() {
                ws["tasks"][i]["notes"] = json!(n);
            }
            if let Some(status) = args["status"].as_str().filter(|s| ["backlog", "todo", "doing", "done"].contains(s)) {
                if status == "done" {
                    // Ticking an already finished task would put it back: leave it done.
                    if !is_done(&ws["tasks"][i]) {
                        toggle(ws, &json!(id), now);
                    }
                } else {
                    ws["tasks"][i]["status"] = json!(status);
                    ws["tasks"][i].as_object_mut().unwrap().shift_remove("completed");
                }
            }
            touch(ws, &id);
            let task = ws["tasks"][i].clone();
            text(&json!({"updated": task_json(&task, ws)}))
        }
        "complete_task" => {
            let Some(i) = task_index(ws, &args["id"]) else { return error("no task with that id") };
            if is_done(&ws["tasks"][i]) {
                return text(&json!({"already_done": true}));
            }
            let id = ws["tasks"][i]["id"].clone();
            match toggle(ws, &id, now) {
                Some(t) => text(&json!({"completed": task_json(&t, ws)})),
                None => text(&json!({"completed": {}})),
            }
        }
        "create_note" => {
            let title = args["title"].as_str().unwrap_or("Untitled");
            let body = args["text"].as_str().unwrap_or("");
            let blocks: Vec<Value> = body
                .split('\n')
                .map(|line| {
                    let line = line.strip_suffix('\r').unwrap_or(line);
                    if let Some(rest) = line.strip_prefix("- [ ] ") {
                        return block("todo", rest);
                    }
                    if let Some(rest) = line.strip_prefix("- [x] ").or_else(|| line.strip_prefix("- [X] ")) {
                        let mut b = block("todo", rest);
                        b["checked"] = json!(true);
                        return b;
                    }
                    match shortcut(line) {
                        Some((kind, rest)) => block(kind, &rest),
                        None => block("text", line),
                    }
                })
                .collect();
            let id = new_id();
            let note = json!({
                "id": id, "title": title, "icon": "📝", "cover": "", "blocks": blocks, "fullWidth": false, "locked": false, "font": "", "smallText": false,
                "tags": [], "favorite": false, "published": false, "events": [], "people": [], "created": iso(now), "updated": iso(now),
            });
            array_mut(ws, "notes").insert(0, note);
            touch(ws, &id);
            text(&json!({"created": {"id": id, "title": title}}))
        }
        "read_note" => {
            let Some(id) = args["id"].as_str().filter(|s| is_uuid(s)) else { return error("no note with that id") };
            let Some(note) = array(ws, "notes").iter().find(|n| same_id(&n["id"], id)) else { return error("no note with that id") };
            text(&json!({"id": note["id"], "title": note["title"], "text": markdown(note)}))
        }
        "search" => {
            let term = args["query"].as_str().unwrap_or("").trim().to_string();
            let (mut tasks, mut notes, mut records) = (vec![], vec![], vec![]);
            if !term.is_empty() {
                tasks = array(ws, "tasks")
                    .iter()
                    .filter(|t| {
                        contains(t["title"].as_str().unwrap_or(""), &term)
                            || contains(t["notes"].as_str().unwrap_or(""), &term)
                            || array(t, "subtasks").iter().any(|s| contains(s["title"].as_str().unwrap_or(""), &term))
                    })
                    .take(30)
                    .map(|t| task_json(t, ws))
                    .collect::<Vec<_>>();
                notes = array(ws, "notes")
                    .iter()
                    .filter(|n| contains(&plain_text(n), &term))
                    .take(30)
                    .map(|n| json!({"id": n["id"], "title": n["title"], "preview": plain_text(n).chars().take(160).collect::<String>()}))
                    .collect::<Vec<_>>();
                for db in array(ws, "databases") {
                    for row in array(db, "records") {
                        let mut texts = vec![db["name"].as_str().unwrap_or("").to_string(), row["title"].as_str().unwrap_or("").to_string()];
                        if let Some(values) = row["values"].as_object() {
                            texts.extend(values.values().filter_map(|v| v.as_str().map(str::to_string)));
                        }
                        if texts.iter().any(|t| contains(t, &term)) && records.len() < 15 {
                            records.push(json!({"database": db["name"], "title": row["title"]}));
                        }
                    }
                }
            }
            text(&json!({"records": records, "tasks": tasks, "notes": notes}))
        }
        "create_event" => {
            let Some(cal) = cal else { return error("The calendar is not available here.") };
            let Some(title) = args["title"].as_str() else { return error("title and start are needed") };
            let Some((start, _)) = date_time(&args["start"]) else { return error("title and start are needed") };
            let end = date_time(&args["end"]).map_or_else(|| start + Duration::hours(1), |(e, _)| e);
            text(&json!({"result": cal.create(title, start, end, args["location"].as_str())}))
        }
        "schedule_meeting" => error("Meetings can be set up from the Plume app, not here."),
        "find_free_time" => {
            let Some(cal) = cal else { return error("The calendar is not available here.") };
            let day = day_of(&args["date"]).unwrap_or(now);
            let minutes = int(&args["minutes"]).unwrap_or(30);
            text(&json!({"date": ymd(day), "free": free_slots(cal, day, minutes, now)}))
        }
        other => error(&format!("unknown tool {other}")),
    }
}

/// A first workspace, so a window is not empty on first run (Workspace.starter).
pub fn starter(now: DateTime<Local>) -> Value {
    let (work, personal) = (json!({"id": new_id(), "name": "Work", "icon": "💼"}), json!({"id": new_id(), "name": "Personal", "icon": "🏡"}));
    let tag = |name: &str, color: &str| json!({"id": new_id(), "name": name, "color": color});
    let (health, ideas, work_tag) = (tag("Health", "green"), tag("Ideas", "purple"), tag("Work", "blue"));
    let mut welcome = json!({
        "id": new_id(), "title": "Welcome to Plume", "icon": "⭐️", "cover": "", "fullWidth": false, "locked": false, "font": "", "smallText": false, "tags": [],
        "favorite": true, "published": false, "events": [], "people": [], "created": iso(now), "updated": iso(now),
    });
    welcome["blocks"] = json!([
        block("heading2", "Your day, in one place"),
        block("text", "Plume puts your calendar, tasks and notes side by side. Events come from the calendars on your PC; tasks and notes live in your own OneDrive folder."),
        block("todo", "Check this off to see it done"),
        block("bullet", "Type # for a heading, - for a list, [] for a to-do, > for a quote, --- for a line"),
        block("bullet", "Link a task or an event with the + button beside any block"),
        block("callout", "Ask the planner to sum up your morning or plan your day: it uses your own Claude, ChatGPT, Gemini or Grok key."),
    ]);
    let today = iso(start_of_day(now));
    let order = now.timestamp_millis() as f64 / 1000.0;
    let task = |title: &str| json!({"id": new_id(), "title": title, "notes": "", "status": "todo", "priority": 0, "hasTime": false, "repeats": "never", "habit": false, "streak": 0,
        "subtasks": [], "tags": [], "events": [], "linkedNotes": [], "people": [], "created": iso(now), "order": order});
    let mut t1 = task("Plan the week");
    t1["due"] = json!(today);
    t1["priority"] = json!(3);
    t1["tags"] = json!([work_tag["id"]]);
    t1["folder"] = work["id"].clone();
    t1["subtasks"] = json!([{"id": new_id(), "title": "Look at the calendar", "done": false}, {"id": new_id(), "title": "Pick three things that matter", "done": false}]);
    let mut t2 = task("Walk for 30 minutes");
    t2["due"] = json!(today);
    t2["habit"] = json!(true);
    t2["repeats"] = json!("daily");
    t2["tags"] = json!([health["id"]]);
    let t3 = task("Read something new");
    json!({"version": 1, "tasks": [t1, t2, t3], "notes": [welcome], "folders": [work, personal], "tags": [health, ideas, work_tag], "recent": [], "databases": [], "trash": [], "templates": []})
}

// ---------------------------------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct Fake {
        rows: Vec<Row>,
        made: RefCell<Vec<String>>,
    }

    impl Cal for Fake {
        fn events(&self, from: DateTime<Local>, to: DateTime<Local>) -> Vec<Row> {
            self.rows.iter().filter(|r| r.start < to && r.end > from).cloned().collect()
        }
        fn create(&self, title: &str, start: DateTime<Local>, end: DateTime<Local>, location: Option<&str>) -> String {
            self.made.borrow_mut().push(format!("{title}|{}|{}|{}", ymdhm(start), ymdhm(end), location.unwrap_or("")));
            format!("Added {title}")
        }
        fn work_hours(&self) -> (u32, u32) {
            (9, 17)
        }
    }

    fn at(text: &str) -> DateTime<Local> {
        date_time(&json!(text)).unwrap().0
    }

    fn row(title: &str, from: &str, to: &str) -> Row {
        Row { title: title.into(), all_day: false, calendar: "Work".into(), start: at(from), end: at(to), location: None, video_call: false, busy: true }
    }

    fn call(name: &str, args: Value, ws: &mut Value, cal: Option<&dyn Cal>, now: DateTime<Local>) -> Value {
        serde_json::from_str(&run(name, &args, ws, cal, now)).unwrap()
    }

    fn empty() -> Value {
        json!({"version": 1, "tasks": [], "notes": [], "folders": [], "tags": [], "recent": [], "databases": [], "trash": [], "templates": [], "futureField": {"keep": [1, 2]}})
    }

    const NOW: &str = "2026-12-16T10:30";

    #[test]
    fn the_list_has_every_tool_of_the_mac_app_with_its_schema() {
        let names: Vec<&str> = list().iter().map(|t| t.0).collect();
        assert_eq!(names, ["get_day", "list_tasks", "create_task", "update_task", "complete_task", "create_note", "read_note", "search", "create_event", "schedule_meeting", "find_free_time"]);
        let create = list().into_iter().find(|t| t.0 == "create_task").unwrap();
        assert_eq!(create.2["required"], json!(["title"]));
        assert_eq!(create.2["properties"]["priority"]["type"], "integer");
        assert_eq!(create.2["properties"]["tags"]["items"]["type"], "string");
        assert!(READ_ONLY.iter().all(|r| names.contains(r)));
    }

    #[test]
    fn create_task_writes_the_file_shape_and_keeps_unknown_fields() {
        let (mut ws, now) = (empty(), at(NOW));
        let out = call("create_task", json!({"title": " Pay rent ", "due": "2026-12-18T09:00", "priority": 9, "tags": ["Home", "home"], "notes": "n", "remind": "2026-12-18T08:30", "subtasks": ["a", "b"]}), &mut ws, None, now);
        let task = &ws["tasks"][0];
        assert_eq!(task["title"], "Pay rent");
        assert_eq!(task["priority"], 4);
        assert_eq!(task["hasTime"], true);
        assert_eq!(task["due"], iso(at("2026-12-18T09:00")));
        assert_eq!(task["remind"], iso(at("2026-12-18T08:30")));
        assert!(task["due"].as_str().unwrap().ends_with(".000Z") || task["due"].as_str().unwrap().contains('.'));
        let id = task["id"].as_str().unwrap();
        assert!(is_uuid(id) && id == id.to_uppercase());
        assert_eq!(task["subtasks"].as_array().unwrap().len(), 2);
        assert_eq!(task["subtasks"][0]["done"], false);
        // one tag, made once (names match without regard to case)
        assert_eq!(ws["tags"].as_array().unwrap().len(), 1);
        assert_eq!(task["tags"].as_array().unwrap().len(), 2);
        assert_eq!(ws["recent"][0], id);
        assert_eq!(ws["futureField"], json!({"keep": [1, 2]}));
        assert_eq!(out["created"]["due"], "2026-12-18T09:00");
        assert_eq!(out["created"]["tags"], json!(["Home", "Home"]));
        assert_eq!(out["created"]["priority"], 4);
        // a task with no title is refused
        assert_eq!(call("create_task", json!({"title": "  "}), &mut ws, None, now), json!({"error": "title is needed"}));
        // a date alone has no time
        call("create_task", json!({"title": "B", "due": "2026-12-20"}), &mut ws, None, now);
        assert_eq!(ws["tasks"][1]["hasTime"], false);
        assert!(ws["tasks"][1]["order"].as_f64().unwrap() > ws["tasks"][0]["order"].as_f64().unwrap());
    }

    #[test]
    fn list_tasks_filters_like_the_mac_app() {
        let (mut ws, now) = (empty(), at(NOW));
        for (title, due) in [("late", "2026-12-14"), ("today a", "2026-12-16T15:00"), ("today b", "2026-12-16"), ("soon", "2026-12-20"), ("far", "2027-02-01"), ("inbox", "")] {
            call("create_task", json!({"title": title, "due": due, "tags": if title == "soon" { vec!["Plan"] } else { vec![] }}), &mut ws, None, now);
        }
        let titles = |filter: &str| -> Vec<String> {
            call("list_tasks", json!({"filter": filter}), &mut ws.clone(), None, now)["tasks"].as_array().unwrap().iter().map(|t| t["title"].as_str().unwrap().to_string()).collect()
        };
        assert_eq!(titles("today"), ["today b", "today a"]);
        assert_eq!(titles("overdue"), ["late"]);
        assert_eq!(titles("upcoming"), ["today b", "today a", "soon"]);
        assert_eq!(titles("inbox"), ["inbox"]);
        assert_eq!(titles("open"), ["late", "today b", "today a", "soon", "far", "inbox"]);
        assert_eq!(titles(""), titles("open"));
        assert!(titles("done").is_empty());
        assert_eq!(titles("all").len(), 6);
        let tagged = call("list_tasks", json!({"filter": "all", "tag": "plan"}), &mut ws, None, now);
        assert_eq!(tagged["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(tagged["tasks"][0]["title"], "soon");
    }

    #[test]
    fn update_and_complete_follow_the_rules_of_repeats_and_habits() {
        let (mut ws, now) = (empty(), at(NOW));
        call("create_task", json!({"title": "plain"}), &mut ws, None, now);
        call("create_task", json!({"title": "daily", "due": "2026-12-16"}), &mut ws, None, now);
        let (plain, daily) = (ws["tasks"][0]["id"].as_str().unwrap().to_string(), ws["tasks"][1]["id"].as_str().unwrap().to_string());
        ws["tasks"][1]["repeats"] = json!("daily");
        ws["tasks"][1]["habit"] = json!(true);
        // update: only what is given changes
        let out = call("update_task", json!({"id": plain.to_lowercase(), "title": "renamed", "priority": 2, "due": "2026-12-17T08:00", "notes": "x", "status": "doing"}), &mut ws, None, now);
        assert_eq!(out["updated"]["title"], "renamed");
        assert_eq!((out["updated"]["status"].as_str(), out["updated"]["priority"].as_i64(), out["updated"]["due"].as_str()), (Some("doing"), Some(2), Some("2026-12-17T08:00")));
        let out = call("update_task", json!({"id": plain, "due": ""}), &mut ws, None, now);
        assert!(out["updated"].get("due").is_none() && ws["tasks"][0].get("due").is_none());
        assert_eq!(out["updated"]["title"], "renamed");
        assert_eq!(call("update_task", json!({"id": "nope"}), &mut ws, None, now), json!({"error": "no task with that id"}));
        // done through update, and again (no flip back)
        let out = call("update_task", json!({"id": plain, "status": "done"}), &mut ws, None, now);
        assert_eq!(out["updated"]["status"], "done");
        assert!(ws["tasks"][0]["completed"].is_string());
        call("update_task", json!({"id": plain, "status": "done"}), &mut ws, None, now);
        assert_eq!(ws["tasks"][0]["status"], "done");
        assert_eq!(call("complete_task", json!({"id": plain}), &mut ws, None, now), json!({"already_done": true}));
        call("update_task", json!({"id": plain, "status": "todo"}), &mut ws, None, now);
        assert_eq!(ws["tasks"][0]["status"], "todo");
        assert!(ws["tasks"][0].get("completed").is_none());
        // a repeating habit moves to its next day and counts its streak
        let out = call("complete_task", json!({"id": daily}), &mut ws, None, now);
        assert_eq!(out["completed"]["due"], "2026-12-17");
        assert_eq!(out["completed"]["habit_streak"], 1);
        assert_eq!(out["completed"]["status"], "todo");
        let next_day = at("2026-12-17T10:30");
        let out = call("complete_task", json!({"id": daily}), &mut ws, None, next_day);
        assert_eq!((out["completed"]["due"].as_str(), out["completed"]["habit_streak"].as_i64()), (Some("2026-12-18"), Some(2)));
        // a day missed starts the streak again
        let out = call("complete_task", json!({"id": daily}), &mut ws, None, at("2026-12-25T10:30"));
        assert_eq!(out["completed"]["habit_streak"], 1);
        // an ordinary task is simply done, with the time
        let out = call("complete_task", json!({"id": plain}), &mut ws, None, now);
        assert_eq!(out["completed"]["done"], true);
        assert_eq!(ws["tasks"][0]["completed"], iso(now));
    }

    #[test]
    fn repeats_keep_the_clock_time_and_skip_weekends() {
        let fri = at("2026-12-18T09:00");
        assert_eq!(ymdhm(next_after("weekdays", fri).unwrap()), "2026-12-21T09:00");
        assert_eq!(ymdhm(next_after("weekly", fri).unwrap()), "2026-12-25T09:00");
        assert_eq!(ymdhm(next_after("monthly", at("2026-01-31T09:00")).unwrap()), "2026-02-28T09:00");
        assert_eq!(ymdhm(next_after("yearly", at("2028-02-29T09:00")).unwrap()), "2029-02-28T09:00");
        assert!(next_after("never", fri).is_none());
    }

    #[test]
    fn notes_are_made_read_and_searched() {
        let (mut ws, now) = (empty(), at(NOW));
        let body = "# Plan\nA {red:coloured} word\n- one\n- [ ] open\n- [x] shut\n[] todo\n> quote\n---\n1. first\nplain";
        let out = call("create_note", json!({"title": "Trip", "text": body}), &mut ws, None, now);
        let id = out["created"]["id"].as_str().unwrap().to_string();
        assert!(is_uuid(&id));
        assert_eq!(ws["notes"][0]["title"], "Trip");
        let kinds: Vec<&str> = ws["notes"][0]["blocks"].as_array().unwrap().iter().map(|b| b["kind"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["heading1", "text", "bullet", "todo", "todo", "todo", "quote", "divider", "numbered", "text"]);
        assert_eq!(ws["notes"][0]["blocks"][4]["checked"], true);
        assert_eq!(ws["notes"][0]["created"], iso(now));
        let read = call("read_note", json!({"id": id}), &mut ws, None, now);
        assert_eq!(read["title"], "Trip");
        assert_eq!(read["text"], "# Trip\n\n# Plan\nA coloured word\n- one\n- [ ] open\n- [x] shut\n- [ ] todo\n> quote\n---\n1. first\nplain");
        assert_eq!(call("read_note", json!({"id": "x"}), &mut ws, None, now), json!({"error": "no note with that id"}));
        // an empty note has one empty block; a missing title is "Untitled"
        call("create_note", json!({}), &mut ws, None, now);
        assert_eq!(ws["notes"][0]["title"], "Untitled");
        assert_eq!(ws["notes"][0]["blocks"].as_array().unwrap().len(), 1);
        // search covers tasks (title, notes, steps), notes and database records
        call("create_task", json!({"title": "Book flights to Lisbon", "subtasks": ["pack the red bag"]}), &mut ws, None, now);
        ws["databases"] = json!([{"id": "D", "name": "Contacts", "records": [{"id": "R", "title": "Ana", "values": {"f": "Lisbon office"}}, {"id": "R2", "title": "Bo", "values": {}}]}]);
        let found = call("search", json!({"query": "lisbon"}), &mut ws, None, now);
        assert_eq!(found["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(found["records"], json!([{"database": "Contacts", "title": "Ana"}]));
        assert_eq!(found["notes"].as_array().unwrap().len(), 0);
        let found = call("search", json!({"query": "COLOURED"}), &mut ws, None, now);
        assert_eq!(found["notes"][0]["title"], "Trip");
        assert!(found["notes"][0]["preview"].as_str().unwrap().starts_with("Trip\nPlan\nA coloured word"));
        assert_eq!(call("search", json!({"query": "  "}), &mut ws, None, now), json!({"records": [], "tasks": [], "notes": []}));
        assert_eq!(call("search", json!({"query": "red bag"}), &mut ws, None, now)["tasks"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn markdown_of_every_kind_of_block() {
        let note = json!({"title": "T", "blocks": [
            {"kind": "heading2", "text": "H"}, {"kind": "numbered", "text": "a"}, {"kind": "numbered", "text": "b"}, {"kind": "numbered", "text": "deep", "indent": 1},
            {"kind": "code", "text": "let {red:x}", "ref": "Rust"}, {"kind": "callout", "text": "careful", "ref": "⚠️"}, {"kind": "callout", "text": "tip"},
            {"kind": "table", "text": "a\tb\n1\t2"}, {"kind": "bookmark", "text": "Site\nabout\nimg", "ref": "https://x.y"}, {"kind": "image", "text": "pic", "ref": "0e6d3a52-4d5a-4b5a-9f00-123456789abc"},
            {"kind": "toc", "text": ""}, {"kind": "page", "text": "Child"}, {"kind": "database", "text": ""}, {"kind": "task", "text": "linked", "checked": true},
        ]});
        assert_eq!(
            markdown(&note),
            "# T\n\n## H\n1. a\n2. b\n  1. deep\n```rust\nlet {red:x}\n```\n> ⚠️ careful\n> 💡 tip\n| a | b |\n| --- | --- |\n| 1 | 2 |\n[Site](https://x.y)\n![pic](Attachments/0E6D3A52-4D5A-4B5A-9F00-123456789ABC.png)\n📄 Child\n[Linked database]\n- [x] linked"
        );
        assert_eq!(without_color("{blue_bg:a} {nope:b} {red:} {red:c d}"), "a {nope:b} {red:} c d");
    }

    #[test]
    fn get_day_has_tasks_overdue_and_events() {
        let (mut ws, now) = (empty(), at(NOW));
        call("create_task", json!({"title": "late", "due": "2026-12-10"}), &mut ws, None, now);
        call("create_task", json!({"title": "now", "due": "2026-12-16T12:00"}), &mut ws, None, now);
        call("create_task", json!({"title": "tomorrow", "due": "2026-12-17"}), &mut ws, None, now);
        let mut lunch = row("Lunch", "2026-12-16T12:00", "2026-12-16T13:00");
        lunch.location = Some("Cafe".into());
        lunch.video_call = true;
        let cal = Fake { rows: vec![row("Stand-up", "2026-12-16T09:00", "2026-12-16T09:15"), lunch, row("Other day", "2026-12-17T09:00", "2026-12-17T10:00")], made: RefCell::new(vec![]) };
        let out = call("get_day", json!({}), &mut ws, Some(&cal), now);
        assert_eq!(out["date"], "2026-12-16");
        assert_eq!(out["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(out["overdue"][0]["title"], "late");
        assert_eq!(out["events"].as_array().unwrap().len(), 2);
        assert_eq!(out["events"][0], json!({"title": "Stand-up", "all_day": false, "calendar": "Work", "start": "2026-12-16T09:00", "end": "2026-12-16T09:15"}));
        assert_eq!(out["events"][1]["location"], "Cafe");
        assert_eq!(out["events"][1]["video_call"], true);
        // another day has no overdue list; no calendar says so
        let out = call("get_day", json!({"date": "2026-12-17"}), &mut ws, Some(&cal), now);
        assert!(out.get("overdue").is_none());
        assert_eq!(out["tasks"][0]["title"], "tomorrow");
        assert_eq!(out["events"][0]["title"], "Other day");
        assert_eq!(call("get_day", json!({}), &mut ws, None, now)["events"], "Calendar not available");
    }

    #[test]
    fn events_and_free_time() {
        let (mut ws, now) = (empty(), at("2026-12-16T08:00"));
        let mut free_block = row("Optional", "2026-12-16T13:00", "2026-12-16T14:00");
        free_block.busy = false;
        let mut all_day = row("Holiday", "2026-12-16T00:00", "2026-12-17T00:00");
        all_day.all_day = true;
        let cal = Fake {
            rows: vec![row("A", "2026-12-16T09:30", "2026-12-16T10:00"), row("B", "2026-12-16T10:00", "2026-12-16T11:00"), row("C", "2026-12-16T15:30", "2026-12-16T16:30"), free_block, all_day],
            made: RefCell::new(vec![]),
        };
        let out = call("find_free_time", json!({"date": "2026-12-16", "minutes": 60}), &mut ws, Some(&cal), now);
        assert_eq!(out["date"], "2026-12-16");
        assert_eq!(out["free"], json!([{"from": "11:00 AM", "to": "3:30 PM"}]));
        let out = call("find_free_time", json!({"date": "2026-12-16"}), &mut ws, Some(&cal), now);
        assert_eq!(out["free"], json!([{"from": "9:00 AM", "to": "9:30 AM"}, {"from": "11:00 AM", "to": "3:30 PM"}, {"from": "4:30 PM", "to": "5:00 PM"}]));
        // later in the day nothing before now is offered
        let out = call("find_free_time", json!({"date": "2026-12-16", "minutes": 30}), &mut ws, Some(&cal), at("2026-12-16T12:00"));
        assert_eq!(out["free"], json!([{"from": "12:00 PM", "to": "3:30 PM"}, {"from": "4:30 PM", "to": "5:00 PM"}]));
        assert_eq!(call("find_free_time", json!({}), &mut ws, None, now), json!({"error": "The calendar is not available here."}));
        // events: one hour by default, a place, and the answer of the calendar
        let out = call("create_event", json!({"title": "Dentist", "start": "2026-12-18T14:00", "location": "Clinic"}), &mut ws, Some(&cal), now);
        assert_eq!(out, json!({"result": "Added Dentist"}));
        let out = call("create_event", json!({"title": "Call", "start": "2026-12-18T14:00", "end": "2026-12-18T14:20"}), &mut ws, Some(&cal), now);
        assert_eq!(out, json!({"result": "Added Call"}));
        assert_eq!(*cal.made.borrow(), ["Dentist|2026-12-18T14:00|2026-12-18T15:00|Clinic", "Call|2026-12-18T14:00|2026-12-18T14:20|"]);
        assert_eq!(call("create_event", json!({"title": "x"}), &mut ws, Some(&cal), now), json!({"error": "title and start are needed"}));
        assert_eq!(call("create_event", json!({"title": "x", "start": "2026-12-18"}), &mut ws, None, now), json!({"error": "The calendar is not available here."}));
        // meetings can only be set up from the app
        assert_eq!(call("schedule_meeting", json!({"title": "x", "start": "2026-12-18T10:00", "attendees": ["a@b.c"]}), &mut ws, Some(&cal), now), json!({"error": "Meetings can be set up from the Plume app, not here."}));
        assert_eq!(call("nope", json!({}), &mut ws, None, now), json!({"error": "unknown tool nope"}));
        // an event's hour of day can be given with seconds or a zone too
        assert_eq!(date_time(&json!("2026-12-18T14:00:00Z")).unwrap().0, Utc.with_ymd_and_hms(2026, 12, 18, 14, 0, 0).unwrap().with_timezone(&Local));
    }

    #[test]
    fn the_starter_workspace_is_a_workspace() {
        let ws = starter(at(NOW));
        assert_eq!(ws["tasks"].as_array().unwrap().len(), 3);
        assert_eq!(ws["folders"].as_array().unwrap().len(), 2);
        assert_eq!(ws["notes"][0]["blocks"].as_array().unwrap().len(), 6);
        assert_eq!(ws["tasks"][0]["tags"][0], ws["tags"][2]["id"]);
        assert_eq!(ws["tasks"][0]["folder"], ws["folders"][0]["id"]);
    }

    #[test]
    fn dates_in_all_the_shapes_a_model_sends() {
        let day = |s: &str| date_time(&json!(s)).map(|(t, has)| (ymdhm(t), has));
        assert_eq!(day("2026-12-16"), Some(("2026-12-16T00:00".into(), false)));
        assert_eq!(day("2026-12-16T14:30"), Some(("2026-12-16T14:30".into(), true)));
        assert_eq!(day("2026-12-16T14:30:15"), Some(("2026-12-16T14:30".into(), true)));
        assert_eq!(day("2026-12-16 14:30"), Some(("2026-12-16T14:30".into(), true)));
        assert_eq!(day("  "), None);
        assert_eq!(day("tomorrow"), None);
        assert_eq!(int(&json!("3")), Some(3));
        assert_eq!(int(&json!(2.0)), Some(2));
        assert_eq!(short_time(at("2026-12-16T00:05")), "12:05 AM");
        assert_eq!(short_time(at("2026-12-16T12:00")), "12:00 PM");
    }

    #[test]
    fn output_keys_are_sorted_and_compact() {
        assert_eq!(text(&json!({"b": 1, "a": {"d": [1, {"z": 0, "y": 1}], "c": null}})), r#"{"a":{"c":null,"d":[1,{"y":1,"z":0}]},"b":1}"#);
    }
}
