use super::*;
use std::panic::catch_unwind;
#[path = "../reader/src/jobs.rs"]
mod jobs;
#[unsafe(no_mangle)]
pub extern "C" fn cb_abi_version() -> u32 {
    1
}

fn execute(input: Vec<u8>, cancel: &AtomicBool) -> Result<Vec<u8>> {
    check(cancel)?;
    let args = std::str::from_utf8(&input)?.split_terminator('\0');
    let parsed = Args::try_parse_from(std::iter::once("citybake-rs").chain(args))
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;
    run(&parsed, cancel)
}

/// Commands that write nothing: they run beside the one writer (a command that writes map
/// files or fetches). A request that starts otherwise counts as a writer.
const READERS: [&[u8]; 5] = [b"load", b"dump", b"stats", b"inspect", b"serve"];

fn writes(input: &[u8]) -> bool {
    let command = input.split(|&b| b == 0).next().unwrap_or_default();
    !READERS.contains(&command)
}
/// # Safety
/// Input must point to len readable bytes for the duration of this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cb_start(input: *const u8, len: usize) -> u64 {
    if input.is_null() || len == 0 || len > 1024 * 1024 {
        return 0;
    }
    catch_unwind(|| {
        // SAFETY: The caller guarantees the lifetime and readable span.
        let input = unsafe { std::slice::from_raw_parts(input, len) }.to_vec();
        jobs::start(writes(&input), None, move |c| execute(input, c))
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn cb_poll(id: u64) -> i32 {
    jobs::poll(id)
}
#[unsafe(no_mangle)]
pub extern "C" fn cb_cancel(id: u64) -> i32 {
    jobs::cancel(id)
}
#[unsafe(no_mangle)]
pub extern "C" fn cb_release(id: u64) -> i32 {
    jobs::release(id)
}
#[unsafe(no_mangle)]
pub extern "C" fn cb_size(id: u64) -> u64 {
    jobs::size(id)
}
/// # Safety
/// The caller must provide a writable buffer of capacity bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cb_copy(id: u64, offset: u64, dst: *mut u8, capacity: usize) -> usize {
    // SAFETY: The caller supplies the writable span.
    unsafe { jobs::copy(id, offset, dst, capacity) }
}
