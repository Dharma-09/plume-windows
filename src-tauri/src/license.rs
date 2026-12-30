//! The studio nine licence. OWNER: R2. Port of Sources/Plume/StudioNineLicense.swift (read it for the rules) with the
//! Windows equivalents of what that file keeps in Application Support, UserDefaults and the Keychain.
//!
//! A key is `SN9-<scope>-<id>.<signature>`: scope "all" or an app id ("plume"), a 12 character id, and a base64url Ed25519
//! signature of `studionine-license:<scope>-<id>`. A key alone unlocks nothing: it has to be activated on this PC with the
//! email it was bought with (or by the launcher). The studio nine server then signs a device pass for this PC that lasts
//! 7 days and is renewed about once an hour while online. Without a key the app has a 7 day trial whose start the server
//! confirms with a signed ticket; the earliest start kept anywhere counts, and a clock turned back gains nothing.
//!
//! Shared with the launcher and the other studio nine apps:
//!   %APPDATA%\StudioNine\license-keys     one key per line
//!   %APPDATA%\StudioNine\license-passes   JSON: key -> { lease, email }
//! Kept per app (the Mac keeps these in defaults, a file and the Keychain; here a file and the current user's registry):
//!   %APPDATA%\StudioNine\.seen, .trial-plume, .trial-plume.ticket   and   HKCU\Software\StudioNine\Plume\{Seen,TrialStart,Ticket}
//!
//! Never locks a copy that cannot be unlocked: with no public key, shop address or server address nothing is sold and the
//! state is "licensed" with `free: true`. A copy from the Microsoft Store is sold by the Store and asks it instead
//! (it locks only when the Store says the trial has ended).
//!
//! LicenseState (src/platform/index.ts):
//!   licensed   -> { state:"licensed", key:"SN9-plume-••••ABCD", message, menuTitle:"Licensed · studio nine" }
//!   trial      -> { state:"trial", daysLeft, message, menuTitle:"Free trial · 6 days left · Buy Plume…" }
//!   expired    -> { state:"expired", message, menuTitle:"Free trial over · Enter Licence Key…" }
//!   unlicensed -> the trial is waiting for the server to confirm it (a first run offline): the Mac app shows its lock
//!                 window then, with "Connect to the internet once to start your free trial of Plume."
//!   free       -> { state:"licensed", free:true, menuTitle:"Licensed" } (nothing is sold from this copy)
//! Event `license://changed` carries the same object whenever it changes.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const APP: &str = "plume";
const NAME: &str = "Plume";
/// Ed25519 public key of the studio nine server, masked (XOR) as in the Mac app, so it is not a plain string in the binary.
const MASKED_KEY_HEX: &str = "03d6e5c2905784c01ba57214fe3c2a46496b984d253769a824818aec4bd9df55";
const MASK_HEX: &str = "72eefc52124b9b741d06e8669552b79f54098f67c41275fc4d8cae645476d566";
/// Where Buy goes: the website's page for the app.
const STORE_URL: &str = "https://getstudionine.com";
/// The studio nine server, which activates keys and signs device passes.
const API_URL: &str = "https://api.getstudionine.com";
const TRIAL_DAYS: u64 = 7;
const TRIAL_LENGTH: f64 = (TRIAL_DAYS * 24 * 60 * 60) as f64;
/// A clock turned back more than an hour is noticed.
const SLACK: f64 = 3600.0;
/// How often the licence is looked at again.
const LOOK: Duration = Duration::from_secs(600);

// ---------------------------------------------------------------------------------------------------------------------
// keys

fn hex_bytes(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 || !s.is_ascii() {
        return None;
    }
    (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect()
}

/// The server's public key, unmasked.
fn public_key() -> Option<[u8; 32]> {
    let (masked, mask) = (hex_bytes(MASKED_KEY_HEX)?, hex_bytes(MASK_HEX)?);
    if masked.len() != 32 || mask.len() != 32 {
        return None;
    }
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = masked[i] ^ mask[i];
    }
    Some(out)
}

fn base64_url(s: &str) -> Option<Vec<u8>> {
    URL_SAFE_NO_PAD.decode(s.trim_end_matches('=')).ok()
}

fn signed_by(public: &[u8; 32], signature: &[u8], message: &str) -> bool {
    let Ok(signature) = <[u8; 64]>::try_from(signature) else { return false };
    let Ok(public) = VerifyingKey::from_bytes(public) else { return false };
    public.verify(message.as_bytes(), &Signature::from_bytes(&signature)).is_ok()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Key {
    /// "all" or an app id.
    pub scope: String,
    pub text: String,
    /// `<scope>-<id>`: what the signature (and a device pass) is about.
    pub body: String,
}

impl Key {
    pub fn covers(&self, app: &str) -> bool {
        self.scope == "all" || self.scope == app
    }
}

/// The key if its signature is good, else None. Accepts surrounding spaces and line breaks (pasted from email).
fn verify_with(public: &[u8; 32], raw: &str) -> Option<Key> {
    let text: String = raw.split_whitespace().collect();
    let rest = text.strip_prefix("SN9-")?;
    let dot = rest.rfind('.')?;
    let body = &rest[..dot];
    let dash = body.rfind('-')?;
    let (scope, id) = (&body[..dash], &body[dash + 1..]);
    let good_scope = (2..=24).contains(&scope.len())
        && scope.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && scope.chars().next().is_some_and(|c| c.is_ascii_lowercase());
    let good_id = id.len() == 12 && id.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    if !good_scope || !good_id {
        return None;
    }
    let signature = base64_url(&rest[dot + 1..])?;
    if !signed_by(public, &signature, &format!("studionine-license:{body}")) {
        return None;
    }
    Some(Key { scope: scope.to_string(), text: text.clone(), body: body.to_string() })
}

pub fn verify(raw: &str) -> Option<Key> {
    verify_with(&public_key()?, raw)
}

/// The folder the launcher and every studio nine app share.
fn folder() -> PathBuf {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).or_else(|| std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("AppData").join("Roaming"))).unwrap_or_else(std::env::temp_dir);
    base.join("StudioNine")
}

fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, text)?;
    std::fs::rename(&temporary, path)
}

fn stored_keys(folder: &Path, public: &[u8; 32]) -> Vec<Key> {
    let Ok(text) = std::fs::read_to_string(folder.join("license-keys")) else { return vec![] };
    text.lines().filter_map(|l| verify_with(public, l)).collect()
}

