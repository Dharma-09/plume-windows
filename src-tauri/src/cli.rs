//! Running signed-in assistant CLIs (claude, codex, gemini, copilot, ollama) as text filters. OWNER: R2.
//! Port of Sources/Plume/AICommand.swift (private working folder, trimmed environment, text on stdin, no credentials or
//! prompts in process arguments, a deadline) and AIConnections.swift.
//!
//! Only the executables on the fixed list below can be found or run, and only under those exact names: a path, another
//! program, or a file the user points at is refused, so a page cannot turn this into "run anything".

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// The programs Plume may run, by name.
pub const ALLOWED: &[&str] = &["claude", "codex", "gemini", "copilot", "ollama"];
const DEFAULT_TIMEOUT_MS: u64 = 120_000;
const LONGEST_TIMEOUT_MS: u64 = 600_000;
/// As much output as is kept (the rest is read and thrown away so the program never blocks on a full pipe).
const MOST_OUTPUT: usize = 1_048_576;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Extensions tried for a name, best first: a real program before a shim.
const EXTENSIONS: &[&str] = &["exe", "cmd", "bat"];

/// The allowed name a command stands for ("claude", "Claude.exe", "claude.cmd"), or None. Paths never match.
pub fn allowed(command: &str) -> Option<&'static str> {
    let lower = command.trim().to_ascii_lowercase();
    let stem = EXTENSIONS.iter().find_map(|e| lower.strip_suffix(&format!(".{e}"))).unwrap_or(&lower);
    ALLOWED.iter().copied().find(|a| *a == stem)
}

fn var(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Where these tools usually live besides PATH: npm's global folder, Claude Code's own install, the user's local bin, and so on.
fn common_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let home = var("USERPROFILE");
    let (appdata, local) = (var("APPDATA"), var("LOCALAPPDATA"));
    if let Some(a) = &appdata {
        dirs.push(a.join("npm"));
    }
    if let Some(h) = &home {
        for rest in [".claude\\local", ".claude\\bin", ".local\\bin", ".volta\\bin", ".bun\\bin", ".npm-global", "scoop\\shims", ".cargo\\bin", ".codex\\bin"] {
            dirs.push(h.join(rest));
        }
    }
    if let Some(l) = &local {
        for rest in ["Programs\\Ollama", "Programs\\claude", "Programs\\Claude Code", "pnpm", "Microsoft\\WindowsApps", "Microsoft\\WinGet\\Links"] {
            dirs.push(l.join(rest));
        }
    }
    for pf in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(p) = var(pf) {
            dirs.push(p.join("nodejs"));
            dirs.push(p.join("Ollama"));
        }
    }
    dirs
}

/// PATH first (the person's own setup wins), then the usual places. Relative entries are skipped: nothing is found "here".
fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    dirs.extend(common_dirs());
    let mut seen = Vec::new();
    dirs.retain(|d| d.is_absolute() && !seen.contains(d) && {
        seen.push(d.clone());
        true
    });
    dirs
}

/// The program for an allowed name in the given folders.
pub fn find_in(dirs: &[PathBuf], name: &str) -> Option<PathBuf> {
    let name = allowed(name)?;
    dirs.iter().find_map(|dir| EXTENSIONS.iter().map(|e| dir.join(format!("{name}.{e}"))).find(|p| p.is_file()))
}

pub fn find(name: &str) -> Option<PathBuf> {
    find_in(&search_dirs(), name)
}

/// The environment a program is given: what it needs to run and find its own sign-in, and nothing else (the Mac app does
/// the same: the CLI owns authentication, so API keys of ours are not passed on).
fn environment() -> Vec<(String, std::ffi::OsString)> {
    const KEEP: &[&str] = &[
        "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "HOME", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "ProgramData",
        "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "ALLUSERSPROFILE", "PUBLIC", "USERNAME", "USERDOMAIN",
        "COMPUTERNAME", "OS", "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "NUMBER_OF_PROCESSORS", "LANG", "LC_ALL", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "OLLAMA_HOST", "OLLAMA_MODELS",
        "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "ALL_PROXY", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS",
    ];
    let mut env: Vec<(String, std::ffi::OsString)> = KEEP.iter().filter_map(|k| std::env::var_os(k).map(|v| (k.to_string(), v))).collect();
    if let Ok(path) = std::env::join_paths(search_dirs()) {
        env.push(("PATH".into(), path));
    }
    env.push(("NO_COLOR".into(), "1".into()));
    env
}

