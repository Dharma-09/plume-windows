//! iCalendar (ICS) feeds: download, cache on disk, parse VEVENTs and expand repeats into the `CalEvent` shape of
//! `src/core/types.ts`. OWNER: R2. Adapted from D:\Code\twodots\src-tauri\src\feeds.rs.
//!
//! Handles DTSTART/DTEND with TZID (IANA and Outlook's Windows names), VALUE=DATE (all-day), DURATION, RRULE (through the
//! `rrule` crate), EXDATE, RDATE, RECURRENCE-ID overrides, STATUS:CANCELLED, SUMMARY/LOCATION/DESCRIPTION/URL,
//! ATTENDEE/ORGANIZER and VALARM triggers. Event ids are `<source id>:<uid>:<start in ms>`.

use chrono::{DateTime, Duration as Span, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use rrule::RRuleSet;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A calendar with years of history is a few megabytes.
const LARGEST: u64 = 24 * 1024 * 1024;
const MOST_ENTRIES: usize = 40_000;
const MOST_SHOWN: usize = 6000;
/// A download is reused this long, so paging through months does not fetch the feed each time.
const FRESH: Duration = Duration::from_secs(300);

/// A moment as a calendar writes it: a clock reading and where it was read. No zone means this computer's.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stamp {
    pub wall: NaiveDateTime,
    pub zone: Option<Tz>,
    pub day: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Person {
    pub name: String,
    pub email: String,
    pub status: String,
}

#[derive(Debug, Default)]
pub struct Entry {
    pub uid: String,
    pub title: String,
    pub place: String,
    pub notes: String,
    pub url: String,
    pub join: Option<String>,
    pub start: Option<Stamp>,
    pub end: Option<Stamp>,
    pub lasts: Option<Span>,
    pub rule: Option<String>,
    pub extra: Vec<Stamp>,
    pub skipped: Vec<Stamp>,
    /// Which repeat of another entry this one stands in for.
    pub replaces: Option<Stamp>,
    pub cancelled: bool,
    /// TRANSP:TRANSPARENT: shown on the calendar but does not make the person busy.
    pub free: bool,
    pub organizer: Option<Person>,
    pub attendees: Vec<Person>,
    /// Minutes before the start.
    pub alerts: Vec<i64>,
}

#[derive(Debug, Default)]
pub struct Calendar {
    pub name: String,
    pub entries: Vec<Entry>,
}

/// One occurrence of an entry inside the window.
pub struct Occurrence<'a> {
    pub entry: &'a Entry,
    pub start: i64,
    pub end: i64,
    pub all_day: bool,
}

/// Outlook names time zones its own way.
const WINDOWS_ZONES: &[(&str, Tz)] = &[
    ("Dateline Standard Time", Tz::Etc__GMTPlus12),
    ("Hawaiian Standard Time", Tz::Pacific__Honolulu),
    ("Alaskan Standard Time", Tz::America__Anchorage),
    ("Pacific Standard Time", Tz::America__Los_Angeles),
    ("US Mountain Standard Time", Tz::America__Phoenix),
    ("Mountain Standard Time", Tz::America__Denver),
    ("Central Standard Time", Tz::America__Chicago),
    ("Central America Standard Time", Tz::America__Guatemala),
    ("Canada Central Standard Time", Tz::America__Regina),
    ("Eastern Standard Time", Tz::America__New_York),
    ("SA Pacific Standard Time", Tz::America__Bogota),
    ("Atlantic Standard Time", Tz::America__Halifax),
    ("Newfoundland Standard Time", Tz::America__St_Johns),
    ("E. South America Standard Time", Tz::America__Sao_Paulo),
    ("Argentina Standard Time", Tz::America__Argentina__Buenos_Aires),
    ("UTC", Tz::UTC),
    ("GMT Standard Time", Tz::Europe__London),
    ("Greenwich Standard Time", Tz::Atlantic__Reykjavik),
    ("W. Europe Standard Time", Tz::Europe__Berlin),
    ("Central Europe Standard Time", Tz::Europe__Budapest),
    ("Romance Standard Time", Tz::Europe__Paris),
    ("Central European Standard Time", Tz::Europe__Warsaw),
    ("W. Central Africa Standard Time", Tz::Africa__Lagos),
    ("GTB Standard Time", Tz::Europe__Bucharest),
    ("FLE Standard Time", Tz::Europe__Kiev),
    ("E. Europe Standard Time", Tz::Europe__Chisinau),
    ("South Africa Standard Time", Tz::Africa__Johannesburg),
    ("Israel Standard Time", Tz::Asia__Jerusalem),
    ("Egypt Standard Time", Tz::Africa__Cairo),
    ("Turkey Standard Time", Tz::Europe__Istanbul),
    ("Arab Standard Time", Tz::Asia__Riyadh),
    ("E. Africa Standard Time", Tz::Africa__Nairobi),
    ("Russian Standard Time", Tz::Europe__Moscow),
    ("Iran Standard Time", Tz::Asia__Tehran),
    ("Arabian Standard Time", Tz::Asia__Dubai),
    ("Afghanistan Standard Time", Tz::Asia__Kabul),
    ("Pakistan Standard Time", Tz::Asia__Karachi),
    ("West Asia Standard Time", Tz::Asia__Tashkent),
    ("India Standard Time", Tz::Asia__Kolkata),
    ("Sri Lanka Standard Time", Tz::Asia__Colombo),
    ("Nepal Standard Time", Tz::Asia__Kathmandu),
    ("Bangladesh Standard Time", Tz::Asia__Dhaka),
    ("SE Asia Standard Time", Tz::Asia__Bangkok),
    ("China Standard Time", Tz::Asia__Shanghai),
    ("Singapore Standard Time", Tz::Asia__Singapore),
    ("W. Australia Standard Time", Tz::Australia__Perth),
    ("Taipei Standard Time", Tz::Asia__Taipei),
    ("Tokyo Standard Time", Tz::Asia__Tokyo),
    ("Korea Standard Time", Tz::Asia__Seoul),
    ("Cen. Australia Standard Time", Tz::Australia__Adelaide),
    ("AUS Central Standard Time", Tz::Australia__Darwin),
    ("E. Australia Standard Time", Tz::Australia__Brisbane),
    ("AUS Eastern Standard Time", Tz::Australia__Sydney),
    ("New Zealand Standard Time", Tz::Pacific__Auckland),
];