fn save_key(folder: &Path, key: &Key) -> std::io::Result<()> {
    let file = folder.join("license-keys");
    let mut lines: Vec<String> = std::fs::read_to_string(&file).unwrap_or_default().lines().map(str::to_string).filter(|l| !l.trim().is_empty()).collect();
    if lines.contains(&key.text) {
        return Ok(());
    }
    lines.push(key.text.clone());
    write_atomic(&file, &(lines.join("\n") + "\n"))
}

/// Takes a key off this PC with its pass. Every app shares the files.
fn remove_key(folder: &Path, text: &str) {
    let mut passes = read_passes(folder);
    if passes.remove(text).is_some() {
        write_passes(folder, &passes);
    }
    let Ok(current) = std::fs::read_to_string(folder.join("license-keys")) else { return };
    let lines: Vec<&str> = current.lines().filter(|l| !l.trim().is_empty() && l.trim() != text).collect();
    let _ = write_atomic(&folder.join("license-keys"), &if lines.is_empty() { String::new() } else { lines.join("\n") + "\n" });
}

// ---------------------------------------------------------------------------------------------------------------------
// device passes

#[derive(Clone, Debug, Default, serde::Serialize, Deserialize)]
struct PassEntry {
    lease: String,
    email: Option<String>,
}

fn read_passes(folder: &Path) -> BTreeMap<String, PassEntry> {
    std::fs::read(folder.join("license-passes")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write_passes(folder: &Path, passes: &BTreeMap<String, PassEntry>) {
    if let Ok(text) = serde_json::to_string(passes) {
        let _ = write_atomic(&folder.join("license-passes"), &text);
    }
}

fn save_pass(folder: &Path, lease: &str, email: Option<&str>, key: &str) {
    let mut passes = read_passes(folder);
    let kept = passes.get(key).and_then(|e| e.email.clone());
    passes.insert(key.to_string(), PassEntry { lease: lease.to_string(), email: email.map(str::to_string).or(kept) });
    write_passes(folder, &passes);
}

#[derive(Deserialize)]
struct PassPayload {
    v: i64,
    k: String,
    s: String,
    d: String,
    #[allow(dead_code)]
    e: String,
    iat: f64,
    exp: f64,
}

/// The pass, if it is genuine, for this PC, for this key, and current.
fn pass_valid(public: &[u8; 32], lease: &str, key: &Key, device: &str, now: f64, clock_back: bool) -> Option<f64> {
    let dot = lease.rfind('.')?;
    let (encoded, signature) = (&lease[..dot], base64_url(&lease[dot + 1..])?);
    if !signed_by(public, &signature, &format!("studionine-lease:{encoded}")) {
        return None;
    }
    let p: PassPayload = serde_json::from_slice(&base64_url(encoded)?).ok()?;
    (p.v == 1 && p.k == key.body && p.s == key.scope && p.d == device && now < p.exp && now > p.iat - SLACK && !clock_back).then_some(p.exp)
}

// ---------------------------------------------------------------------------------------------------------------------
// the trial

#[derive(Clone, Debug, PartialEq)]
struct Ticket {
    text: String,
    /// Seconds since 1970.
    start: f64,
    server_now: f64,
}

#[derive(Deserialize)]
struct TicketPayload {
    v: i64,
    a: String,
    d: String,
    s: f64,
    t: f64,
    n: String,
}

/// The ticket if the server signed it for this app and PC (and, when given, this request's nonce).
fn ticket_verify(public: &[u8; 32], text: &str, app: &str, device: &str, nonce: Option<&str>) -> Option<Ticket> {
    let dot = text.rfind('.')?;
    let (encoded, signature) = (&text[..dot], base64_url(&text[dot + 1..])?);
    if !signed_by(public, &signature, &format!("studionine-trial:{encoded}")) {
        return None;
    }
    let p: TicketPayload = serde_json::from_slice(&base64_url(encoded)?).ok()?;
    (p.v == 1 && p.a == app && p.d == device && nonce.map_or(true, |n| p.n == n) && p.s > 0.0 && p.t >= p.s).then(|| Ticket { text: text.to_string(), start: p.s / 1000.0, server_now: p.t / 1000.0 })
}

/// The earliest start any record knows of (now, for a first run).
fn earliest(records: &[Option<f64>], now: f64) -> f64 {
    records.iter().flatten().copied().filter(|t| *t > 0.0).fold(None, |m: Option<f64>, t| Some(m.map_or(t, |m| m.min(t)))).unwrap_or(now)
}

/// Seconds of trial left: `first + length - max(latest time seen, now)`.
fn trial_left(first: f64, latest_seen: f64, now: f64) -> f64 {
    (first + TRIAL_LENGTH - latest_seen.max(now)).max(0.0)
}

/// "6 days" / "5 h" / "12 min": what is left, for menus and the Licence page.
pub fn describe(left: f64) -> String {
    let days = (left / 86_400.0) as i64;
    if days >= 1 {
        return if days == 1 { "1 day".into() } else { format!("{days} days") };
    }
    let hours = (left / 3600.0) as i64;
    if hours >= 1 { format!("{hours} h") } else { format!("{} min", ((left / 60.0) as i64).max(1)) }
}

fn number(s: Option<String>) -> Option<f64> {
    s.and_then(|s| s.trim().parse::<f64>().ok()).filter(|n| *n > 0.0)
}

// ---------------------------------------------------------------------------------------------------------------------
// what is kept on this PC: files, and the registry in place of the Keychain and UserDefaults

#[cfg(windows)]
mod reg {
    use windows::core::HSTRING;
    use windows::Win32::System::Registry::{RegGetValueW, RegSetKeyValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, REG_SZ, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY};

    fn get(hive: HKEY, sub: &str, name: &str, wide: bool) -> Option<String> {
        let (sub, name) = (HSTRING::from(sub), HSTRING::from(name));
        let mut buffer = [0u16; 4096];
        let mut size = (buffer.len() * 2) as u32;
        let flags = if wide { RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY } else { RRF_RT_REG_SZ };
        // SAFETY: the buffer is local and its true size in bytes is given.
        let done = unsafe { RegGetValueW(hive, &sub, &name, flags, None, Some(buffer.as_mut_ptr().cast()), Some(&mut size)) };
        done.is_ok().then(|| String::from_utf16_lossy(&buffer[..(size as usize / 2).saturating_sub(1)]))
    }

    pub fn read(name: &str) -> Option<String> {
        get(HKEY_CURRENT_USER, "Software\\StudioNine\\Plume", name, false)
    }

    pub fn write(name: &str, value: &str) {
        let (sub, name) = (HSTRING::from("Software\\StudioNine\\Plume"), HSTRING::from(name));
        let data: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: the data is a local buffer and its true size in bytes is given.
        let _ = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &sub, &name, REG_SZ.0, Some(data.as_ptr().cast()), (data.len() * 2) as u32) };
    }

    pub fn machine_guid() -> Option<String> {
        get(HKEY_LOCAL_MACHINE, "SOFTWARE\\Microsoft\\Cryptography", "MachineGuid", true)
    }
}

