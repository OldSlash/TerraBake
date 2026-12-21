//! Windows entry point. Keep all native dependencies in the private runtime folder.
#![windows_subsystem = "windows"]

use std::{env, ffi::c_void, os::windows::ffi::OsStrExt};

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryExW(path: *const u16, file: usize, flags: u32) -> usize;
    fn GetProcAddress(module: usize, name: *const u8) -> *const c_void;
}

#[link(name = "user32")]
unsafe extern "system" {
    fn MessageBoxW(owner: usize, text: *const u16, title: *const u16, flags: u32) -> i32;
}

fn launch() -> Result<(), String> {
    let exe = env::current_exe().map_err(|e| e.to_string())?;
    let runtime = exe
        .parent()
        .ok_or("Missing application folder")?
        .join("runtime");
    env::set_current_dir(&runtime)
        .map_err(|e| format!("Extract the entire WorldMaps folder. {e}"))?;
    let dll = runtime.join("worldmaps_client.dll");
    let file: Vec<u16> = dll.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: use the absolute packaged path and search only its directory and System32.
    let module = unsafe { LoadLibraryExW(file.as_ptr(), 0, 0x100 | 0x800) };
    if module == 0 {
        return Err(format!(
            "Cannot load the WorldMaps runtime. Extract all files. {}",
            std::io::Error::last_os_error()
        ));
    }
    // SAFETY: the module stays loaded and exports the matching system ABI.
    let entry = unsafe { GetProcAddress(module, c"worldmaps_main".as_ptr().cast()) };
    if entry.is_null() {
        return Err("Wrong client library".into());
    }
    let run: unsafe extern "system" fn(*mut u16, usize) -> i32 =
        unsafe { std::mem::transmute(entry) };
    let mut message = [0; 4096];
    // SAFETY: message is writable for the duration of this synchronous call.
    if unsafe { run(message.as_mut_ptr(), message.len()) } != 0 {
        return Err(String::from_utf16_lossy(&message)
            .trim_end_matches('\0')
            .to_string());
    }
    Ok(())
}

fn main() {
    if let Err(error) = launch() {
        if env::args_os().len() == 1 {
            let body: Vec<_> = error.encode_utf16().chain([0]).collect();
            let title: Vec<_> = "WorldMaps".encode_utf16().chain([0]).collect();
            // SAFETY: both buffers are terminated and live until the dialog closes.
            unsafe {
                MessageBoxW(0, body.as_ptr(), title.as_ptr(), 0x10);
            }
        }
        eprintln!("{error}");
        std::process::exit(1);
    }
}
