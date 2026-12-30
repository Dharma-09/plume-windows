//! Windows calendar (Appointments API) and ICS feeds with repeats. OWNER: R2.
//! Patterns from D:\Code\twodots\src-tauri\src\calendar.rs and feeds.rs; the ICS work lives in `ics.rs`.
//!
//! Commands (names and shapes are the contract in src/platform/index.ts):
//!   calendar_windows_calendars()                  -> CalSource[]  (kind "windows")
//!   calendar_windows_events(from, to)             -> CalEvent[]   (recurring events already expanded by Windows)
//!   calendar_ics_events(source{id,url,color}, from, to) -> CalEvent[]  (feed downloaded, kept in %APPDATA%\Plume\ics)
//! All-day events have `end` = the start of the day after the last day (exclusive), like ICS and Windows.

#[path = "ics.rs"]
pub mod ics;

use serde_json::{json, Value};

/// Most appointments Windows is asked for in one go.
#[cfg_attr(not(windows), allow(dead_code))]
const MOST: u32 = 3000;
/// The longest window a page may ask Windows for.
#[cfg_attr(not(windows), allow(dead_code))]
const LONGEST_SPAN_MS: i64 = 400 * 86_400_000;
const WINDOWS_WAIT: std::time::Duration = std::time::Duration::from_secs(30);

/// An event with the name of its calendar and whether it makes the person busy (what the MCP tools need).
#[derive(Clone, Debug)]
pub struct Ev {
    pub calendar: String,
    pub busy: bool,
    pub cal: Value,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Source {
    pub id: String,
    pub name: String,
    pub color: String,
    /// The account the calendar belongs to ("Outlook", "Gmail", "iCloud"…), as Windows names it.
    pub account: String,
}

#[cfg(windows)]
mod system {
    use super::{ics, Ev, Source, MOST};
    use serde_json::{json, Map, Value};
    use windows::core::Result;
    use windows::ApplicationModel::Appointments::{
        Appointment, AppointmentBusyStatus, AppointmentManager, AppointmentParticipantResponse, AppointmentProperties, AppointmentRecurrenceUnit, AppointmentStoreAccessType,
        FindAppointmentsOptions,
    };
    use windows::Foundation::{DateTime, TimeSpan};

    /// Windows counts time in steps of 100 nanoseconds, from 1601.
    const TICKS_PER_MS: i64 = 10_000;
    const EPOCH_GAP_MS: i64 = 11_644_473_600_000;

    pub fn to_windows(ms: i64) -> i64 {
        (ms + EPOCH_GAP_MS) * TICKS_PER_MS
    }

    pub fn from_windows(ticks: i64) -> i64 {
        ticks / TICKS_PER_MS - EPOCH_GAP_MS
    }

    fn hex(c: windows::UI::Color) -> String {
        format!("#{:02x}{:02x}{:02x}", c.R, c.G, c.B)
    }

    pub fn calendars() -> Result<Vec<Source>> {
        let store = AppointmentManager::RequestStoreAsync(AppointmentStoreAccessType::AllCalendarsReadOnly)?.get()?;
        let mut found = Vec::new();
        for calendar in store.FindAppointmentCalendarsAsync()?.get()? {
            let name = calendar.DisplayName().map(|n| n.to_string()).unwrap_or_default();
            let account = calendar.SourceDisplayName().map(|n| n.to_string()).unwrap_or_default();
            found.push((calendar.LocalId()?.to_string(), name, account, calendar.DisplayColor().map(hex).unwrap_or_else(|_| "#4f8cff".into())));
        }
        // Two accounts can both have a calendar called "Calendar": say which is which.
        let names: Vec<String> = found.iter().map(|f| f.1.clone()).collect();
        Ok(found
            .into_iter()
            .map(|(id, name, account, color)| {
                let twice = names.iter().filter(|n| **n == name).count() > 1;
                let name = if name.is_empty() { account.clone() } else { name };
                let name = if twice && !account.is_empty() && account != name { format!("{name} ({account})") } else { name };
                Source { id, name: if name.is_empty() { "Calendar".into() } else { name }, color, account }
            })
            .collect())
    }

