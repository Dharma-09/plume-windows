#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `plume.exe --mcp` is a Model Context Protocol server on stdin/stdout (no window).
    if std::env::args().any(|a| a == "--mcp") {
        plume_app::mcp::run_stdio();
        return;
    }
    plume_app::run();
}
