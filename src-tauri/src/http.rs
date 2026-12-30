//! http_fetch / http_stream / http_cancel. OWNER: R1.
//!
//! No CORS, redirects followed, 4xx/5xx come back as a status (never an error). Streams emit
//! `http://stream/<id>` events `{chunk}` (whole lines, newline kept; the rest at the end), then `{done:true}` or `{error}`.
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const MAX_BODY: u64 = 64 * 1024 * 1024;

#[derive(Deserialize, Debug)]
pub struct HttpRequest {
    url: String,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    #[serde(rename = "timeoutMs")]
    timeout_ms: Option<u64>,
}

static STREAMS: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);

fn agent(timeout: Option<Duration>, connect: Duration) -> ureq::Agent {
    ureq::Agent::new_with_config(
        ureq::Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(10)
            .timeout_global(timeout)
            .timeout_connect(Some(connect))
            .user_agent("Plume")
            .build(),
    )
}

fn send(agent: &ureq::Agent, req: &HttpRequest) -> Result<ureq::http::Response<ureq::Body>, String> {
    let method = req.method.as_deref().unwrap_or("GET").to_ascii_uppercase();
    let mut builder = ureq::http::Request::builder().method(method.as_str()).uri(req.url.as_str());
    for (k, v) in req.headers.iter().flatten() {
        builder = builder.header(k.as_str(), v.as_str());
    }
    let response = match req.body.as_deref().filter(|b| !b.is_empty()) {
        Some(body) => agent.run(builder.body(body.to_string()).map_err(|e| e.to_string())?),
        None => agent.run(builder.body(()).map_err(|e| e.to_string())?),
    };
    response.map_err(|e| e.to_string())
}

fn lower_headers(resp: &ureq::http::Response<ureq::Body>) -> Map<String, Value> {
    let mut out = Map::new();
    for (name, value) in resp.headers() {
        let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
        // Repeated headers are joined, as fetch() does.
        match out.get_mut(name.as_str()) {
            Some(Value::String(old)) => {
                old.push_str(", ");
                old.push_str(&value);
            }
            _ => {
                out.insert(name.as_str().to_string(), Value::String(value));
            }
        }
    }
    out
}

fn fetch(req: &HttpRequest) -> Result<Value, String> {
    let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(60_000).max(1));
    let agent = agent(Some(timeout), timeout.min(Duration::from_secs(20)));
    let mut resp = send(&agent, req)?;
    let status = resp.status().as_u16();
    let headers = lower_headers(&resp);
    let bytes = resp.body_mut().with_config().limit(MAX_BODY).read_to_vec().map_err(|e| e.to_string())?;
    Ok(json!({ "status": status, "headers": headers, "body": String::from_utf8_lossy(&bytes) }))
}

#[tauri::command]
pub async fn http_fetch(req: HttpRequest) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || fetch(&req)).await.map_err(|e| e.to_string())?
}

#[derive(Deserialize, Debug)]
pub struct BytesRequest {
    url: String,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    #[serde(rename = "bodyBase64")]
    body_base64: Option<String>,
    #[serde(rename = "timeoutMs")]
    timeout_ms: Option<u64>,
}

/// Binary request and response (pictures): the body goes and comes back as base64.
fn fetch_bytes(req: &BytesRequest) -> Result<Value, String> {
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(60_000).max(1));
    let agent = agent(Some(timeout), timeout.min(Duration::from_secs(20)));
    let method = req.method.as_deref().unwrap_or("GET").to_ascii_uppercase();
    let mut builder = ureq::http::Request::builder().method(method.as_str()).uri(req.url.as_str());
    for (k, v) in req.headers.iter().flatten() {
        builder = builder.header(k.as_str(), v.as_str());
    }
    let body = match req.body_base64.as_deref().filter(|b| !b.is_empty()) {
        Some(b) => Some(STANDARD.decode(b).map_err(|e| e.to_string())?),
        None => None,
    };
    let mut resp = match body {
        Some(bytes) => agent.run(builder.body(bytes).map_err(|e| e.to_string())?),
        None => agent.run(builder.body(()).map_err(|e| e.to_string())?),
    }
    .map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    let headers = lower_headers(&resp);
    let bytes = resp.body_mut().with_config().limit(MAX_BODY).read_to_vec().map_err(|e| e.to_string())?;
    Ok(json!({ "status": status, "headers": headers, "base64": STANDARD.encode(bytes) }))
}

