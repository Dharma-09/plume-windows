//! Dictation through Windows.Media.SpeechRecognition (continuous). OWNER: R2. Based on D:\Code\twodots\src-tauri\src\voice.rs;
//! the Mac app's version is Sources/Plume/Dictation.swift.
//!
//! `speech_start` opens the microphone and keeps listening until `speech_stop`. While the person speaks, the words so far
//! arrive on the event `speech://result` as `{ text, final: false }`; each finished phrase comes as `{ text, final: true }`.
//! Trouble that starts after listening began arrives on `speech://error` (a message that says what to do). Trouble at the
//! start makes `speech_start` fail with the same message (and sends the event too).
//!
//! Windows' dictation works only with Settings > Privacy & security > Speech > "Online speech recognition" switched on, and
//! with a microphone Plume is allowed to use.

use serde_json::json;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

/// Which listening is current: late words from one that was stopped are dropped.
static CURRENT: AtomicU64 = AtomicU64::new(0);
/// Set when Windows' online dictation ends by itself (status UserCanceled and the like) before anyone stopped it: the older,
/// on-this-PC engine (System.Speech through PowerShell) takes over.
static WINRT_DIED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg_attr(not(windows), allow(dead_code))]
const NO_SPEECH_POLICY: &str = "Speech privacy policy is off: turn on \"Online speech recognition\" under Windows Settings > Privacy & security > Speech, then try again.";
#[cfg_attr(not(windows), allow(dead_code))]
const NO_MICROPHONE: &str = "No microphone: connect one, and allow Plume to use it under Windows Settings > Privacy & security > Microphone.";

#[cfg_attr(not(windows), allow(dead_code))]
fn tell_result(app: &AppHandle, text: &str, last: bool) {
    eprintln!("[speech] result final={last}: {text}");
    let _ = app.emit("speech://result", json!({ "text": text, "final": last }));
}

fn tell_error(app: &AppHandle, message: &str) {
    eprintln!("[speech] error: {message}");
    let _ = app.emit("speech://error", message);
}

#[cfg(windows)]
mod system {
    use super::*;
    use windows::core::{Error, Ref};
    use windows::Foundation::{TimeSpan, TypedEventHandler};
    use windows::Media::SpeechRecognition::{
        SpeechContinuousRecognitionCompletedEventArgs, SpeechContinuousRecognitionResultGeneratedEventArgs, SpeechContinuousRecognitionSession, SpeechRecognitionConfidence,
        SpeechRecognitionHypothesisGeneratedEventArgs, SpeechRecognitionResultStatus, SpeechRecognizer,
    };

    pub struct Ears {
        recognizer: SpeechRecognizer,
        session: SpeechContinuousRecognitionSession,
    }

    impl Drop for Ears {
        fn drop(&mut self) {
            // Stopping (rather than cancelling) lets the last phrase come through.
            if let Ok(stopping) = self.session.StopAsync() {
                let _ = stopping.get();
            }
            let _ = self.recognizer.Close();
        }
    }

    /// Windows' reasons, in words that say what to do.
    pub fn why(error: Error) -> String {
        match error.code().0 as u32 {
            0x8004_5509 => NO_SPEECH_POLICY.into(),
            0x8007_0005 => NO_MICROPHONE.into(),
            code => format!("Windows could not listen ({code:#010x}). {}", error.message().trim()),
        }
    }

    pub fn describe(status: SpeechRecognitionResultStatus) -> String {
        match status {
            SpeechRecognitionResultStatus::MicrophoneUnavailable => NO_MICROPHONE.into(),
            SpeechRecognitionResultStatus::TopicLanguageNotSupported | SpeechRecognitionResultStatus::GrammarLanguageMismatch => {
                "Windows has no speech recognition for this language. Add one under Settings > Time & language > Speech.".into()
            }
            SpeechRecognitionResultStatus::NetworkFailure => "Dictation needs the internet (Windows sends the sound to Microsoft when Online speech recognition is on).".into(),
            SpeechRecognitionResultStatus::AudioQualityFailure => "Windows could not hear clearly. Check the microphone.".into(),
            other => format!("Windows stopped listening ({}).", other.0),
        }
    }