#[cfg(not(windows))]
mod reg {
    pub fn read(_: &str) -> Option<String> {
        None
    }
    pub fn write(_: &str, _: &str) {}
    pub fn machine_guid() -> Option<String> {
        None
    }
}

fn now() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64())
}

/// This PC, as the launcher names it: SHA-256 of the machine id, so the raw id never leaves the PC.
fn device_id() -> String {
    static ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    ID.get_or_init(|| {
        let guid = reg::machine_guid().filter(|g| !g.trim().is_empty()).unwrap_or_else(|| {
            reg::read("DeviceFallback").unwrap_or_else(|| {
                let made = random_text(16);
                reg::write("DeviceFallback", &made);
                made
            })
        });
        Sha256::digest(format!("studionine:{guid}").as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
    })
    .clone()
}

fn device_name() -> String {
    std::env::var("COMPUTERNAME").ok().filter(|n| !n.is_empty()).unwrap_or_else(|| "a PC".into())
}

#[cfg(windows)]
pub fn random_bytes(out: &mut [u8]) -> bool {
    #[link(name = "advapi32")]
    extern "system" {
        // RtlGenRandom
        fn SystemFunction036(buffer: *mut u8, length: u32) -> u8;
    }
    // SAFETY: the buffer is local and its true length is given.
    unsafe { SystemFunction036(out.as_mut_ptr(), out.len() as u32) != 0 }
}

#[cfg(not(windows))]
pub fn random_bytes(_: &mut [u8]) -> bool {
    false
}

fn random_text(bytes: usize) -> String {
    let mut buffer = vec![0u8; bytes];
    if !random_bytes(&mut buffer) {
        // No system source: mix what changes from run to run. The server checks a signature, not this.
        let seed = format!("{:?}{}{:p}", std::time::SystemTime::now(), std::process::id(), &buffer);
        buffer = Sha256::digest(seed.as_bytes()).iter().copied().cycle().take(bytes).collect();
    }
    URL_SAFE_NO_PAD.encode(buffer)
}

fn seen_file() -> PathBuf {
    folder().join(".seen")
}

/// The latest time this PC has shown any studio nine app (file and registry; the later wins).
fn latest_seen() -> f64 {
    let in_file = number(std::fs::read_to_string(seen_file()).ok()).unwrap_or(0.0);
    in_file.max(number(reg::read("Seen")).unwrap_or(0.0))
}

/// Records now (if later than anything seen) and says whether the clock is behind what was seen before.
fn note_clock() -> bool {
    let t = now();
    let seen = latest_seen();
    if t > seen {
        let _ = write_atomic(&seen_file(), &t.to_string());
        reg::write("Seen", &t.to_string());
    }
    t < seen - SLACK
}

fn clock_turned_back() -> bool {
    now() < latest_seen() - SLACK
}

fn trial_file() -> PathBuf {
    folder().join(format!(".trial-{APP}"))
}

fn ticket_file() -> PathBuf {
    folder().join(format!(".trial-{APP}.ticket"))
}

fn ticket() -> Option<Ticket> {
    let public = public_key()?;
    let text = std::fs::read_to_string(ticket_file()).ok().or_else(|| reg::read("Ticket"))?;
    ticket_verify(&public, text.trim(), APP, &device_id(), None)
}

fn confirmed() -> bool {
    ticket().is_some()
}

fn trial_start(now: f64) -> f64 {
    earliest(&[number(std::fs::read_to_string(trial_file()).ok()), number(reg::read("TrialStart")), ticket().map(|t| t.start)], now)
}

fn record_start(start: f64) {
    if number(std::fs::read_to_string(trial_file()).ok()) != Some(start) {
        let _ = write_atomic(&trial_file(), &start.to_string());
    }
    if number(reg::read("TrialStart")) != Some(start) {
        reg::write("TrialStart", &start.to_string());
    }
}

fn trial_remaining() -> f64 {
    let first = trial_start(now());
    record_start(first);
    trial_left(first, latest_seen(), now())
}

/// Keeps a genuine ticket from the server: its start counts if earlier, and its server time shows a clock turned back.
fn accept_ticket(t: &Ticket) {
    let _ = write_atomic(&ticket_file(), &t.text);
    reg::write("Ticket", &t.text);
    let seen = latest_seen();
    if t.server_now > seen {
        let _ = write_atomic(&seen_file(), &t.server_now.to_string());
        reg::write("Seen", &t.server_now.to_string());
    }
    record_start(trial_start(now()).min(t.start));
}

// ---------------------------------------------------------------------------------------------------------------------
// the server

#[derive(Debug, PartialEq)]
enum Answer {
    Pass(String, Option<String>),
    NeedEmail,
    Moved,
    TooManyMoves(String),
    Unknown,
    Refunded,
    Unreachable,
}

fn post(path: &str, body: &Value) -> Option<(u16, Value)> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(15))).http_status_as_error(false).https_only(true).max_redirects(0).build().into();
    let mut response = agent.post(format!("{API_URL}/{path}")).send_json(body).ok()?;
    let status = response.status().as_u16();
    let text = response.body_mut().read_to_string().ok()?;
    Some((status, serde_json::from_str(&text).unwrap_or(Value::Null)))
}

