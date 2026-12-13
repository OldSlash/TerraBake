//! Windows double-click entry point. No second engine or user browser profile.
#![cfg_attr(windows, windows_subsystem = "windows")]

use anyhow::{Context, Result, ensure};
use clap::Parser;
use std::{env, path::PathBuf, process::Command};

fn launch(headless: bool) -> Result<()> {
    let exe = env::current_exe()?;
    env::set_current_dir(exe.parent().context("Missing application folder")?)?;
    ensure!(
        std::path::Path::new("viewer/index.html").is_file(),
        "Extract the complete WorldMaps folder before starting."
    );
    if headless {
        ensure!(
            env::args_os().nth(1).is_some_and(|v| v == "serve"),
            "Usage: worldmaps.exe [serve --port PORT]"
        );
        let args = citybake_native::Args::try_parse()?;
        citybake_native::run(&args, &std::sync::atomic::AtomicBool::new(false))?;
        return Ok(());
    }
    let edge = ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
        .into_iter()
        .filter_map(env::var_os)
        .map(|base| PathBuf::from(base).join("Microsoft/Edge/Application/msedge.exe"))
        .find(|p| p.is_file())
        .context("Microsoft Edge is required to display WorldMaps.")?;
    // A separate profile prevents forwarding to an existing browser process.
    // Closing the window can then stop the server and its queue cleanly.
    let profile = tempfile::Builder::new().prefix("worldmaps-").tempdir()?;
    citybake_native::desktop(|addr| {
        Command::new(edge)
            .arg(format!("--user-data-dir={}", profile.path().display()))
            .args([
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-mode",
                "--disable-extensions",
            ])
            .arg(format!("--app=http://{addr}/viewer/index.html?bake=1"))
            .spawn()
            .context("Could not open the map window")
    })
}

#[cfg(windows)]
fn show_error(message: &str) {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn MessageBoxW(owner: usize, text: *const u16, title: *const u16, flags: u32) -> i32;
    }
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<_>>();
    // SAFETY: The buffers are NUL-terminated and outlive the synchronous call.
    unsafe {
        MessageBoxW(0, wide(message).as_ptr(), wide("WorldMaps").as_ptr(), 0x10);
    }
}

fn main() {
    let headless = env::args_os().len() > 1;
    if let Err(err) = launch(headless) {
        #[cfg(windows)]
        if !headless {
            show_error(&format!(
                "{err:#}\n\nUse a writable folder and close any other copy using the same data."
            ));
        }
        eprintln!("{err:#}");
        std::process::exit(1);
    }
}