    pub fn listen(app: &AppHandle, id: u64) -> Result<Ears, String> {
        let recognizer = SpeechRecognizer::new().map_err(why)?;
        // The default constraints are Windows' free dictation.
        let made = recognizer.CompileConstraintsAsync().and_then(|op| op.get()).map_err(why)?;
        match made.Status().map_err(why)? {
            SpeechRecognitionResultStatus::Success => {}
            other => return Err(describe(other)),
        }
        let session = recognizer.ContinuousRecognitionSession().map_err(why)?;
        // Listen for as long as it is wanted, not for twenty seconds of quiet.
        session.SetAutoStopSilenceTimeout(TimeSpan { Duration: 24 * 3600 * 10_000_000 }).map_err(why)?;
        let tell = app.clone();
        recognizer
            .HypothesisGenerated(&TypedEventHandler::new(move |_, event: Ref<SpeechRecognitionHypothesisGeneratedEventArgs>| {
                if let Some(event) = event.as_ref() {
                    let text = event.Hypothesis()?.Text()?.to_string();
                    if CURRENT.load(Ordering::SeqCst) == id && !text.trim().is_empty() {
                        tell_result(&tell, text.trim(), false);
                    }
                }
                Ok(())
            }))
            .map_err(why)?;
        let tell = app.clone();
        session
            .ResultGenerated(&TypedEventHandler::new(move |_, event: Ref<SpeechContinuousRecognitionResultGeneratedEventArgs>| {
                if let Some(event) = event.as_ref() {
                    let result = event.Result()?;
                    let text = result.Text()?.to_string();
                    if CURRENT.load(Ordering::SeqCst) == id && result.Confidence()? != SpeechRecognitionConfidence::Rejected && !text.trim().is_empty() {
                        tell_result(&tell, text.trim(), true);
                    }
                }
                Ok(())
            }))
            .map_err(why)?;
        let tell = app.clone();
        let again = session.clone();
        session
            .Completed(&TypedEventHandler::new(move |_, event: Ref<SpeechContinuousRecognitionCompletedEventArgs>| {
                if CURRENT.load(Ordering::SeqCst) != id {
                    return Ok(());
                }
                let status = event.as_ref().map(|e| e.Status()).transpose()?.unwrap_or(SpeechRecognitionResultStatus::Success);
                eprintln!("[speech] session completed: status {}", status.0);
                match status {
                    // Ended for want of speech: go on listening (from another thread; this one belongs to Windows).
                    SpeechRecognitionResultStatus::Success | SpeechRecognitionResultStatus::TimeoutExceeded => {
                        let (again, tell) = (again.clone(), tell.clone());
                        std::thread::spawn(move || {
                            if CURRENT.load(Ordering::SeqCst) == id {
                                if let Err(e) = again.StartAsync().and_then(|op| op.get()) {
                                    tell_error(&tell, &why(e));
                                }
                            }
                        });
                    }
                    SpeechRecognitionResultStatus::UserCanceled => WINRT_DIED.store(true, Ordering::SeqCst),
                    other => {
                        WINRT_DIED.store(true, Ordering::SeqCst);
                        tell_error(&tell, &describe(other));
                    }
                }
                Ok(())
            }))
            .map_err(why)?;
        session.StartAsync().and_then(|op| op.get()).map_err(why)?;
        Ok(Ears { recognizer, session })
    }
}

#[cfg(not(windows))]
mod system {
    use super::*;
    pub struct Ears;
    pub fn listen(_: &AppHandle, _: u64) -> Result<Ears, String> {
        Err("Dictation needs Windows.".into())
    }
}