fn answer(result: Option<(u16, Value)>) -> Answer {
    let Some((code, json)) = result else { return Answer::Unreachable };
    match code {
        200 => json["lease"].as_str().map_or(Answer::Unreachable, |lease| Answer::Pass(lease.to_string(), json["email"].as_str().map(str::to_string))),
        403 => Answer::NeedEmail,
        404 => Answer::Unknown,
        409 => Answer::Moved,
        410 => Answer::Refunded,
        429 => Answer::TooManyMoves(json["error"].as_str().unwrap_or("This key has moved too often. Contact studio nine.").to_string()),
        _ => Answer::Unreachable,
    }
}

/// Makes this PC the one the key works on (moving it off any other PC) and gets its pass. Needs the buyer's email.
fn server_activate(key: &str, email: &str) -> Answer {
    answer(post("license/activate", &json!({"key": key, "email": email, "deviceId": device_id(), "deviceName": device_name()})))
}

/// A fresh pass for a key already active on this PC.
fn server_renew(key: &str) -> Answer {
    answer(post("license/lease", &json!({"key": key, "deviceId": device_id()})))
}

/// The server's signed word on when this PC's trial started. None offline, or when the answer is not genuine.
fn server_trial_ticket() -> Option<Ticket> {
    let public = public_key()?;
    let nonce = random_text(24);
    let (code, json) = post("trial", &json!({"app": APP, "deviceId": device_id(), "nonce": nonce}))?;
    if code != 200 {
        return None;
    }
    ticket_verify(&public, json["ticket"].as_str()?, APP, &device_id(), Some(&nonce))
}

// ---------------------------------------------------------------------------------------------------------------------
// the Microsoft Store copy

#[cfg(windows)]
fn package_family() -> Option<String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFamilyName(length: *mut u32, name: *mut u16) -> i32;
    }
    static FAMILY: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    FAMILY
        .get_or_init(|| {
            let mut name = [0u16; 128];
            let mut length = name.len() as u32;
            // SAFETY: the buffer is local and its true length is given.
            let done = unsafe { GetCurrentPackageFamilyName(&mut length, name.as_mut_ptr()) };
            (done == 0 && length > 1).then(|| String::from_utf16_lossy(&name[..length as usize - 1]))
        })
        .clone()
}

#[cfg(not(windows))]
fn package_family() -> Option<String> {
    None
}

/// What the Microsoft Store last said about this copy. Nothing until it has been asked.
static STORE: Mutex<Option<Standing>> = Mutex::new(None);

/// Asks the Microsoft Store about this copy. None whenever the answer is unclear (no network, a copy put on by hand): only
/// a trial the Store says has ended ever counts against the copy.
#[cfg(windows)]
fn store_standing() -> Option<Standing> {
    use windows::Services::Store::StoreContext;
    let license = StoreContext::GetDefault().ok()?.GetAppLicenseAsync().ok()?.get().ok()?;
    let (active, trial) = (license.IsActive().ok()?, license.IsTrial().ok()?);
    if trial {
        let left = license.TrialTimeRemaining().ok()?.Duration / 10_000_000;
        return if !active || left <= 0 { Some(Standing::Expired) } else { Some(Standing::Trial(left as f64)) };
    }
    active.then_some(Standing::Licensed(None))
}

#[cfg(not(windows))]
fn store_standing() -> Option<Standing> {
    None
}

// ---------------------------------------------------------------------------------------------------------------------
// where things stand

#[derive(Clone, Debug, PartialEq)]
enum Standing {
    /// Nothing is sold from this copy.
    Open,
    /// A key with a good pass (None: the Store's licence).
    Licensed(Option<Key>),
    /// Being tried, with this many seconds to go.
    Trial(f64),
    Expired,
}

#[derive(Default)]
struct Inner {
    /// Why a key on this PC is not unlocking the app (needs its email, moved, refunded, offline too long...).
    notice: Option<String>,
    /// The trial is waiting for the server to confirm it.
    waiting: bool,
    last_key_check: f64,
    started: bool,
    last_sent: Option<String>,
}

static INNER: Mutex<Inner> = Mutex::new(Inner { notice: None, waiting: false, last_key_check: 0.0, started: false, last_sent: None });

/// Whether anything is being sold from this copy.
fn selling() -> bool {
    public_key().is_some_and(|k| VerifyingKey::from_bytes(&k).is_ok()) && !STORE_URL.is_empty() && !API_URL.is_empty()
}

/// The pure part of `standing`: what the facts say. `waiting` is true while the trial needs the server's confirmation.
fn judge(pass_key: Option<Key>, has_keys: bool, left: f64, needs_server: bool) -> (Standing, bool) {
    if let Some(key) = pass_key {
        return (Standing::Licensed(Some(key)), false);
    }
    let waiting = left > 0.0 && !has_keys && needs_server;
    (if left > 0.0 && !waiting { Standing::Trial(left) } else { Standing::Expired }, waiting)
}

fn standing() -> Standing {
    if package_family().is_some() {
        return STORE.lock().unwrap().clone().unwrap_or(Standing::Open);
    }
    if !selling() {
        return Standing::Open;
    }
    let Some(public) = public_key() else { return Standing::Open };
    let dir = folder();
    let keys: Vec<Key> = stored_keys(&dir, &public).into_iter().filter(|k| k.covers(APP)).collect();
    let passes = read_passes(&dir);
    let (t, back, device) = (now(), clock_turned_back(), device_id());
    let licensed = keys.iter().find(|k| passes.get(&k.text).is_some_and(|p| pass_valid(&public, &p.lease, k, &device, t, back).is_some())).cloned();
    let mut inner = INNER.lock().unwrap();
    if licensed.is_some() {
        inner.notice = None;
        inner.waiting = false;
        return Standing::Licensed(licensed);
    }
    if !keys.is_empty() && inner.notice.is_none() {
        inner.notice = Some(
            if back { "Your PC's clock is behind. Set the correct time to use your licence.".into() } else { "Connect to the internet once so studio nine can confirm your licence on this PC.".to_string() },
        );
    }
    let left = trial_remaining();
    let (state, waiting) = judge(None, !keys.is_empty(), left, !confirmed());
    if waiting {
        inner.notice = Some(format!("Connect to the internet once to start your free trial of {NAME}."));
    } else if inner.waiting && keys.is_empty() {
        inner.notice = None;
    }
    inner.waiting = waiting;
    state
}