    fn response(r: AppointmentParticipantResponse) -> &'static str {
        match r {
            AppointmentParticipantResponse::Accepted => "accepted",
            AppointmentParticipantResponse::Declined => "declined",
            AppointmentParticipantResponse::Tentative => "tentative",
            _ => "",
        }
    }

    fn text(item: &Appointment, f: impl Fn(&Appointment) -> Result<windows::core::HSTRING>) -> String {
        f(item).map(|t| t.to_string()).unwrap_or_default()
    }

    pub fn events(from: i64, to: i64) -> Result<Vec<Ev>> {
        let store = AppointmentManager::RequestStoreAsync(AppointmentStoreAccessType::AllCalendarsReadOnly)?.get()?;
        let known = calendars().unwrap_or_default();
        let options = FindAppointmentsOptions::new()?;
        let wanted = options.FetchProperties()?;
        for name in AppointmentProperties::DefaultProperties()? {
            wanted.Append(&name)?;
        }
        for name in [
            AppointmentProperties::Subject()?,
            AppointmentProperties::Location()?,
            AppointmentProperties::StartTime()?,
            AppointmentProperties::Duration()?,
            AppointmentProperties::AllDay()?,
            AppointmentProperties::Details()?,
            AppointmentProperties::Uri()?,
            AppointmentProperties::Organizer()?,
            AppointmentProperties::Invitees()?,
            AppointmentProperties::Reminder()?,
            AppointmentProperties::Recurrence()?,
            AppointmentProperties::OnlineMeetingLink()?,
            AppointmentProperties::IsCanceledMeeting()?,
            AppointmentProperties::BusyStatus()?,
            AppointmentProperties::UserResponse()?,
        ] {
            // Windows keeps a name once: adding it twice is not an error worth stopping for.
            let _ = wanted.Append(&name);
        }
        options.SetMaxCount(MOST)?;
        let found = store.FindAppointmentsAsyncWithOptions(DateTime { UniversalTime: to_windows(from) }, TimeSpan { Duration: (to - from) * TICKS_PER_MS }, &options)?.get()?;
        let mut out = Vec::new();
        for item in found {
            if item.IsCanceledMeeting().unwrap_or(false) {
                continue;
            }
            let start = from_windows(item.StartTime()?.UniversalTime);
            let length = (item.Duration()?.Duration / TICKS_PER_MS).max(0);
            let all_day = item.AllDay().unwrap_or(false);
            let end = if all_day { start + length.max(86_400_000) } else { start + length };
            let calendar_id = text(&item, |i| i.CalendarId());
            let local_id = text(&item, |i| i.LocalId());
            let source = known.iter().find(|s| s.id == calendar_id);
            let place = text(&item, |i| i.Location());
            let notes = text(&item, |i| i.Details());
            let url = item.Uri().and_then(|u| u.AbsoluteUri()).map(|u| u.to_string()).unwrap_or_default();
            let online = text(&item, |i| i.OnlineMeetingLink());
            let title = text(&item, |i| i.Subject());
            let mut event = Map::new();
            event.insert("id".into(), json!(format!("win:{calendar_id}:{local_id}:{start}")));
            event.insert("calendarId".into(), json!(calendar_id));
            event.insert("title".into(), json!(if title.is_empty() { "(No title)".to_string() } else { title.clone() }));
            event.insert("start".into(), json!(ics::iso(start)));
            event.insert("end".into(), json!(ics::iso(end)));
            event.insert("allDay".into(), json!(all_day));
            if !place.is_empty() {
                event.insert("location".into(), json!(ics::tidy(&place).chars().take(300).collect::<String>()));
            }
            if !notes.is_empty() {
                event.insert("notes".into(), json!(notes.chars().take(4000).collect::<String>()));
            }
            if !url.is_empty() {
                event.insert("url".into(), json!(url));
            }
            let link = ics::call_link(&online).or_else(|| (online.starts_with("https://")).then(|| online.clone())).or_else(|| ics::call_link(&place)).or_else(|| ics::call_link(&url)).or_else(|| ics::call_link(&notes));
            if let Some(link) = link {
                event.insert("callLink".into(), json!(link));
            }
            event.insert("color".into(), json!(source.map_or("#4f8cff", |s| s.color.as_str())));
            let mut people: Vec<Value> = Vec::new();
            if let Ok(invitees) = item.Invitees() {
                for who in invitees {
                    let (name, email) = (who.DisplayName().map(|n| n.to_string()).unwrap_or_default(), who.Address().map(|n| n.to_string()).unwrap_or_default());
                    let mut p = Map::new();
                    p.insert("name".into(), json!(if name.is_empty() { email.clone() } else { name }));
                    if !email.is_empty() {
                        p.insert("email".into(), json!(email));
                    }
                    let status = who.Response().map(response).unwrap_or("");
                    if !status.is_empty() {
                        p.insert("status".into(), json!(status));
                    }
                    people.push(Value::Object(p));
                }
            }
            if let Ok(org) = item.Organizer() {
                let (name, email) = (org.DisplayName().map(|n| n.to_string()).unwrap_or_default(), org.Address().map(|n| n.to_string()).unwrap_or_default());
                if !email.is_empty() && !people.iter().any(|p| p["email"].as_str().is_some_and(|e| e.eq_ignore_ascii_case(&email))) {
                    people.insert(0, json!({"name": if name.is_empty() { email.clone() } else { name }, "email": email, "status": "organizer"}));
                }
            }
            if !people.is_empty() {
                event.insert("attendees".into(), Value::Array(people));
            }
            if let Ok(recurrence) = item.Recurrence() {
                let word = recurrence.Unit().ok().map(|u| match u {
                    AppointmentRecurrenceUnit::Daily => "daily",
                    AppointmentRecurrenceUnit::Weekly => "weekly",
                    AppointmentRecurrenceUnit::Monthly | AppointmentRecurrenceUnit::MonthlyOnDay => "monthly",
                    _ => "yearly",
                });
                if let Some(word) = word {
                    event.insert("repeat".into(), json!(word));
                }
            }
            if let Ok(before) = item.Reminder().and_then(|r| r.Value()) {
                event.insert("alerts".into(), json!([(before.Duration / (TICKS_PER_MS * 60_000)).max(0)]));
            }
            if item.UserResponse().is_ok_and(|r| r == AppointmentParticipantResponse::Declined) {
                event.insert("declined".into(), json!(true));
            }
            let busy = !item.BusyStatus().is_ok_and(|b| b == AppointmentBusyStatus::Free);
            if !busy {
                event.insert("free".into(), json!(true));
            }
            out.push(Ev { calendar: source.map(|s| s.name.clone()).unwrap_or_else(|| "Calendar".into()), busy, cal: Value::Object(event) });
        }
        out.sort_by(|a, b| a.cal["start"].as_str().cmp(&b.cal["start"].as_str()));
        Ok(out)
    }

