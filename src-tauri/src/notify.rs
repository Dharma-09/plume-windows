//! Toast notifications with action buttons. OWNER: R1.
//!
//! Windows toast (Windows.UI.Notifications). A click on the body emits `notify://action` {tag, action:"open"}; a
//! click on a button emits {tag, action:<button id>}.
use serde::Deserialize;
use tauri::AppHandle;

#[derive(Deserialize, Debug, Clone)]
pub struct Action {
    pub id: String,
    pub title: String,
}

#[derive(Deserialize, Debug, Clone)]
pub struct Toast {
    pub title: String,
    pub body: Option<String>,
    #[serde(default)]
    pub actions: Vec<Action>,
    pub tag: Option<String>,
}

pub const AUMID: &str = "com.studionine.plume";

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

/// The `arguments` string of a toast or one of its buttons.
pub fn encode_args(action: &str, tag: Option<&str>) -> String {
    let mut s = url::form_urlencoded::Serializer::new(String::new());
    s.append_pair("a", action);
    if let Some(tag) = tag {
        s.append_pair("t", tag);
    }
    s.finish()
}

/// Back to (action, tag). A missing action means the body was clicked.
pub fn decode_args(args: &str) -> (String, Option<String>) {
    let (mut action, mut tag) = (String::new(), None);
    for (k, v) in url::form_urlencoded::parse(args.as_bytes()) {
        match k.as_ref() {
            "a" => action = v.into_owned(),
            "t" => tag = Some(v.into_owned()),
            _ => {}
        }
    }
    if action.is_empty() {
        action = "open".into();
    }
    (action, tag)
}

pub fn toast_xml(o: &Toast) -> String {
    let tag = o.tag.as_deref();
    let mut xml = format!(
        "<toast launch=\"{}\" activationType=\"foreground\"><visual><binding template=\"ToastGeneric\"><text>{}</text>",
        escape(&encode_args("open", tag)),
        escape(&o.title)
    );
    if let Some(body) = o.body.as_deref().filter(|b| !b.is_empty()) {
        xml.push_str(&format!("<text>{}</text>", escape(body)));
    }
    xml.push_str("</binding></visual>");
    if !o.actions.is_empty() {
        xml.push_str("<actions>");
        for a in o.actions.iter().take(5) {
            xml.push_str(&format!(
                "<action content=\"{}\" arguments=\"{}\" activationType=\"foreground\"/>",
                escape(&a.title),
                escape(&encode_args(&a.id, tag))
            ));
        }
        xml.push_str("</actions>");
    }
    xml.push_str("</toast>");
    xml
}