fn zone(name: &str) -> Option<Tz> {
    let name = name.trim().trim_matches('"');
    name.parse().ok().or_else(|| WINDOWS_ZONES.iter().find(|(known, _)| known.eq_ignore_ascii_case(name)).map(|(_, zone)| *zone))
}

/// Milliseconds since 1970 for a clock reading. A reading skipped by a clock change counts as an hour later.
pub fn instant(wall: NaiveDateTime, zone: Option<Tz>) -> i64 {
    fn in_zone<Z: TimeZone>(zone: &Z, wall: NaiveDateTime) -> i64 {
        zone.from_local_datetime(&wall)
            .earliest()
            .or_else(|| zone.from_local_datetime(&(wall + Span::hours(1))).earliest())
            .map_or_else(|| wall.and_utc().timestamp_millis(), |moment| moment.timestamp_millis())
    }
    match zone {
        Some(zone) => in_zone(&zone, wall),
        None => in_zone(&Local, wall),
    }
}

impl Stamp {
    pub fn at(&self) -> i64 {
        instant(self.wall, self.zone)
    }
}

/// "20261204", "20261204T100000" or "20261204T100000Z", read in the zone its line names.
pub fn stamp(value: &str, named: Option<&str>) -> Option<Stamp> {
    let value = value.trim();
    if value.len() == 8 {
        let date = NaiveDate::parse_from_str(value, "%Y%m%d").ok()?;
        return Some(Stamp { wall: date.and_hms_opt(0, 0, 0)?, zone: None, day: true });
    }
    let (text, utc) = value.strip_suffix('Z').map_or((value, false), |t| (t, true));
    let wall = NaiveDateTime::parse_from_str(text, "%Y%m%dT%H%M%S").ok()?;
    Some(Stamp { wall, zone: if utc { Some(Tz::UTC) } else { named.and_then(zone) }, day: false })
}

/// "P1D", "PT1H30M" and the like, in seconds.
fn seconds_of(value: &str) -> Option<i64> {
    let rest = value.trim().trim_start_matches(['+', '-']).strip_prefix('P')?;
    let (mut total, mut number, mut clock) = (0i64, 0i64, false);
    for c in rest.chars() {
        match c {
            '0'..='9' => number = number.saturating_mul(10).saturating_add(i64::from(c as u8 - b'0')),
            'T' => clock = true,
            unit => {
                let seconds = match (unit, clock) {
                    ('W', false) => 604_800,
                    ('D', false) => 86_400,
                    ('H', true) => 3600,
                    ('M', true) => 60,
                    ('S', true) => 1,
                    _ => return None,
                };
                total = total.saturating_add(number.saturating_mul(seconds));
                number = 0;
            }
        }
    }
    Some(total)
}

fn span(value: &str) -> Option<Span> {
    seconds_of(value).filter(|s| *s <= 366 * 86_400).map(Span::seconds)
}

/// "-PT15M" is 15 minutes before the start. A trigger after the start counts as 0.
fn trigger_minutes(value: &str) -> Option<i64> {
    let seconds = seconds_of(value)?;
    Some(if value.trim().starts_with('-') { seconds / 60 } else { 0 })
}

/// One line as its name, its settings and its value. The first colon outside quotes parts the value off.
pub fn property(line: &str) -> Option<(String, HashMap<String, String>, &str)> {
    let mut quoted = false;
    let cut = line.char_indices().find(|&(_, c)| {
        quoted ^= c == '"';
        c == ':' && !quoted
    })?;
    let (head, value) = (&line[..cut.0], &line[cut.0 + 1..]);
    let mut parts = head.split(';');
    let name = parts.next()?.to_ascii_uppercase();
    let settings = parts.filter_map(|p| p.split_once('=')).map(|(k, v)| (k.to_ascii_uppercase(), v.trim_matches('"').to_string())).collect();
    Some((name, settings, value))
}

pub fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut letters = text.chars();
    while let Some(c) = letters.next() {
        match c {
            '\\' => match letters.next() {
                Some('n' | 'N') => out.push('\n'),
                Some(other) => out.push(other),
                None => {}
            },
            other => out.push(other),
        }
    }
    out
}