    /// Adds an appointment to a calendar of Plume's own ("Plume") in the Windows calendar.
    pub fn create(title: &str, start: i64, end: i64, location: Option<&str>) -> Result<()> {
        let store = AppointmentManager::RequestStoreAsync(AppointmentStoreAccessType::AppCalendarsReadWrite)?.get()?;
        let mut mine = None;
        for calendar in store.FindAppointmentCalendarsAsync()?.get()? {
            if calendar.DisplayName().is_ok_and(|n| n.to_string() == "Plume") {
                mine = Some(calendar);
                break;
            }
        }
        let calendar = match mine {
            Some(c) => c,
            None => store.CreateAppointmentCalendarAsync(&"Plume".into())?.get()?,
        };
        let appointment = Appointment::new()?;
        appointment.SetSubject(&title.into())?;
        appointment.SetStartTime(DateTime { UniversalTime: to_windows(start) })?;
        appointment.SetDuration(TimeSpan { Duration: (end - start).max(60_000) * TICKS_PER_MS })?;
        if let Some(place) = location.filter(|l| !l.is_empty()) {
            appointment.SetLocation(&place.into())?;
        }
        calendar.SaveAppointmentAsync(&appointment)?.get()?;
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn times_survive_the_round_trip() {
            let ms = 1_796_400_000_000;
            assert_eq!(from_windows(to_windows(ms)), ms);
            assert_eq!(to_windows(0), 116_444_736_000_000_000);
        }

        /// `cargo test -- --ignored reads_this_calendar --nocapture` reads this computer's calendar. Counts only.
        #[test]
        #[ignore]
        fn reads_this_calendar() {
            let now = chrono::Utc::now().timestamp_millis();
            println!("calendars: {:?}", calendars().map(|c| c.len()));
            println!("events: {:?}", events(now - 30 * 86_400_000, now + 60 * 86_400_000).map(|e| e.len()));
        }
    }
}