/// Toast tags are limited in length: a short stable hash of whatever the caller used.
fn short_tag(tag: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in tag.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

#[tauri::command]
pub fn notify_show(app: AppHandle, o: Toast) -> Result<(), String> {
    imp::show(&app, &o)
}

/// Registers the app's name and icon for toasts (unpackaged copies) and names the process. Call once at start.
pub fn prepare() {
    imp::prepare();
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::sync::{Mutex, Once};
    use tauri::Emitter;
    use windows::core::{Interface, HSTRING, IInspectable, PCWSTR};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
    use windows::UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager};

    /// Toasts that may still be clicked: dropping one would drop its handler.
    static ALIVE: Mutex<Vec<ToastNotification>> = Mutex::new(Vec::new());
    static ONCE: Once = Once::new();

    fn packaged() -> bool {
        use windows::core::PWSTR;
        use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFamilyName;
        let mut name = [0u16; 128];
        let mut length = name.len() as u32;
        // SAFETY: the buffer is local and its true length is given.
        let done = unsafe { GetCurrentPackageFamilyName(&mut length, Some(PWSTR(name.as_mut_ptr()))) };
        done == ERROR_SUCCESS && length > 1
    }

    fn set_value(subkey: &str, name: &str, value: &str) {
        let key: Vec<u16> = subkey.encode_utf16().chain(Some(0)).collect();
        let name: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
        let data: Vec<u16> = value.encode_utf16().chain(Some(0)).collect();
        // SAFETY: all buffers are NUL-terminated and live through the call; the size is in bytes.
        unsafe {
            let _ = RegSetKeyValueW(HKEY_CURRENT_USER, PCWSTR(key.as_ptr()), PCWSTR(name.as_ptr()), REG_SZ.0, Some(data.as_ptr().cast()), (data.len() * 2) as u32);
        }
    }

    pub fn prepare() {
        ONCE.call_once(|| {
            if packaged() {
                return;
            }
            let id: Vec<u16> = AUMID.encode_utf16().chain(Some(0)).collect();
            // SAFETY: NUL-terminated and alive for the call.
            unsafe {
                let _ = SetCurrentProcessExplicitAppUserModelID(PCWSTR(id.as_ptr()));
            }
            let key = format!("Software\\Classes\\AppUserModelId\\{AUMID}");
            set_value(&key, "DisplayName", "Plume");
            if let Some(local) = std::env::var_os("LOCALAPPDATA") {
                let dir = std::path::PathBuf::from(local).join("Plume");
                let icon = dir.join("icon.png");
                if std::fs::create_dir_all(&dir).is_ok() && (icon.exists() || std::fs::write(&icon, include_bytes!("../icons/128x128.png")).is_ok()) {
                    set_value(&key, "IconUri", &icon.to_string_lossy());
                }
            }
        });
    }

    pub fn show(app: &AppHandle, o: &Toast) -> Result<(), String> {
        prepare();
        show_inner(app, o).map_err(|e| e.to_string())
    }

    fn show_inner(app: &AppHandle, o: &Toast) -> windows::core::Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(toast_xml(o)))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        if let Some(tag) = o.tag.as_deref().filter(|t| !t.is_empty()) {
            toast.SetTag(&HSTRING::from(short_tag(tag)))?;
            toast.SetGroup(&HSTRING::from("plume"))?;
        }
        let app = app.clone();
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, args| {
            if let Some(args) = args.as_ref() {
                if let Ok(args) = args.cast::<ToastActivatedEventArgs>() {
                    let text = args.Arguments().map(|s| s.to_string()).unwrap_or_default();
                    let (action, tag) = decode_args(&text);
                    let _ = app.emit("notify://action", serde_json::json!({ "tag": tag, "action": action }));
                }
            }
            Ok(())
        }))?;
        let notifier = if packaged() { ToastNotificationManager::CreateToastNotifier()? } else { ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(AUMID))? };
        notifier.Show(&toast)?;
        let mut alive = ALIVE.lock().unwrap_or_else(|e| e.into_inner());
        alive.push(toast);
        if alive.len() > 30 {
            alive.remove(0);
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn prepare() {}
    pub fn show(_: &AppHandle, _: &Toast) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_round_trip() {
        let a = encode_args("join", Some("meet 1&2"));
        assert_eq!(decode_args(&a), ("join".to_string(), Some("meet 1&2".to_string())));
        assert_eq!(decode_args(""), ("open".to_string(), None));
    }

    #[test]
    fn xml_has_buttons_and_escapes() {
        let t = Toast {
            title: "Standup <now>".into(),
            body: Some("Room \"A\" & B".into()),
            actions: vec![Action { id: "join".into(), title: "Join".into() }, Action { id: "undo".into(), title: "Undo".into() }],
            tag: Some("m1".into()),
        };
        let x = toast_xml(&t);
        assert!(x.contains("Standup &lt;now&gt;"));
        assert!(x.contains("Room &quot;A&quot; &amp; B"));
        assert!(x.contains("content=\"Join\""));
        assert!(x.contains("content=\"Undo\""));
        assert!(x.contains("activationType=\"foreground\""));
        assert!(x.matches("<action ").count() == 2);
    }

    #[test]
    fn short_tags_are_short_and_stable() {
        assert_eq!(short_tag("abc").len(), 16);
        assert_eq!(short_tag("abc"), short_tag("abc"));
        assert_ne!(short_tag("abc"), short_tag("abd"));
    }
}