/// Single-line text: control characters and runs of spaces collapse to one space.
pub fn tidy(text: &str) -> String {
    text.split(|c: char| c.is_whitespace() || c.is_control()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

fn limited(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

// ---------------------------------------------------------------------------------------------------------------------
// call links

/// Hosts and paths of the video call services Plume knows (Store.meetingLink in the Mac app, plus Teams' newer /meet/).
const CALL_MARKERS: &[&str] = &[
    "zoom.us/j/",
    "zoom.us/my/",
    "zoom.us/w/",
    "zoom.us/s/",
    "meet.google.com/",
    "teams.microsoft.com/l/meetup-join",
    "teams.microsoft.com/meet/",
    "teams.live.com/meet",
    "webex.com/",
    "facetime.apple.com/join",
    "whereby.com/",
    "meet.jit.si/",
    "around.co/",
];

/// The first video call address written in a piece of text: Zoom, Meet, Teams, Webex, FaceTime and the like.
pub fn call_link(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let mut from = 0;
    while let Some(found) = lower[from..].find("http") {
        let at = from + found;
        from = at + 4;
        let rest = &text[at..];
        let scheme = if rest.len() >= 8 && rest[..8].eq_ignore_ascii_case("https://") {
            8
        } else if rest.len() >= 7 && rest[..7].eq_ignore_ascii_case("http://") {
            7
        } else {
            continue;
        };
        let end = rest.find(|c: char| c.is_whitespace() || c.is_control() || "\"<>\\^`{|}".contains(c)).unwrap_or(rest.len());
        let url = rest[..end].trim_end_matches(['.', ',', ';', ')', '\'']);
        if url.len() <= scheme || url.len() > 2000 {
            continue;
        }
        let low = url.to_ascii_lowercase();
        if CALL_MARKERS.iter().any(|marker| low.contains(marker)) {
            return Some(url.to_string());
        }
    }
    None
}

// ---------------------------------------------------------------------------------------------------------------------
// parsing

fn person(settings: &HashMap<String, String>, value: &str) -> Person {
    let email = {
        let v = value.trim();
        if v.len() >= 7 && v[..7].eq_ignore_ascii_case("mailto:") { &v[7..] } else { v }
    };
    let email = if email.contains('@') { limited(email, 200) } else { String::new() };
    let name = settings.get("CN").map(|n| tidy(&unescape(n))).filter(|n| !n.is_empty()).unwrap_or_else(|| email.clone());
    let status = settings.get("PARTSTAT").map(|s| s.to_ascii_lowercase()).unwrap_or_default();
    Person { name: limited(&name, 120), email, status }
}

pub fn parse(text: &str) -> Calendar {
    let mut lines: Vec<String> = Vec::new();
    for line in text.lines() {
        match (line.strip_prefix([' ', '\t']), lines.last_mut()) {
            // A line that starts with a space carries on the one before.
            (Some(more), Some(last)) => last.push_str(more),
            _ => lines.push(line.to_string()),
        }
    }
    let mut calendar = Calendar::default();
    let mut open: Option<Entry> = None;
    // Alarms and the like sit inside an event and have lines of their own.
    let mut inside = 0;
    let mut in_alarm = false;
    // A better source of the meeting address may come after a worse one.
    let mut link_rank = u8::MAX;
    for line in &lines {
        let Some((name, settings, value)) = property(line) else { continue };
        match name.as_str() {
            "BEGIN" if value.eq_ignore_ascii_case("VEVENT") && open.is_none() => {
                open = Some(Entry::default());
                link_rank = u8::MAX;
                inside = 0;
                in_alarm = false;
            }
            "BEGIN" if open.is_some() => {
                inside += 1;
                if value.eq_ignore_ascii_case("VALARM") {
                    in_alarm = true;
                }
            }
            "END" if inside > 0 => {
                inside -= 1;
                if value.eq_ignore_ascii_case("VALARM") {
                    in_alarm = false;
                }
            }
            "END" if value.eq_ignore_ascii_case("VEVENT") => {
                if let Some(entry) = open.take() {
                    if entry.start.is_some() && calendar.entries.len() < MOST_ENTRIES {
                        calendar.entries.push(entry);
                    }
                }
            }
            "X-WR-CALNAME" if open.is_none() => calendar.name = limited(&tidy(&unescape(value)), 60),
            _ if inside > 0 => {
                if in_alarm && name == "TRIGGER" {
                    if let (Some(entry), Some(minutes)) = (open.as_mut(), trigger_minutes(value)) {
                        if entry.alerts.len() < 8 && !entry.alerts.contains(&minutes) {
                            entry.alerts.push(minutes);
                        }
                    }
                }
            }
            _ => {
                let Some(entry) = open.as_mut() else { continue };
                let named = settings.get("TZID").map(String::as_str);
                let mut offer = |rank: u8, text: &str| {
                    if rank < link_rank {
                        if let Some(found) = call_link(text) {
                            entry.join = Some(found);
                            link_rank = rank;
                        }
                    }
                };
                match name.as_str() {
                    "X-GOOGLE-CONFERENCE" | "X-MICROSOFT-SKYPETEAMSMEETINGURL" => offer(0, value),
                    "LOCATION" => offer(1, &unescape(value)),
                    "URL" => offer(2, value),
                    "DESCRIPTION" => offer(3, &unescape(value)),
                    _ => {}
                }
                match name.as_str() {
                    "UID" => entry.uid = limited(value, 300),
                    "SUMMARY" => entry.title = limited(&tidy(&unescape(value)), 200),
                    "LOCATION" => entry.place = limited(&tidy(&unescape(value)), 200),
                    "DESCRIPTION" => entry.notes = limited(unescape(value).trim(), 4000),
                    "URL" => entry.url = limited(value.trim(), 1000),
                    "DTSTART" => entry.start = stamp(value, named),
                    "DTEND" => entry.end = stamp(value, named),
                    "DURATION" => entry.lasts = span(value),
                    "RRULE" => entry.rule = Some(limited(value, 500)),
                    "EXDATE" => entry.skipped.extend(value.split(',').filter_map(|v| stamp(v, named))),
                    "RDATE" => entry.extra.extend(value.split(',').filter_map(|v| stamp(v, named)).take(500)),
                    "RECURRENCE-ID" => entry.replaces = stamp(value, named),
                    "STATUS" => entry.cancelled = value.trim().eq_ignore_ascii_case("CANCELLED"),
                    "TRANSP" => entry.free = value.trim().eq_ignore_ascii_case("TRANSPARENT"),
                    "ORGANIZER" => entry.organizer = Some(person(&settings, value)),
                    "ATTENDEE" if entry.attendees.len() < 200 => entry.attendees.push(person(&settings, value)),
                    _ => {}
                }
            }
        }
    }
    calendar
}

// ---------------------------------------------------------------------------------------------------------------------
// repeats

/// The clock readings a repeating event starts at, between two moments. The first one alone if the rule cannot be read.
fn repeats(start: Stamp, rule: &str, from: i64, to: i64) -> Vec<NaiveDateTime> {
    // Nothing in a calendar repeats by the second or the minute.
    let upper = rule.to_ascii_uppercase();
    if upper.contains("FREQ=SECONDLY") || upper.contains("FREQ=MINUTELY") {
        return vec![start.wall];
    }
    // Readings with no zone of their own are counted as if in UTC, and put back on this computer's clock afterwards.
    let frame = start.zone.unwrap_or(Tz::UTC);
    let text = |wall: NaiveDateTime| wall.format("%Y%m%dT%H%M%S").to_string();
    let parts: Vec<String> = upper
        .split(';')
        .filter(|p| !p.is_empty())
        .map(|part| {
            let Some(until) = part.strip_prefix("UNTIL=") else { return part.to_string() };
            let Some(mut end) = stamp(until, None) else { return part.to_string() };
            if end.day {
                end.wall += Span::seconds(86_399);
            }
            let utc = match (start.zone, end.zone) {
                // Both are moments already.
                (Some(_), Some(_)) => end.wall,
                (Some(zone), None) => DateTime::<Utc>::from_timestamp_millis(instant(end.wall, Some(zone))).map_or(end.wall, |m| m.naive_utc()),
                // Counted in the frame: the reading on this computer's clock.
                (None, Some(_)) => end.wall.and_utc().with_timezone(&Local).naive_local(),
                (None, None) => end.wall,
            };
            format!("UNTIL={}Z", text(utc))
        })
        .collect();
    let begins = if frame == Tz::UTC { format!("DTSTART:{}Z", text(start.wall)) } else { format!("DTSTART;TZID={}:{}", frame.name(), text(start.wall)) };
    let Ok(set) = format!("{begins}\nRRULE:{}", parts.join(";")).parse::<RRuleSet>() else { return vec![start.wall] };
    let moment = |ms: i64| DateTime::<Utc>::from_timestamp_millis(ms).map(|m| m.with_timezone(&rrule::Tz::UTC));
    // A day to spare either side, for the difference between the frame and this computer's clock.
    let (Some(after), Some(before)) = (moment(from.saturating_sub(2 * 86_400_000)), moment(to.saturating_add(2 * 86_400_000))) else { return vec![start.wall] };
    set.after(after).before(before).all(2000).dates.into_iter().map(|d| d.naive_local()).collect()
}

/// Every occurrence of every entry that overlaps [from, to) (milliseconds since 1970), earliest first.
pub fn expand(calendar: &Calendar, from: i64, to: i64) -> Vec<Occurrence<'_>> {
    let replaced: HashSet<(&str, i64)> = calendar.entries.iter().filter_map(|e| Some((e.uid.as_str(), e.replaces?.at()))).collect();
    let mut found: Vec<Occurrence> = Vec::new();
    for entry in calendar.entries.iter().filter(|e| !e.cancelled) {
        let Some(start) = entry.start else { continue };
        // A whole-day event lasts days on the calendar; any other lasts a length of time.
        let mut wall_length = match (entry.end, entry.lasts) {
            (Some(end), _) if start.day => end.wall - start.wall,
            (Some(end), _) => Span::milliseconds(end.at() - start.at()),
            (None, Some(lasts)) => lasts,
            (None, None) if start.day => Span::days(1),
            (None, None) => Span::zero(),
        }
        .clamp(Span::zero(), Span::days(366));
        if start.day && wall_length < Span::days(1) {
            wall_length = Span::days(1);
        }
        let length = wall_length.num_milliseconds();
        let mut starts: Vec<Stamp> = match &entry.rule {
            Some(rule) if entry.replaces.is_none() => repeats(start, rule, from - length, to).into_iter().map(|wall| Stamp { wall, ..start }).collect(),
            _ => vec![start],
        };
        starts.extend(entry.extra.iter().copied());
        let skipped: HashSet<i64> = entry.skipped.iter().map(Stamp::at).collect();
        for begins in starts {
            let at = begins.at();
            let ends = if begins.day { instant(begins.wall + wall_length, begins.zone) } else { at + length };
            let gone = entry.replaces.is_none() && (skipped.contains(&at) || replaced.contains(&(entry.uid.as_str(), at)));
            if !gone && at < to && ends.max(at + 1) > from {
                found.push(Occurrence { entry, start: at, end: ends, all_day: begins.day });
            }
        }
    }
    found.sort_by_key(|o| o.start);
    found.dedup_by(|a, b| a.start == b.start && a.entry.uid == b.entry.uid && a.entry.title == b.entry.title);
    found.truncate(MOST_SHOWN);
    found
}

pub fn iso(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms).unwrap_or_default().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// "daily", "weekly", "monthly" or "yearly" from an RRULE; None when it does not repeat.
pub fn repeat_word(rule: &str) -> Option<String> {
    let upper = rule.to_ascii_uppercase();
    let freq = upper.split(';').find_map(|p| p.strip_prefix("FREQ="))?;
    match freq {
        "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY" => Some(freq.to_ascii_lowercase()),
        _ => None,
    }
}

/// An occurrence as the `CalEvent` of `src/core/types.ts`.
pub fn cal_event(source_id: &str, color: &str, o: &Occurrence) -> Value {
    let e = o.entry;
    let mut out = Map::new();
    out.insert("id".into(), json!(format!("{source_id}:{}:{}", e.uid, o.start)));
    out.insert("calendarId".into(), json!(source_id));
    out.insert("title".into(), json!(if e.title.is_empty() { "(No title)" } else { e.title.as_str() }));
    out.insert("start".into(), json!(iso(o.start)));
    out.insert("end".into(), json!(iso(o.end)));
    out.insert("allDay".into(), json!(o.all_day));
    if !e.place.is_empty() {
        out.insert("location".into(), json!(e.place));
    }
    if !e.notes.is_empty() {
        out.insert("notes".into(), json!(e.notes));
    }
    if !e.url.is_empty() {
        out.insert("url".into(), json!(e.url));
    }
    // The place, the address and the notes are looked at last, as the Mac app does.
    let link = e.join.clone().or_else(|| call_link(&e.place)).or_else(|| call_link(&e.url)).or_else(|| call_link(&e.notes));
    if let Some(link) = link {
        out.insert("callLink".into(), json!(link));
    }
    out.insert("color".into(), json!(color));
    let mut people: Vec<Value> = e.attendees.iter().map(person_json).collect();
    if let Some(org) = &e.organizer {
        let known = e.attendees.iter().any(|a| !org.email.is_empty() && a.email.eq_ignore_ascii_case(&org.email));
        if !known && (!org.email.is_empty() || !org.name.is_empty()) {
            people.insert(0, person_json(&Person { status: "organizer".into(), ..org.clone() }));
        }
    }
    if !people.is_empty() {
        out.insert("attendees".into(), Value::Array(people));
    }
    if let Some(word) = e.rule.as_deref().and_then(repeat_word) {
        out.insert("repeat".into(), json!(word));
    }
    if !e.alerts.is_empty() {
        out.insert("alerts".into(), json!(e.alerts));
    }
    if e.free {
        out.insert("free".into(), json!(true));
    }
    Value::Object(out)
}

fn person_json(p: &Person) -> Value {
    let mut m = Map::new();
    m.insert("name".into(), json!(p.name));
    if !p.email.is_empty() {
        m.insert("email".into(), json!(p.email));
    }
    if !p.status.is_empty() {
        m.insert("status".into(), json!(p.status));
    }
    Value::Object(m)
}

/// The CalEvents of a parsed calendar for the window [from, to) in milliseconds.
pub fn events_of(calendar: &Calendar, source_id: &str, color: &str, from: i64, to: i64) -> Vec<Value> {
    expand(calendar, from, to).iter().map(|o| cal_event(source_id, color, o)).collect()
}

// ---------------------------------------------------------------------------------------------------------------------
// downloading and keeping

/// A usable address. Calendar apps hand out "webcal:" ones, which are ordinary web addresses.
pub fn address(typed: &str) -> Result<String, String> {
    let typed = typed.trim();
    let url = typed.strip_prefix("webcal://").or_else(|| typed.strip_prefix("webcals://")).map_or_else(|| typed.to_string(), |rest| format!("https://{rest}"));
    let host = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")).map(|rest| rest.split(['/', '?', '#']).next().unwrap_or_default()).unwrap_or_default();
    if !host.contains('.') || host.contains('@') || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Paste the whole calendar address. It starts with https:// or webcal://.".into());
    }
    if url.len() > 4000 {
        return Err("That address is too long.".into());
    }
    Ok(url)
}

/// Fetches a calendar's text. Nothing said about a failure repeats the address, which can be a secret.
pub fn download(url: &str) -> Result<String, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).http_status_as_error(false).max_redirects(5).build().into();
    let mut response = agent.get(url).call().map_err(|_| "Could not reach the calendar. Check the connection and the address.".to_string())?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(format!("The calendar answered {status}. The address may have been changed or withdrawn."));
    }
    let text = response.body_mut().with_config().limit(LARGEST).read_to_string().map_err(|_| "The calendar is too large, or the connection broke.".to_string())?;
    if !is_calendar(&text) {
        return Err("That address does not give a calendar. Copy the one that ends in .ics.".into());
    }
    Ok(text)
}