fn price() -> &'static str {
    #[cfg(windows)]
    {
        use windows::Win32::Globalization::GetUserDefaultLocaleName;
        let mut name = [0u16; 85];
        // SAFETY: the buffer is local and its length is given.
        let length = unsafe { GetUserDefaultLocaleName(&mut name) };
        if length > 1 {
            let locale = String::from_utf16_lossy(&name[..length as usize - 1]);
            if locale.rsplit('-').next().is_some_and(|region| region.eq_ignore_ascii_case("US")) {
                return "$2.99";
            }
        }
        "CA$3.99"
    }
    #[cfg(not(windows))]
    {
        "CA$3.99"
    }
}

/// d•••@gmail.com: enough to recognise the email without showing it whole.
fn masked_email(email: &str) -> String {
    match (email.find('@'), email.chars().next()) {
        (Some(at), Some(first)) => format!("{first}•••{}", &email[at..]),
        _ => email.to_string(),
    }
}

/// The key shown on a Licence page: its scope and last four characters, never the whole key.
fn masked_key(key: &Key) -> String {
    let body = key.text.rfind('.').map_or(key.text.as_str(), |dot| &key.text[..dot]);
    let tail: String = body.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
    format!("SN9-{}-••••{tail}", key.scope)
}

fn view(standing: &Standing, notice: Option<&str>, waiting: bool) -> Value {
    let mut out = Map::new();
    let price = price();
    match standing {
        Standing::Open => {
            out.insert("state".into(), json!("licensed"));
            out.insert("free".into(), json!(true));
            out.insert("menuTitle".into(), json!("Licensed"));
        }
        Standing::Licensed(key) => {
            out.insert("state".into(), json!("licensed"));
            let owner = key.as_ref().and_then(|k| read_passes(&folder()).get(&k.text).and_then(|p| p.email.clone())).map(|e| format!(" Licensed to {} on this PC.", masked_email(&e))).unwrap_or_default();
            let (detail, menu) = match key {
                Some(k) => {
                    out.insert("key".into(), json!(masked_key(k)));
                    (
                        (if k.scope == "all" { format!("Unlocked by your studio nine key, which covers every app.{owner}") } else { format!("Unlocked by your studio nine key for {NAME}.{owner}") }),
                        "Licensed · studio nine",
                    )
                }
                None => ("Unlocked by the Microsoft Store.".to_string(), "Licensed · Microsoft Store"),
            };
            out.insert("message".into(), json!(detail));
            out.insert("menuTitle".into(), json!(menu));
        }
        Standing::Trial(left) => {
            out.insert("state".into(), json!(if waiting { "unlicensed" } else { "trial" }));
            out.insert("daysLeft".into(), json!((left / 86_400.0).ceil() as i64));
            out.insert("message".into(), json!(notice.map_or_else(|| format!("Then {price} once to keep using {NAME}. No subscription."), str::to_string)));
            out.insert("menuTitle".into(), json!(format!("Free trial · {} left · Buy {NAME}…", describe(*left))));
        }
        Standing::Expired if waiting => {
            out.insert("state".into(), json!("unlicensed"));
            out.insert("message".into(), json!(notice.unwrap_or_default()));
            out.insert("menuTitle".into(), json!("Free trial · waiting to connect"));
        }
        Standing::Expired => {
            out.insert("state".into(), json!("expired"));
            out.insert("message".into(), json!(notice.map_or_else(|| format!("Buy once for {price}, then everything comes back."), str::to_string)));
            out.insert("menuTitle".into(), json!("Free trial over · Enter Licence Key…"));
        }
    }
    Value::Object(out)
}

/// The LicenseState now.
pub fn current() -> Value {
    let state = standing();
    let (notice, waiting) = {
        let inner = INNER.lock().unwrap();
        (inner.notice.clone(), inner.waiting)
    };
    view(&state, notice.as_deref(), waiting)
}

/// Whether the app is locked: the trial is over (or cannot start yet) and no licence unlocks it.
pub fn locked() -> bool {
    matches!(standing(), Standing::Expired)
}

fn send(app: &AppHandle, value: &Value) {
    INNER.lock().unwrap().last_sent = Some(value.to_string());
    let _ = app.emit("license://changed", value);
}

/// Looks again and tells the pages when the answer changed.
fn refresh(app: &AppHandle) -> Value {
    let value = current();
    if INNER.lock().unwrap().last_sent.as_deref() != Some(value.to_string().as_str()) {
        send(app, &value);
    }
    value
}

/// Asks the server about this app's keys (and the trial), as `syncWithServer` does in the Mac app: renews each key's device
/// pass and takes off keys that moved to another PC or were refunded.
fn sync_with_server(force: bool) {
    if package_family().is_some() || !selling() {
        return;
    }
    let Some(public) = public_key() else { return };
    let dir = folder();
    let keys: Vec<Key> = stored_keys(&dir, &public).into_iter().filter(|k| k.covers(APP)).collect();
    let t = now();
    let passes = read_passes(&dir);
    let device = device_id();
    let due = keys.iter().any(|k| passes.get(&k.text).and_then(|p| pass_valid(&public, &p.lease, k, &device, t, false)).unwrap_or(0.0) - t < 3.0 * 86_400.0);
    if keys.is_empty() && (force || !confirmed()) {
        if let Some(ticket) = server_trial_ticket() {
            accept_ticket(&ticket);
        }
    }
    let last = INNER.lock().unwrap().last_key_check;
    if keys.is_empty() || !(force || due || t - last > 3600.0) {
        return;
    }
    INNER.lock().unwrap().last_key_check = t;
    let mut reason: Option<String> = None;
    for key in &keys {
        match server_renew(&key.text) {
            Answer::Pass(lease, email) => save_pass(&dir, &lease, email.as_deref(), &key.text),
            Answer::Moved => {
                remove_key(&dir, &key.text);
                reason = Some("Your licence key is now active on another PC, so it was removed from this one.".into());
            }
            Answer::Refunded => {
                remove_key(&dir, &key.text);
                reason = Some(format!("Your licence key was refunded, so it no longer unlocks {NAME}."));
            }
            Answer::Unknown => {
                remove_key(&dir, &key.text);
                reason = Some("Your licence key is not recognised, so it was removed.".into());
            }
            Answer::NeedEmail => reason = Some("Enter the email address your key was bought with to activate it on this PC.".into()),
            Answer::TooManyMoves(message) => reason = Some(message),
            Answer::Unreachable => {}
        }
    }
    INNER.lock().unwrap().notice = reason;
}