#[tauri::command]
pub async fn http_fetch_bytes(req: BytesRequest) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_bytes(&req)).await.map_err(|e| e.to_string())?
}

/// Splits `buf` into what can be sent now: complete lines, and only whole UTF-8 characters.
/// Returns the text to send; what is left stays in `buf`.
pub fn take_lines(buf: &mut Vec<u8>) -> Option<String> {
    let cut = buf.iter().rposition(|b| *b == b'\n')? + 1;
    let rest = buf.split_off(cut);
    let text = String::from_utf8_lossy(buf).into_owned();
    *buf = rest;
    Some(text)
}

fn stream(app: &AppHandle, id: &str, req: &HttpRequest, stop: &AtomicBool) {
    let event = format!("http://stream/{id}");
    let say = |payload: Value| {
        if !stop.load(Ordering::SeqCst) {
            let _ = app.emit(&event, payload);
        }
    };
    // No overall limit: an answer can take minutes. The connection itself must be made in reasonable time.
    let agent = agent(req.timeout_ms.map(|ms| Duration::from_millis(ms.max(1))), Duration::from_secs(20));
    let mut resp = match send(&agent, req) {
        Ok(r) => r,
        Err(e) => return say(json!({ "error": e })),
    };
    let status = resp.status().as_u16();
    if status >= 400 {
        let mut text = String::new();
        let _ = resp.body_mut().as_reader().take(64 * 1024).read_to_string(&mut text);
        return say(json!({ "error": format!("HTTP {status}: {text}") }));
    }
    let mut reader = resp.body_mut().with_config().limit(u64::MAX).reader();
    let mut pending: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                pending.extend_from_slice(&chunk[..n]);
                if let Some(text) = take_lines(&mut pending) {
                    say(json!({ "chunk": text }));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return say(json!({ "error": e.to_string() })),
        }
    }
    if !pending.is_empty() {
        say(json!({ "chunk": String::from_utf8_lossy(&pending) }));
    }
    say(json!({ "done": true }));
}

#[tauri::command]
pub fn http_stream(app: AppHandle, id: String, req: HttpRequest) -> Result<(), String> {
    let stop = Arc::new(AtomicBool::new(false));
    STREAMS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(id.clone(), stop.clone());
    std::thread::spawn(move || {
        stream(&app, &id, &req, &stop);
        if let Some(map) = STREAMS.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            // Only remove our own entry: the id may have been reused.
            if map.get(&id).is_some_and(|s| Arc::ptr_eq(s, &stop)) {
                map.remove(&id);
            }
        }
    });
    Ok(())
}

/// Stops the stream. Its listener gets `{done:true}` at once; the connection itself closes when the server next
/// sends something (or times out), and the thread then ends silently.
#[tauri::command]
pub fn http_cancel(app: AppHandle, id: String) -> Result<(), String> {
    let found = STREAMS.lock().unwrap_or_else(|e| e.into_inner()).as_mut().and_then(|m| m.remove(&id));
    if let Some(stop) = found {
        if !stop.swap(true, Ordering::SeqCst) {
            let _ = app.emit(&format!("http://stream/{id}"), json!({ "done": true }));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_are_cut_whole() {
        let mut buf = b"data: a\ndata: b\ndata: par".to_vec();
        assert_eq!(take_lines(&mut buf).as_deref(), Some("data: a\ndata: b\n"));
        assert_eq!(buf, b"data: par");
        assert_eq!(take_lines(&mut buf), None);
    }

    #[test]
    fn multibyte_character_split_across_reads_survives() {
        let whole = "caf\u{e9}\n".as_bytes().to_vec();
        let mut buf = whole[..4].to_vec();
        assert_eq!(take_lines(&mut buf), None);
        buf.extend_from_slice(&whole[4..]);
        assert_eq!(take_lines(&mut buf).as_deref(), Some("caf\u{e9}\n"));
    }
}