pub fn is_calendar(text: &str) -> bool {
    text.trim_start_matches('\u{feff}').trim_start().to_ascii_uppercase().starts_with("BEGIN:VCALENDAR")
}

/// %APPDATA%\Plume\ics
pub fn cache_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).or_else(|| std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("AppData").join("Roaming"))).unwrap_or_else(std::env::temp_dir);
    base.join("Plume").join("ics")
}

/// A source id as a file name.
pub fn file_stem(id: &str) -> String {
    let safe: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).take(80).collect();
    if safe.is_empty() { "_".into() } else { safe }
}

pub fn cache_file(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{}.ics", file_stem(id)))
}

pub fn keep(dir: &Path, id: &str, text: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let target = cache_file(dir, id);
    let temporary = target.with_extension("ics.tmp");
    std::fs::write(&temporary, text)?;
    std::fs::rename(&temporary, &target)
}

pub fn kept(dir: &Path, id: &str) -> Option<String> {
    std::fs::read_to_string(cache_file(dir, id)).ok().filter(|t| is_calendar(t))
}

type Fresh = (Instant, String, String);
static MEMORY: Mutex<Option<HashMap<String, Fresh>>> = Mutex::new(None);

/// The calendar text for a source: a download from the last few minutes, else a new download (kept on disk), else the
/// last good download from disk when offline. `Err` only when there is neither.
pub fn text_for(dir: &Path, id: &str, url: &str) -> Result<String, String> {
    if let Some((at, kept_url, text)) = MEMORY.lock().unwrap().as_ref().and_then(|m| m.get(id)).cloned() {
        if kept_url == url && at.elapsed() < FRESH {
            return Ok(text);
        }
    }
    let url_checked = address(url)?;
    match download(&url_checked) {
        Ok(text) => {
            let _ = keep(dir, id, &text);
            MEMORY.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.to_string(), (Instant::now(), url.to_string(), text.clone()));
            Ok(text)
        }
        Err(why) => kept(dir, id).ok_or(why),
    }
}