/// Starts the watcher once: asks the server at launch, then looks every ten minutes (the launcher may have added a key) and
/// right when the trial ends, and sends `license://changed` when the answer changes. Called by every command; R1 may also
/// call it from the app's setup.
pub fn start(app: &AppHandle) {
    {
        let mut inner = INNER.lock().unwrap();
        if inner.started {
            return;
        }
        inner.started = true;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        note_clock();
        if let Some(family) = package_family() {
            let _ = family;
            loop {
                *STORE.lock().unwrap() = store_standing();
                refresh(&app);
                std::thread::sleep(LOOK);
            }
        }
        let mut force = true;
        loop {
            refresh(&app);
            sync_with_server(force);
            force = false;
            refresh(&app);
            note_clock();
            let wait = match standing() {
                Standing::Trial(left) => Duration::from_secs_f64((left + 1.0).min(LOOK.as_secs_f64())),
                _ => LOOK,
            };
            std::thread::sleep(wait);
        }
    });
}

// ---------------------------------------------------------------------------------------------------------------------
// commands

#[tauri::command(async)]
pub fn license_state(app: AppHandle) -> Value {
    start(&app);
    current()
}

/// The key and the email it was bought with. `email` may be left out when the key was already activated on this PC (by the
/// launcher), or typed after the key in the same text ("SN9-… you@example.com").
#[tauri::command(async)]
pub fn license_activate(app: AppHandle, key: String, email: Option<String>) -> Result<Value, String> {
    start(&app);
    if key.len() > 600 {
        return Err("That is not a valid studio nine licence key.".into());
    }
    let (text, typed_email) = split_key_and_email(&key);
    let email = email.map(|e| e.trim().to_string()).filter(|e| !e.is_empty()).or(typed_email);
    let k = verify(&text).ok_or("That is not a valid studio nine licence key.")?;
    if !k.covers(APP) {
        return Err(format!("This key unlocks {}, not {NAME}.", k.scope));
    }
    if package_family().is_some() {
        return Err("This copy of Plume is bought in the Microsoft Store.".into());
    }
    let dir = folder();
    let result = match &email {
        Some(email) => {
            if !(email.contains('@') && email.contains('.')) {
                return Err("Enter the email address this key was bought with.".into());
            }
            server_activate(&k.text, email)
        }
        None => server_renew(&k.text),
    };
    match result {
        Answer::Pass(lease, owner) => {
            save_key(&dir, &k).map_err(|e| format!("Could not save the key: {e}"))?;
            save_pass(&dir, &lease, owner.as_deref().or(email.as_deref()), &k.text);
        }
        Answer::NeedEmail | Answer::Unknown if email.is_none() => {
            return Err("Enter the email address this key was bought with: paste it after the key, or in the Email box.".into())
        }
        Answer::NeedEmail => return Err("That email doesn't match this key. Use the email address you bought it with.".into()),
        Answer::TooManyMoves(message) => return Err(message),
        Answer::Unknown => return Err("This key is not recognised. Check it, or contact studio nine.".into()),
        Answer::Refunded => return Err(format!("This key was refunded, so it no longer unlocks {NAME}.")),
        Answer::Moved | Answer::Unreachable => return Err("Connect to the internet to activate your key, then try again.".into()),
    }
    INNER.lock().unwrap().notice = None;
    let value = refresh(&app);
    if value["state"] != "licensed" {
        return Err(value["message"].as_str().filter(|m| !m.is_empty()).unwrap_or("Could not activate the key. Try again.").to_string());
    }
    Ok(value)
}

/// "SN9-AAA… you@x.com" or "you@x.com SN9-AAA…" -> (key text, email).
fn split_key_and_email(input: &str) -> (String, Option<String>) {
    let mut email = None;
    let mut key = String::new();
    for part in input.split_whitespace() {
        if part.contains('@') && !part.starts_with("SN9-") {
            email = Some(part.trim_matches(|c: char| c == '<' || c == '>' || c == ',' || c == ';').to_string());
        } else {
            key.push_str(part);
        }
    }
    (key, email)
}

/// Takes this app's key(s) off this PC.
#[tauri::command(async)]
pub fn license_deactivate(app: AppHandle) -> Result<Value, String> {
    start(&app);
    let (Some(public), dir) = (public_key(), folder()) else { return Ok(current()) };
    for key in stored_keys(&dir, &public).into_iter().filter(|k| k.covers(APP)) {
        remove_key(&dir, &key.text);
    }
    INNER.lock().unwrap().notice = None;
    Ok(refresh(&app))
}

/// Opens the shop page for Plume (the Store page for a Store copy).
#[tauri::command(async)]
pub fn license_buy(app: AppHandle) -> Result<(), String> {
    start(&app);
    let target = match package_family() {
        Some(family) => format!("ms-windows-store://pdp/?PFN={family}"),
        None => buy_url(),
    };
    open::that(target).map_err(|e| format!("Could not open the shop: {e}"))
}

fn buy_url() -> String {
    format!("{STORE_URL}/buy.html?app={APP}")
}