/// Reads a pipe to the end, keeping the first `MOST_OUTPUT` bytes.
fn drain(mut pipe: impl Read + Send + 'static) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let (mut kept, mut chunk) = (Vec::new(), [0u8; 8192]);
        while let Ok(n) = pipe.read(&mut chunk) {
            if n == 0 {
                break;
            }
            if kept.len() < MOST_OUTPUT {
                kept.extend_from_slice(&chunk[..n.min(MOST_OUTPUT - kept.len())]);
            }
        }
        kept
    })
}

#[derive(Debug)]
pub struct Output {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

/// A private working folder, removed afterwards (the Mac app does the same).
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> std::io::Result<Scratch> {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
        let path = std::env::temp_dir().join(format!("Plume-{}-{nanos:x}", std::process::id()));
        std::fs::create_dir(&path)?;
        Ok(Scratch(path))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn kill_tree(child: &mut std::process::Child) {
    // A shim (.cmd) starts the real program as a child: take the whole tree down.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill").args(["/PID", &child.id().to_string(), "/T", "/F"]).creation_flags(CREATE_NO_WINDOW).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Runs a program with text on stdin, without a console window, and waits at most `timeout`. `Err(None)` means timed out.
fn capture(program: &Path, args: &[String], stdin: &str, timeout: Duration, trimmed_environment: bool) -> Result<Output, Option<String>> {
    let scratch = Scratch::new().map_err(|e| Some(format!("Could not make a working folder: {e}")))?;
    let mut command = Command::new(program);
    command.args(args).current_dir(&scratch.0).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if trimmed_environment {
        command.env_clear().envs(environment());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn().map_err(|e| Some(format!("Could not start it: {e}")))?;
    let mut pipe = child.stdin.take();
    let text = stdin.as_bytes().to_vec();
    let writer = std::thread::spawn(move || {
        if let Some(pipe) = pipe.as_mut() {
            // A program that does not read its input closes the pipe: not an error here.
            let _ = pipe.write_all(&text);
        }
        drop(pipe);
    });
    let (out, err) = (drain(child.stdout.take().unwrap()), drain(child.stderr.take().unwrap()));
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() >= deadline => {
                kill_tree(&mut child);
                let _ = writer.join();
                let _ = (out.join(), err.join());
                return Err(None);
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(40)),
            Err(e) => return Err(Some(e.to_string())),
        }
    };
    let _ = writer.join();
    let text = |bytes: Vec<u8>| String::from_utf8_lossy(&bytes).trim().to_string();
    Ok(Output { code: status.code().unwrap_or(-1), stdout: text(out.join().unwrap_or_default()), stderr: text(err.join().unwrap_or_default()) })
}

/// The first line of `--version`, short.
fn version_of(program: &Path) -> Option<String> {
    let out = capture(program, &["--version".to_string()], "", Duration::from_secs(5), true).ok()?;
    if out.code != 0 {
        return None;
    }
    out.stdout.lines().chain(out.stderr.lines()).map(str::trim).find(|l| !l.is_empty()).map(|l| l.chars().take(80).collect())
}

/// Which of the given executables are on this PC, with their path and version. Names that are not on the list of allowed
/// programs come back with no path.
#[tauri::command(async)]
pub fn cli_detect(names: Vec<String>) -> Result<Value, String> {
    let dirs = search_dirs();
    let jobs: Vec<_> = names
        .into_iter()
        .take(20)
        .map(|name| {
            let found = find_in(&dirs, &name);
            std::thread::spawn(move || match found {
                Some(path) => {
                    let version = version_of(&path);
                    let mut entry = json!({"name": name, "path": path.to_string_lossy()});
                    if let Some(v) = version {
                        entry["version"] = json!(v);
                    }
                    entry
                }
                None => json!({"name": name, "path": null}),
            })
        })
        .collect();
    Ok(Value::Array(jobs.into_iter().filter_map(|j| j.join().ok()).collect()))
}

fn friendly(name: &str, out: &Output) -> String {
    let diagnostic = format!("{} {}", out.stderr, out.stdout).to_lowercase();
    if diagnostic.contains("unexpected argument") || diagnostic.contains("unknown option") {
        format!("Update {name} to the latest version and try again.")
    } else if diagnostic.contains("not logged in") || diagnostic.contains("unauthorized") || diagnostic.contains("please run /login") {
        format!("Sign in to {name} and check the connection again.")
    } else if diagnostic.contains("quota") || diagnostic.contains("rate limit") || diagnostic.contains("usage limit") {
        format!("{name} reached a usage limit. Check your account and try later.")
    } else {
        String::new()
    }
}

/// Runs an allowed command with arguments and text on stdin; returns {code, stdout, stderr}. A command that is not on the
/// list, is not installed, or runs past the time limit is an error. A command that exits with a code is not: the page decides.
#[tauri::command(async)]
pub fn cli_run(o: Value) -> Result<Value, String> {
    let command = o["command"].as_str().ok_or("No command.")?;
    let name = allowed(command).ok_or_else(|| format!("{command} is not one of the programs Plume may run."))?;
    let args: Vec<String> = match o["args"].as_array() {
        None => vec![],
        Some(list) if list.len() <= 64 => list.iter().map(|a| a.as_str().map(str::to_string).ok_or("Arguments must be text.")).collect::<Result<_, _>>()?,
        Some(_) => return Err("Too many arguments.".into()),
    };
    if args.iter().any(|a| a.len() > 8192 || a.contains('\0')) {
        return Err("An argument is too long.".into());
    }
    let stdin = o["stdin"].as_str().unwrap_or("");
    if stdin.len() > 8 * 1024 * 1024 {
        return Err("The text to send is too long.".into());
    }
    let timeout = o["timeoutMs"].as_u64().unwrap_or(DEFAULT_TIMEOUT_MS).clamp(1000, LONGEST_TIMEOUT_MS);
    let program = find(name).ok_or_else(|| format!("{name} is not installed on this PC."))?;
    match capture(&program, &args, stdin, Duration::from_millis(timeout), true) {
        Ok(out) => {
            let _ = friendly(name, &out);
            Ok(json!({"code": out.code, "stdout": out.stdout, "stderr": out.stderr}))
        }
        Err(None) => Err(format!("{name} timed out. Check your connection and try again.")),
        Err(Some(why)) => Err(format!("Couldn't launch {name}. Check its installation. ({why})")),
    }
}

/// For the MCP installer: runs an allowed program with fixed arguments and no input. Returns its output.
pub fn run_fixed(name: &str, args: &[&str], timeout: Duration) -> Result<Output, String> {
    let program = find(name).ok_or_else(|| format!("{name} is not installed on this PC."))?;
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    capture(&program, &args, "", timeout, true).map_err(|why| why.unwrap_or_else(|| format!("{name} timed out.")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_listed_names_are_allowed() {
        for ok in ["claude", "Claude", "claude.exe", "CODEX.CMD", "gemini", "copilot", "ollama.bat", " ollama "] {
            assert!(allowed(ok).is_some(), "{ok}");
        }
        for bad in ["", "powershell", "cmd", "claude2", "C:\\Windows\\claude.exe", "..\\claude", "./claude", "claude;calc", "claude.ps1", "claude.exe.exe", "node", "git"] {
            assert!(allowed(bad).is_none(), "{bad}");
        }
        assert_eq!(allowed("Claude.EXE"), Some("claude"));
    }

    #[test]
    fn a_name_is_found_in_the_given_folders_best_extension_first() {
        let dir = std::env::temp_dir().join(format!("plume-cli-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("codex.cmd"), "@echo off").unwrap();
        std::fs::write(dir.join("claude.cmd"), "@echo off").unwrap();
        std::fs::write(dir.join("claude.exe"), "").unwrap();
        std::fs::write(dir.join("node.exe"), "").unwrap();
        let dirs = vec![dir.clone()];
        assert_eq!(find_in(&dirs, "claude"), Some(dir.join("claude.exe")));
        assert_eq!(find_in(&dirs, "codex"), Some(dir.join("codex.cmd")));
        assert_eq!(find_in(&dirs, "gemini"), None);
        // a program that is not on the list is never found, even if it is there
        assert_eq!(find_in(&dirs, "node"), None);
        assert_eq!(find_in(&[PathBuf::from("relative")], "claude"), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn run_refuses_what_is_not_on_the_list() {
        assert!(cli_run(json!({"command": "powershell", "args": ["-c", "calc"]})).unwrap_err().contains("not one of the programs"));
        assert!(cli_run(json!({"command": "C:\\Windows\\System32\\cmd.exe"})).is_err());
        assert!(cli_run(json!({"args": []})).is_err());
        assert!(cli_run(json!({"command": "claude", "args": [1]})).is_err());
    }

    #[test]
    fn detect_gives_no_path_for_names_off_the_list() {
        let found = cli_detect(vec!["cmd".into(), "notepad".into()]).unwrap();
        assert_eq!(found, json!([{"name": "cmd", "path": null}, {"name": "notepad", "path": null}]));
    }

    #[test]
    fn the_environment_carries_no_api_keys() {
        std::env::set_var("ANTHROPIC_API_KEY", "secret");
        std::env::set_var("OPENAI_API_KEY", "secret");
        let env = environment();
        assert!(!env.iter().any(|(k, _)| k.ends_with("_API_KEY")));
        assert!(env.iter().any(|(k, v)| k == "NO_COLOR" && v == "1"));
        assert!(env.iter().any(|(k, _)| k == "PATH"));
    }

    #[cfg(windows)]
    fn system32(name: &str) -> PathBuf {
        PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32").join(name)
    }

    #[cfg(windows)]
    #[test]
    fn text_goes_in_and_comes_out_without_a_window() {
        // findstr copies the lines of stdin that match: "." is every line
        let out = capture(&system32("findstr.exe"), &[".".to_string()], "first line\nsecond line\n", Duration::from_secs(10), true).unwrap();
        assert_eq!(out.code, 0);
        assert_eq!(out.stdout.replace("\r\n", "\n"), "first line\nsecond line");
    }

    #[cfg(windows)]
    #[test]
    fn a_slow_program_is_stopped_at_the_deadline() {
        let started = Instant::now();
        let result = capture(&system32("ping.exe"), &["-n".to_string(), "20".to_string(), "127.0.0.1".to_string()], "", Duration::from_millis(500), true);
        assert!(matches!(result, Err(None)));
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[cfg(windows)]
    #[test]
    fn an_exit_code_and_stderr_come_back() {
        let out = capture(&system32("findstr.exe"), &["/x".to_string(), "nothing-matches-this".to_string()], "abc\n", Duration::from_secs(10), true).unwrap();
        assert_eq!(out.code, 1);
        assert!(out.stdout.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn a_large_input_does_not_block_the_pipes() {
        let big = "x".repeat(3_000_000) + "\n";
        let out = capture(&system32("findstr.exe"), &[".".to_string()], &big, Duration::from_secs(30), true).unwrap();
        assert_eq!(out.code, 0);
        assert!(out.stdout.len() >= 1000 && out.stdout.len() <= MOST_OUTPUT);
    }

    /// `cargo test -- --ignored detects_what_is_installed --nocapture` lists which of the allowed programs this PC has.
    #[test]
    #[ignore]
    fn detects_what_is_installed() {
        let names: Vec<String> = ALLOWED.iter().map(|n| n.to_string()).collect();
        println!("{}", cli_detect(names).unwrap());
    }
}