/// The ISO strings the pages send: "2026-12-01T00:00:00.000Z", with an offset, or a plain day (this computer's midnight).
pub fn millis(text: &str) -> Option<i64> {
    let text = text.trim();
    if let Ok(t) = DateTime::parse_from_rfc3339(text) {
        return Some(t.timestamp_millis());
    }
    if let Ok(day) = NaiveDate::parse_from_str(text, "%Y-%m-%d") {
        return Some(instant(day.and_hms_opt(0, 0, 0)?, None));
    }
    NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f").ok().map(|w| instant(w, None))
}

/// Everything `calendar_ics_events` does, with the cache folder given.
pub fn events_for_source(dir: &Path, source: &Value, from: &str, to: &str) -> Result<Vec<Value>, String> {
    let id = source["id"].as_str().filter(|s| !s.is_empty()).ok_or("The calendar has no id.")?;
    let url = source["url"].as_str().ok_or("The calendar has no address.")?;
    let color = source["color"].as_str().unwrap_or("#4f8cff");
    let (from, to) = (millis(from).ok_or("Bad start date.")?, millis(to).ok_or("Bad end date.")?);
    if to <= from {
        return Ok(vec![]);
    }
    // Four years is more than any view shows; it keeps a runaway request from expanding forever.
    let to = to.min(from.saturating_add(4 * 366 * 86_400_000));
    let text = text_for(dir, id, url)?;
    Ok(events_of(&parse(&text), id, color, from, to))
}