// ---------------------------------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    const DAY: f64 = 86_400.0;
    const START: f64 = 1_800_000_000.0;

    fn shop() -> SigningKey {
        SigningKey::from_bytes(&[7u8; 32])
    }

    fn public() -> [u8; 32] {
        shop().verifying_key().to_bytes()
    }

    fn sign(text: &str) -> String {
        URL_SAFE_NO_PAD.encode(shop().sign(text.as_bytes()).to_bytes())
    }

    fn key_text(scope: &str, id: &str) -> String {
        format!("SN9-{scope}-{id}.{}", sign(&format!("studionine-license:{scope}-{id}")))
    }

    fn lease(key: &Key, device: &str, iat: f64, exp: f64) -> String {
        let payload = URL_SAFE_NO_PAD.encode(json!({"v": 1, "k": key.body, "s": key.scope, "d": device, "e": "x", "iat": iat, "exp": exp}).to_string());
        format!("{payload}.{}", sign(&format!("studionine-lease:{payload}")))
    }

    fn ticket_text(app: &str, device: &str, start_ms: f64, server_ms: f64, nonce: &str) -> String {
        let payload = URL_SAFE_NO_PAD.encode(json!({"v": 1, "a": app, "d": device, "s": start_ms, "t": server_ms, "n": nonce}).to_string());
        format!("{payload}.{}", sign(&format!("studionine-trial:{payload}")))
    }

    #[test]
    fn the_shipped_public_key_is_well_formed() {
        let key = public_key().expect("32 bytes");
        assert!(VerifyingKey::from_bytes(&key).is_ok());
        // the same bytes as the Mac app unmasks to
        assert_eq!(key[0], 0x03 ^ 0x72);
        assert_eq!(key[31], 0x55 ^ 0x66);
        assert!(selling());
    }

    #[test]
    fn a_key_is_good_only_if_the_server_signed_it() {
        let good = key_text("plume", "ABCDEF123456");
        let k = verify_with(&public(), &good).unwrap();
        assert_eq!((k.scope.as_str(), k.body.as_str()), ("plume", "plume-ABCDEF123456"));
        assert!(k.covers("plume") && !k.covers("panes"));
        assert!(verify_with(&public(), &key_text("all", "ZZZZ99998888")).unwrap().covers("anything"));
        // pasted from an email: spaces and line breaks
        let wrapped = format!("  {}\n{}\r\n", &good[..20], &good[20..]);
        assert_eq!(verify_with(&public(), &wrapped).unwrap().text, good);
        // another id, another signer, bad shapes
        assert!(verify_with(&public(), &good.replace("ABCDEF", "XBCDEF")).is_none());
        let other = SigningKey::from_bytes(&[8u8; 32]);
        let forged = format!("SN9-plume-ABCDEF123456.{}", URL_SAFE_NO_PAD.encode(other.sign(b"studionine-license:plume-ABCDEF123456").to_bytes()));
        assert!(verify_with(&public(), &forged).is_none());
        for bad in ["", "SN9-", "plume-ABCDEF123456.x", "SN9-plume-ABCDEF123456", "SN9-plume-abcdef123456.x", "SN9-Plume-ABCDEF123456.x", "SN9-p-ABCDEF123456.x", "SN9-plume-ABCDEF12345.x", "SN9-1plume-ABCDEF123456.x"] {
            assert!(verify_with(&public(), bad).is_none(), "{bad}");
        }
        // the real server's key does not accept a key made by this test's signer
        assert!(verify(&good).is_none());
    }

    #[test]
    fn a_pass_must_be_genuine_for_this_pc_this_key_and_this_time() {
        let key = verify_with(&public(), &key_text("plume", "ABCDEF123456")).unwrap();
        let ok = lease(&key, "dev1", START - 10.0, START + 7.0 * DAY);
        assert_eq!(pass_valid(&public(), &ok, &key, "dev1", START, false), Some(START + 7.0 * DAY));
        // another PC, expired, not yet issued (an hour of slack), clock turned back, another key
        assert!(pass_valid(&public(), &ok, &key, "dev2", START, false).is_none());
        assert!(pass_valid(&public(), &ok, &key, "dev1", START + 8.0 * DAY, false).is_none());
        assert!(pass_valid(&public(), &ok, &key, "dev1", START - 3611.0, false).is_none());
        assert!(pass_valid(&public(), &ok, &key, "dev1", START - 3000.0, false).is_some());
        assert!(pass_valid(&public(), &ok, &key, "dev1", START, true).is_none());
        let other = verify_with(&public(), &key_text("plume", "ZZZZZZ999999")).unwrap();
        assert!(pass_valid(&public(), &ok, &other, "dev1", START, false).is_none());
        // a changed payload no longer matches its signature
        let (payload, sig) = ok.split_once('.').unwrap();
        let tampered = URL_SAFE_NO_PAD.encode(json!({"v": 1, "k": key.body, "s": key.scope, "d": "dev1", "e": "x", "iat": START, "exp": START + 700.0 * DAY}).to_string());
        assert_ne!(payload, tampered);
        assert!(pass_valid(&public(), &format!("{tampered}.{sig}"), &key, "dev1", START, false).is_none());
    }

    #[test]
    fn a_trial_ticket_must_be_for_this_app_pc_and_request() {
        let text = ticket_text("plume", "dev1", START * 1000.0, (START + 5.0) * 1000.0, "nonce1");
        let t = ticket_verify(&public(), &text, "plume", "dev1", Some("nonce1")).unwrap();
        assert_eq!((t.start, t.server_now), (START, START + 5.0));
        assert!(ticket_verify(&public(), &text, "plume", "dev1", None).is_some());
        assert!(ticket_verify(&public(), &text, "plume", "dev1", Some("other")).is_none());
        assert!(ticket_verify(&public(), &text, "panes", "dev1", None).is_none());
        assert!(ticket_verify(&public(), &text, "plume", "dev2", None).is_none());
        // a start in the future of the server's own time is nonsense
        let bad = ticket_text("plume", "dev1", (START + 9.0) * 1000.0, START * 1000.0, "n");
        assert!(ticket_verify(&public(), &bad, "plume", "dev1", None).is_none());
        assert!(ticket_verify(&public(), "junk", "plume", "dev1", None).is_none());
    }

    #[test]
    fn trial_arithmetic() {
        assert_eq!(TRIAL_LENGTH, 7.0 * DAY);
        // the earliest start anywhere counts; none means now
        assert_eq!(earliest(&[None, None, None], START), START);
        assert_eq!(earliest(&[Some(START - DAY), None, Some(START - 3.0 * DAY)], START), START - 3.0 * DAY);
        assert_eq!(earliest(&[Some(0.0), Some(-5.0)], START), START);
        // 7 days from the start; the clock turned back gains nothing
        assert_eq!(trial_left(START, START, START), 7.0 * DAY);
        assert_eq!(trial_left(START, START + 2.0 * DAY, START + 2.0 * DAY), 5.0 * DAY);
        assert_eq!(trial_left(START, START + 4.0 * DAY, START + DAY), 3.0 * DAY);
        assert_eq!(trial_left(START, START + 7.0 * DAY, START + 7.0 * DAY), 0.0);
        assert_eq!(trial_left(START, START + 30.0 * DAY, START), 0.0);
        // the words for the menu
        assert_eq!(describe(6.5 * DAY), "6 days");
        assert_eq!(describe(DAY), "1 day");
        assert_eq!(describe(5.0 * 3600.0 + 59.0), "5 h");
        assert_eq!(describe(12.0 * 60.0), "12 min");
        assert_eq!(describe(5.0), "1 min");
    }

    #[test]
    fn what_the_facts_say() {
        let key = verify_with(&public(), &key_text("plume", "ABCDEF123456")).unwrap();
        assert_eq!(judge(Some(key.clone()), true, 0.0, true), (Standing::Licensed(Some(key)), false));
        // a trial that the server has confirmed runs; one it has not waits (and is locked until it connects)
        assert_eq!(judge(None, false, 3.0 * DAY, false), (Standing::Trial(3.0 * DAY), false));
        assert_eq!(judge(None, false, 3.0 * DAY, true), (Standing::Expired, true));
        assert_eq!(judge(None, false, 0.0, false), (Standing::Expired, false));
        assert_eq!(judge(None, false, 0.0, true), (Standing::Expired, false));
        // a key with no good pass does not wait for the trial's confirmation: the trial that is left runs
        assert_eq!(judge(None, true, 2.0 * DAY, true), (Standing::Trial(2.0 * DAY), false));
    }

    #[test]
    fn the_state_the_pages_see() {
        let open = view(&Standing::Open, None, false);
        assert_eq!(open, json!({"state": "licensed", "free": true, "menuTitle": "Licensed"}));
        let trial = view(&Standing::Trial(6.5 * DAY), None, false);
        assert_eq!(trial["state"], "trial");
        assert_eq!(trial["daysLeft"], 7);
        assert_eq!(trial["menuTitle"], "Free trial · 6 days left · Buy Plume…");
        assert!(trial["message"].as_str().unwrap().starts_with("Then "));
        let expired = view(&Standing::Expired, Some("Connect to the internet"), false);
        assert_eq!((expired["state"].as_str(), expired["message"].as_str()), (Some("expired"), Some("Connect to the internet")));
        assert_eq!(expired["menuTitle"], "Free trial over · Enter Licence Key…");
        let waiting = view(&Standing::Expired, Some("Connect to the internet once to start your free trial of Plume."), true);
        assert_eq!(waiting["state"], "unlicensed");
        let key = verify_with(&public(), &key_text("plume", "ABCDEF123456")).unwrap();
        let licensed = view(&Standing::Licensed(Some(key.clone())), None, false);
        assert_eq!(licensed["state"], "licensed");
        assert_eq!(licensed["key"], "SN9-plume-••••3456");
        assert_eq!(licensed["menuTitle"], "Licensed · studio nine");
        assert!(licensed.get("free").is_none());
        assert_eq!(masked_email("sam@gmail.com"), "s•••@gmail.com");
        assert_eq!(masked_key(&Key { scope: "all".into(), text: "SN9-all-ZZZZZZ999999.abc".into(), body: "all-ZZZZZZ999999".into() }), "SN9-all-••••9999");
    }

    #[test]
    fn keys_are_kept_in_the_shared_file_once_and_removed_with_their_pass() {
        let dir = std::env::temp_dir().join(format!("plume-license-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let a = verify_with(&public(), &key_text("plume", "ABCDEF123456")).unwrap();
        let b = verify_with(&public(), &key_text("all", "ZZZZZZ999999")).unwrap();
        assert!(stored_keys(&dir, &public()).is_empty());
        save_key(&dir, &a).unwrap();
        save_key(&dir, &a).unwrap();
        save_key(&dir, &b).unwrap();
        assert_eq!(stored_keys(&dir, &public()), vec![a.clone(), b.clone()]);
        // a line that is not a valid key is ignored
        let file = dir.join("license-keys");
        std::fs::write(&file, format!("{}\nnot a key\nSN9-plume-AAAAAAAAAAAA.bad\n", a.text)).unwrap();
        assert_eq!(stored_keys(&dir, &public()), vec![a.clone()]);
        save_pass(&dir, "lease-a", Some("a@b.c"), &a.text);
        save_pass(&dir, "lease-a2", None, &a.text);
        assert_eq!(read_passes(&dir)[&a.text].email.as_deref(), Some("a@b.c"));
        assert_eq!(read_passes(&dir)[&a.text].lease, "lease-a2");
        remove_key(&dir, &a.text);
        assert!(read_passes(&dir).is_empty());
        assert!(!std::fs::read_to_string(&file).unwrap().contains("SN9-plume-ABCDEF123456"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_key_can_come_with_its_email() {
        assert_eq!(split_key_and_email("SN9-plume-ABCDEF123456.sig me@example.com"), ("SN9-plume-ABCDEF123456.sig".to_string(), Some("me@example.com".to_string())));
        assert_eq!(split_key_and_email("<me@example.com>  SN9-all-A.b\nc"), ("SN9-all-A.bc".to_string(), Some("me@example.com".to_string())));
        assert_eq!(split_key_and_email("SN9-plume-ABCDEF123456.sig"), ("SN9-plume-ABCDEF123456.sig".to_string(), None));
    }

    #[test]
    fn answers_of_the_server() {
        assert_eq!(answer(None), Answer::Unreachable);
        assert_eq!(answer(Some((200, json!({"lease": "L", "email": "e@x.y"})))), Answer::Pass("L".into(), Some("e@x.y".into())));
        assert_eq!(answer(Some((200, json!({})))), Answer::Unreachable);
        assert_eq!(answer(Some((403, Value::Null))), Answer::NeedEmail);
        assert_eq!(answer(Some((404, Value::Null))), Answer::Unknown);
        assert_eq!(answer(Some((409, Value::Null))), Answer::Moved);
        assert_eq!(answer(Some((410, Value::Null))), Answer::Refunded);
        assert_eq!(answer(Some((429, json!({"error": "slow down"})))), Answer::TooManyMoves("slow down".into()));
        assert_eq!(answer(Some((500, Value::Null))), Answer::Unreachable);
        assert_eq!(buy_url(), "https://getstudionine.com/buy.html?app=plume");
    }

    #[test]
    fn the_device_id_is_a_hash_and_does_not_change() {
        let id = device_id();
        assert_eq!(id.len(), 64);
        assert!(id.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(id, device_id());
        assert_eq!(random_text(24).len(), 32);
        assert_ne!(random_text(24), random_text(24));
    }
}