/// The older speech engine of Windows (System.Speech), which works wholly on this PC with no online setting. It is reached
/// through a PowerShell that lives while dictation is on; it prints `partial:` and `said:` lines. Same idea as TwoDots' voice.rs.
mod older {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::{Child, Command, Stdio};

    // No double quotes in here, and nothing of anyone's is put into it.
    const SCRIPT: &str = r"
$ErrorActionPreference = 'Stop'
function Tell($line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }
try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Add-Type -AssemblyName System.Speech
  $lang = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName
  $all = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
  $found = @($all | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $lang })
  if (-not $found) { $found = @($all | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'en' }) }
  if (-not $found) { Tell 'error:Windows has no speech engine of the older kind installed.'; exit }
  $ears = New-Object System.Speech.Recognition.SpeechRecognitionEngine($found[0])
  $ears.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  if ($env:PLUME_WAVE) { $ears.SetInputToWaveFile($env:PLUME_WAVE) } else { $ears.SetInputToDefaultAudioDevice() }
  Register-ObjectEvent -InputObject $ears -EventName SpeechHypothesized -Action { Tell ('partial:' + $Event.SourceEventArgs.Result.Text) } | Out-Null
  Register-ObjectEvent -InputObject $ears -EventName SpeechRecognized -Action { Tell ('said:' + $Event.SourceEventArgs.Result.Text) } | Out-Null
  Register-ObjectEvent -InputObject $ears -EventName RecognizeCompleted -Action { Tell 'done' } | Out-Null
  Tell 'ready'
  $ears.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
  while ($true) { Start-Sleep -Milliseconds 200 }
} catch { Tell ('error:' + $_.Exception.Message) }
";

    pub struct Ears(Child);
    impl Drop for Ears {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    pub fn listen(app: &AppHandle, id: u64) -> Result<Ears, String> {
        let windows = std::env::var_os("SystemRoot").ok_or("Dictation needs Windows.")?;
        let mut command = Command::new(std::path::Path::new(&windows).join("System32/WindowsPowerShell/v1.0/powershell.exe"));
        command.args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no console window
        let mut child = command.spawn().map_err(|e| format!("Windows could not listen. {e}"))?;
        let out = child.stdout.take().ok_or("Windows could not listen.")?;
        let app = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(out).split(b'\n').map_while(Result::ok) {
                let line = String::from_utf8_lossy(&line).trim().to_string();
                if CURRENT.load(Ordering::SeqCst) != id {
                    break;
                }
                if let Some(t) = line.strip_prefix("partial:") {
                    if !t.trim().is_empty() {
                        tell_result(&app, t.trim(), false);
                    }
                } else if let Some(t) = line.strip_prefix("said:") {
                    if !t.trim().is_empty() {
                        tell_result(&app, t.trim(), true);
                    }
                } else if let Some(t) = line.strip_prefix("error:") {
                    tell_error(&app, &format!("Windows could not listen. {}", t.chars().take(200).collect::<String>()));
                }
            }
        });
        Ok(Ears(child))
    }
}

#[allow(dead_code)]
enum Listening {
    #[allow(dead_code)]
    Online(system::Ears),
    Older(older::Ears),
}

static EARS: Mutex<Option<Listening>> = Mutex::new(None);

/// Starts continuous dictation. Does nothing if it is already listening.
#[tauri::command(async)]
pub fn speech_start(app: AppHandle) -> Result<(), String> {
    eprintln!("[speech] start requested");
    let mut ears = EARS.lock().unwrap();
    if ears.is_some() {
        return Ok(());
    }
    let id = CURRENT.fetch_add(1, Ordering::SeqCst) + 1;
    WINRT_DIED.store(false, Ordering::SeqCst);
    // The older engine first: it works wholly on this PC, needs no online setting, and does not cancel itself the way Windows'
    // online dictation does on many PCs. The online engine is the fallback if the older one cannot be started.
    match older::listen(&app, id) {
        Ok(found) => {
            eprintln!("[speech] listening (older engine)");
            *ears = Some(Listening::Older(found));
            Ok(())
        }
        Err(older_why) => match system::listen(&app, id) {
            Ok(found) => {
                eprintln!("[speech] listening (online)");
                *ears = Some(Listening::Online(found));
                Ok(())
            }
            Err(why) => {
                CURRENT.fetch_add(1, Ordering::SeqCst);
                let why = if why.is_empty() { older_why } else { why };
                tell_error(&app, &why);
                Err(why)
            }
        },
    }
}