/// Runs Windows work on a thread of its own, so a calendar that never answers cannot hold the caller.
fn aside<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let (tell, told) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tell.send(work());
    });
    told.recv_timeout(WINDOWS_WAIT).map_err(|_| "Windows did not answer in time.".to_string())?
}

#[cfg(windows)]
fn why(e: windows::core::Error) -> String {
    format!("Windows did not share the calendar: {}", e.message())
}

/// The calendars of the Windows calendar app.
pub fn windows_sources() -> Result<Vec<Source>, String> {
    #[cfg(windows)]
    {
        aside(|| system::calendars().map_err(why))
    }
    #[cfg(not(windows))]
    {
        Err("The calendar of this computer is only read on Windows.".into())
    }
}

/// The events of the Windows calendar app between two instants (milliseconds since 1970).
pub fn windows_events_between(from: i64, to: i64) -> Result<Vec<Ev>, String> {
    #[cfg(windows)]
    {
        if to <= from {
            return Ok(vec![]);
        }
        let to = to.min(from.saturating_add(LONGEST_SPAN_MS));
        aside(move || system::events(from, to).map_err(why))
    }
    #[cfg(not(windows))]
    {
        let _ = (from, to);
        Err("The calendar of this computer is only read on Windows.".into())
    }
}

/// Everything the assistant tools can see of the calendar between two instants: the Windows calendar when it can be read,
/// and the last downloaded copy of every ICS feed Plume keeps.
pub fn events_between(from: i64, to: i64) -> Vec<Ev> {
    let mut all = windows_events_between(from, to).unwrap_or_default();
    all.extend(ics::cached_events(&ics::cache_dir(), from, to).into_iter().map(|(calendar, busy, cal)| Ev { calendar, busy, cal }));
    all.sort_by(|a, b| a.cal["start"].as_str().cmp(&b.cal["start"].as_str()));
    all
}

/// Adds an event to Plume's own calendar in Windows. The answer is a sentence for the model.
pub fn create_event(title: &str, start: i64, end: i64, location: Option<&str>) -> String {
    #[cfg(windows)]
    {
        let (title_owned, place) = (title.to_string(), location.map(str::to_string));
        match aside(move || system::create(&title_owned, start, end, place.as_deref()).map_err(why)) {
            Ok(()) => format!("Added {title}"),
            Err(why) => format!("Failed: {why}"),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (start, end, location);
        format!("Failed: could not add {title}: the calendar is only available on Windows.")
    }
}

#[tauri::command(async)]
pub fn calendar_windows_events(from: String, to: String) -> Result<Value, String> {
    let (Some(from), Some(to)) = (ics::millis(&from), ics::millis(&to)) else { return Err("Bad dates.".into()) };
    Ok(Value::Array(windows_events_between(from, to)?.into_iter().map(|e| e.cal).collect()))
}

#[tauri::command(async)]
pub fn calendar_windows_calendars() -> Result<Value, String> {
    Ok(Value::Array(
        windows_sources()?
            .into_iter()
            .map(|s| json!({"id": s.id, "name": s.name, "color": s.color, "kind": "windows", "account": s.account}))
            .collect(),
    ))
}

#[tauri::command(async)]
pub fn calendar_ics_events(source: Value, from: String, to: String) -> Result<Value, String> {
    Ok(Value::Array(ics::events_for_source(&ics::cache_dir(), &source, &from, &to)?))
}