/// Every cached feed in a folder: (calendar name, the events with their free/busy flag) for the window.
pub fn cached_events(dir: &Path, from: i64, to: i64) -> Vec<(String, bool, Value)> {
    let Ok(listing) = std::fs::read_dir(dir) else { return vec![] };
    let mut out = Vec::new();
    let mut files: Vec<PathBuf> = listing.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|x| x == "ics")).collect();
    files.sort();
    for path in files {
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        if !is_calendar(&text) {
            continue;
        }
        let calendar = parse(&text);
        let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let name = if calendar.name.is_empty() { stem.clone() } else { calendar.name.clone() };
        for o in expand(&calendar, from, to) {
            out.push((name.clone(), !o.entry.free, cal_event(&stem, "#4f8cff", &o)));
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(text: &str) -> i64 {
        stamp(text, None).map(|s| instant(s.wall, Some(Tz::UTC))).unwrap()
    }

    fn local(text: &str) -> i64 {
        stamp(text, None).map(|s| instant(s.wall, None)).unwrap()
    }

    fn starts(ics: &str, from: i64, to: i64) -> Vec<String> {
        events_of(&parse(ics), "src", "#123456", from, to).iter().map(|e| e["start"].as_str().unwrap().to_string()).collect()
    }

    #[test]
    fn a_daily_rule_with_a_count_stops_after_it() {
        let ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:d1\nSUMMARY:Stand-up\nDTSTART:20260601T090000Z\nDTEND:20260601T091500Z\nRRULE:FREQ=DAILY;COUNT=3\nEND:VEVENT\nEND:VCALENDAR";
        let found = starts(ics, utc("20260531T000000Z"), utc("20260701T000000Z"));
        assert_eq!(found, ["2026-06-01T09:00:00.000Z", "2026-06-02T09:00:00.000Z", "2026-06-03T09:00:00.000Z"]);
    }

    #[test]
    fn a_weekly_rule_with_byday_exdate_and_until() {
        let ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:w1\nSUMMARY:Review\nDTSTART:20260601T140000Z\nDTEND:20260601T150000Z\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260617T235959Z\nEXDATE:20260610T140000Z\nEND:VEVENT\nEND:VCALENDAR";
        let found = starts(ics, utc("20260601T000000Z"), utc("20260801T000000Z"));
        // Mon 1, Wed 3, Mon 8, (Wed 10 skipped), Mon 15, Wed 17
        assert_eq!(found, ["2026-06-01T14:00:00.000Z", "2026-06-03T14:00:00.000Z", "2026-06-08T14:00:00.000Z", "2026-06-15T14:00:00.000Z", "2026-06-17T14:00:00.000Z"]);
    }

    #[test]
    fn a_monthly_rule_on_the_last_friday_and_a_window_in_the_middle() {
        let ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:m1\nSUMMARY:Close\nDTSTART:20260130T170000Z\nDURATION:PT1H\nRRULE:FREQ=MONTHLY;BYDAY=-1FR\nEND:VEVENT\nEND:VCALENDAR";
        let found = starts(ics, utc("20260301T000000Z"), utc("20260601T000000Z"));
        assert_eq!(found, ["2026-03-27T17:00:00.000Z", "2026-04-24T17:00:00.000Z", "2026-05-29T17:00:00.000Z"]);
    }

    #[test]
    fn a_monthly_rule_by_day_of_month_and_rdate() {
        let ics = "BEGIN:VEVENT\nUID:m2\nSUMMARY:Rent\nDTSTART:20260115T080000Z\nDTEND:20260115T083000Z\nRRULE:FREQ=MONTHLY;COUNT=3\nRDATE:20260320T080000Z\nEND:VEVENT";
        let found = starts(ics, utc("20260101T000000Z"), utc("20260701T000000Z"));
        assert_eq!(found, ["2026-01-15T08:00:00.000Z", "2026-02-15T08:00:00.000Z", "2026-03-15T08:00:00.000Z", "2026-03-20T08:00:00.000Z"]);
    }

    #[test]
    fn a_repeat_keeps_its_clock_time_across_a_clock_change_in_its_zone() {
        // 9:00 in New York: 14:00Z in winter (EST), 13:00Z in summer (EDT). 8 March 2026 is when the clocks go forward.
        let ics = "BEGIN:VEVENT\nUID:z1\nSUMMARY:Call\nDTSTART;TZID=America/New_York:20260302T090000\nDTEND;TZID=America/New_York:20260302T093000\nRRULE:FREQ=WEEKLY;COUNT=3\nEND:VEVENT";
        let found = starts(ics, utc("20260301T000000Z"), utc("20260401T000000Z"));
        assert_eq!(found, ["2026-03-02T14:00:00.000Z", "2026-03-09T13:00:00.000Z", "2026-03-16T13:00:00.000Z"]);
    }

    #[test]
    fn outlooks_zone_names_work() {
        let ics = "BEGIN:VEVENT\nUID:z2\nSUMMARY:Review\nDTSTART;TZID=\"India Standard Time\":20261204T153000\nDTEND;TZID=\"India Standard Time\":20261204T160000\nEND:VEVENT";
        let events = events_of(&parse(ics), "s", "#000000", utc("20261204T000000Z"), utc("20261205T000000Z"));
        assert_eq!(events[0]["start"], "2026-12-04T10:00:00.000Z");
        assert_eq!(events[0]["end"], "2026-12-04T10:30:00.000Z");
    }

    #[test]
    fn an_all_day_event_covers_its_days_in_this_computers_time() {
        let ics = "BEGIN:VEVENT\nUID:a1\nSUMMARY:Trip\nDTSTART;VALUE=DATE:20260710\nDTEND;VALUE=DATE:20260713\nEND:VEVENT\nBEGIN:VEVENT\nUID:a2\nSUMMARY:Birthday\nDTSTART;VALUE=DATE:20200704\nRRULE:FREQ=YEARLY\nEND:VEVENT";
        let parsed = parse(ics);
        let events = events_of(&parsed, "s", "#000000", local("20260701T000000"), local("20260801T000000"));
        assert_eq!(events.len(), 2);
        assert_eq!(events[0]["title"], "Birthday");
        assert_eq!(events[0]["allDay"], true);
        assert_eq!(events[0]["start"], iso(local("20260704T000000")));
        // no end given: one day
        assert_eq!(events[0]["end"], iso(local("20260705T000000")));
        assert_eq!(events[1]["title"], "Trip");
        assert_eq!(events[1]["start"], iso(local("20260710T000000")));
        assert_eq!(events[1]["end"], iso(local("20260713T000000")));
        // a window that starts on the last day of the trip still has it; the day after does not
        assert_eq!(events_of(&parsed, "s", "#0", local("20260712T000000"), local("20260713T000000")).len(), 1);
        assert_eq!(events_of(&parsed, "s", "#0", local("20260713T000000"), local("20260714T000000")).len(), 0);
    }

    #[test]
    fn overrides_cancelled_events_and_exceptions() {
        let ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nSUMMARY:Stand up\\, daily\nDTSTART;TZID=America/New_York:20260302T090000\nDTEND;TZID=America/New_York:20260302T091500\nRRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260330T130000Z\nEXDATE;TZID=America/New_York:20260316T090000\nBEGIN:VALARM\nTRIGGER:-PT10M\nSUMMARY:alarm\nEND:VALARM\nEND:VEVENT\nBEGIN:VEVENT\nUID:a\nSUMMARY:Moved\nRECURRENCE-ID;TZID=America/New_York:20260323T090000\nDTSTART;TZID=America/New_York:20260324T100000\nDURATION:PT15M\nEND:VEVENT\nBEGIN:VEVENT\nUID:c\nSUMMARY:Off\nSTATUS:CANCELLED\nDTSTART:20260310T100000Z\nEND:VEVENT\nEND:VCALENDAR\n";
        let events = events_of(&parse(ics), "s", "#000", utc("20260301T000000Z"), utc("20260401T000000Z"));
        let names: Vec<_> = events.iter().map(|e| (e["title"].as_str().unwrap(), e["start"].as_str().unwrap())).collect();
        // Mar 2 (EST, 14:00Z), [Mar 9 is EDT 13:00Z], Mar 16 skipped, Mar 23 replaced by the moved one on Mar 24 10:00 EDT, Mar 30 13:00Z (EDT)
        assert_eq!(names, [("Stand up, daily", "2026-03-02T14:00:00.000Z"), ("Stand up, daily", "2026-03-09T13:00:00.000Z"), ("Moved", "2026-03-24T14:00:00.000Z"), ("Stand up, daily", "2026-03-30T13:00:00.000Z")]);
        assert_eq!(events[0]["alerts"], json!([10]));
        assert_eq!(events[2]["end"], "2026-03-24T14:15:00.000Z");
        // ids are source:uid:start
        let ms = utc("20260302T140000Z");
        assert_eq!(events[0]["id"], format!("s:a:{ms}"));
    }

    #[test]
    fn transparent_events_are_marked_free() {
        let ics = "BEGIN:VEVENT\nUID:f1\nSUMMARY:Focus\nTRANSP:TRANSPARENT\nDTSTART:20261204T100000Z\nDTEND:20261204T110000Z\nEND:VEVENT\nBEGIN:VEVENT\nUID:f2\nSUMMARY:Meeting\nDTSTART:20261204T120000Z\nDTEND:20261204T130000Z\nEND:VEVENT";
        let events = events_of(&parse(ics), "s", "#000", utc("20261204T000000Z"), utc("20261205T000000Z"));
        assert_eq!(events[0]["free"], json!(true));
        assert!(events[1].get("free").is_none());
    }

    #[test]
    fn people_links_urls_and_notes_come_through() {
        let ics = "BEGIN:VEVENT\nUID:p1\nSUMMARY:Planning\nDTSTART:20261204T100000Z\nDTEND:20261204T110000Z\nLOCATION:Room 4\nDESCRIPTION:Agenda\\nJoin: https://us02web.zoom.us/j/123456789?pwd=abc.\nURL:https://example.com/plan\nORGANIZER;CN=Ann Lee:mailto:ann@example.com\nATTENDEE;CN=Bo;PARTSTAT=ACCEPTED:mailto:bo@example.com\nATTENDEE;PARTSTAT=DECLINED:mailto:cy@example.com\nATTENDEE;CN=Ann Lee;PARTSTAT=ACCEPTED:mailto:ANN@example.com\nEND:VEVENT";
        let e = &events_of(&parse(ics), "s", "#abcdef", utc("20261204T000000Z"), utc("20261205T000000Z"))[0];
        assert_eq!(e["callLink"], "https://us02web.zoom.us/j/123456789?pwd=abc");
        assert_eq!(e["location"], "Room 4");
        assert_eq!(e["url"], "https://example.com/plan");
        assert_eq!(e["notes"], "Agenda\nJoin: https://us02web.zoom.us/j/123456789?pwd=abc.");
        assert_eq!(e["color"], "#abcdef");
        let people = e["attendees"].as_array().unwrap();
        assert_eq!(people.len(), 3);
        assert_eq!(people[0], json!({"name": "Bo", "email": "bo@example.com", "status": "accepted"}));
        assert_eq!(people[1], json!({"name": "cy@example.com", "email": "cy@example.com", "status": "declined"}));
        // the organizer is among the attendees already, so it is not added twice
        assert!(!people.iter().any(|p| p["status"] == "organizer"));
    }

    #[test]
    fn call_links_of_every_service_are_found() {
        for (text, expect) in [
            ("see https://meet.google.com/abc-defg-hij now", Some("https://meet.google.com/abc-defg-hij")),
            ("<https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0?context=%7b%7d>", Some("https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0?context=%7b%7d")),
            ("https://acme.webex.com/meet/ann", Some("https://acme.webex.com/meet/ann")),
            ("(https://facetime.apple.com/join#v=1&p=x)", Some("https://facetime.apple.com/join#v=1&p=x")),
            ("https://example.com/zoom.us/nothing and http://zoom.us/j/9", Some("http://zoom.us/j/9")),
            ("https://example.com/page", None),
            ("no link here", None),
        ] {
            assert_eq!(call_link(text).as_deref(), expect, "{text}");
        }
    }

    #[test]
    fn a_calendar_name_and_a_folded_line() {
        let ics = "BEGIN:VCALENDAR\nX-WR-CALNAME:Work\nBEGIN:VEVENT\nUID:f\nSUMMARY:A very long\n  title\nDTSTART:20261204T100000Z\nEND:VEVENT\nEND:VCALENDAR";
        let c = parse(ics);
        assert_eq!(c.name, "Work");
        assert_eq!(c.entries[0].title, "A very long title");
    }

    #[test]
    fn bad_input_does_no_harm() {
        let ics = "BEGIN:VEVENT\nUID:f\nSUMMARY:Odd\nDTSTART:20261204T100000Z\nRRULE:FREQ=NEVER\nEND:VEVENT";
        assert_eq!(starts(ics, utc("20261204T000000Z"), utc("20261205T000000Z")).len(), 1);
        let old = "BEGIN:VEVENT\nUID:g\nSUMMARY:Old\nDTSTART:19900101T100000Z\nRRULE:FREQ=DAILY\nEND:VEVENT";
        assert_eq!(starts(old, utc("20261201T000000Z"), utc("20261203T000000Z")).len(), 2);
        assert!(!is_calendar("<html>"));
        assert!(address("javascript:alert(1)").is_err());
        assert_eq!(address("webcal://example.com/a.ics").unwrap(), "https://example.com/a.ics");
        assert!(parse("garbage").entries.is_empty());
    }

    #[test]
    fn a_download_is_kept_and_served_when_offline() {
        let dir = std::env::temp_dir().join(format!("plume-ics-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:k\nSUMMARY:Kept\nDTSTART:20261204T100000Z\nEND:VEVENT\nEND:VCALENDAR";
        keep(&dir, "google/work?1", ics).unwrap();
        assert_eq!(kept(&dir, "google/work?1").as_deref(), Some(ics));
        assert!(cache_file(&dir, "google/work?1").file_name().unwrap().to_string_lossy().starts_with("google_work_1"));
        // an address that cannot be reached still gives the kept copy (a reserved, closed port on this computer)
        let source = json!({"id": "google/work?1", "url": "https://127.0.0.1:9/feed.ics", "color": "#ff0000"});
        let events = events_for_source(&dir, &source, "2026-12-04T00:00:00Z", "2026-12-05T00:00:00Z").unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["title"], "Kept");
        assert_eq!(events[0]["color"], "#ff0000");
        let all = cached_events(&dir, utc("20261204T000000Z"), utc("20261205T000000Z"));
        assert_eq!(all.len(), 1);
        // no kept copy and no connection: an error, not an empty list
        let other = json!({"id": "never", "url": "https://127.0.0.1:9/feed.ics", "color": "#ff0000"});
        assert!(events_for_source(&dir, &other, "2026-12-04T00:00:00Z", "2026-12-05T00:00:00Z").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dates_from_the_pages_are_read() {
        assert_eq!(millis("2026-12-04T10:00:00.000Z"), Some(utc("20261204T100000Z")));
        assert_eq!(millis("2026-12-04T10:00:00+02:00"), Some(utc("20261204T080000Z")));
        assert_eq!(millis("2026-12-04"), Some(local("20261204T000000")));
        assert_eq!(millis("nonsense"), None);
    }
}