/// Stops listening. The last phrase may still arrive just before this returns.
#[tauri::command(async)]
pub fn speech_stop() -> Result<(), String> {
    // Dropping the ears stops the session; the phrase it was in the middle of still comes through under the current id.
    let found = EARS.lock().unwrap().take();
    drop(found);
    CURRENT.fetch_add(1, Ordering::SeqCst);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hints_say_what_to_do() {
        assert!(NO_SPEECH_POLICY.contains("Online speech recognition") && NO_SPEECH_POLICY.contains("policy"));
        assert!(NO_MICROPHONE.starts_with("No microphone"));
    }

    #[test]
    fn stopping_when_not_listening_is_fine() {
        assert!(speech_stop().is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn windows_codes_become_hints() {
        use windows::core::{Error, HRESULT};
        assert_eq!(system::why(Error::from_hresult(HRESULT(0x8004_5509u32 as i32))), NO_SPEECH_POLICY);
        assert_eq!(system::why(Error::from_hresult(HRESULT(0x8007_0005u32 as i32))), NO_MICROPHONE);
        assert!(system::why(Error::from_hresult(HRESULT(0x8000_4005u32 as i32))).starts_with("Windows could not listen"));
    }
}

#[cfg(all(test, windows))]
mod probe {
    use windows::Media::SpeechRecognition::SpeechRecognizer;
    /// Run by hand: cargo test --lib speech_probe -- --ignored --nocapture
    #[test]
    #[ignore]
    fn speech_probe() {
        match SpeechRecognizer::new() {
            Err(e) => println!("NEW FAILED {:#010x} {}", e.code().0 as u32, e.message()),
            Ok(r) => match r.CompileConstraintsAsync().and_then(|op| op.get()) {
                Err(e) => println!("COMPILE FAILED {:#010x} {}", e.code().0 as u32, e.message()),
                Ok(res) => {
                    println!("COMPILE STATUS {:?}", res.Status().map(|s| s.0));
                    let session = r.ContinuousRecognitionSession().unwrap();
                    use windows::Foundation::TypedEventHandler;
                    let _ = r.HypothesisGenerated(&TypedEventHandler::new(|_, e: windows::core::Ref<windows::Media::SpeechRecognition::SpeechRecognitionHypothesisGeneratedEventArgs>| { if let Some(e) = e.as_ref() { println!("HYP {}", e.Hypothesis()?.Text()?); } Ok(()) }));
                    let _ = session.ResultGenerated(&TypedEventHandler::new(|_, e: windows::core::Ref<windows::Media::SpeechRecognition::SpeechContinuousRecognitionResultGeneratedEventArgs>| { if let Some(e) = e.as_ref() { println!("RESULT {}", e.Result()?.Text()?); } Ok(()) }));
                    let _ = session.Completed(&TypedEventHandler::new(|_, e: windows::core::Ref<windows::Media::SpeechRecognition::SpeechContinuousRecognitionCompletedEventArgs>| { if let Some(e) = e.as_ref() { println!("COMPLETED status {}", e.Status()?.0); } Ok(()) }));
                    match session.StartAsync().and_then(|op| op.get()) {
                        Err(e) => println!("START FAILED {:#010x} {}", e.code().0 as u32, e.message()),
                        Ok(()) => { println!("STARTED OK, listening 12s"); std::thread::sleep(std::time::Duration::from_secs(12)); let _ = session.StopAsync().and_then(|o| o.get()); println!("STOPPED"); }
                    }
                }
            },
        }
    }
}
