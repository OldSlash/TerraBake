//! Bounded async interface. A handle owns its worker until the terminal result
//! has been released. No managed pointers survive a call.
use anyhow::Result;
use std::{
    collections::HashMap,
    sync::atomic::{AtomicBool, Ordering},
};
use std::{
    panic::{AssertUnwindSafe, catch_unwind},
    sync::{Arc, LazyLock, Mutex, MutexGuard, OnceLock},
    thread::JoinHandle,
};

const INVALID: i32 = -1;
const RUNNING: i32 = 0;
const READY: i32 = 1;
const FAILED: i32 = 2;
const CANCELLED: i32 = 3;
struct Job {
    cancelled: AtomicBool,
    result: OnceLock<(i32, Vec<u8>)>,
}
struct Entry {
    job: Arc<Job>,
    worker: JoinHandle<()>,
    write: bool,
}
static JOBS: LazyLock<Mutex<HashMap<u64, Entry>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
fn registry() -> MutexGuard<'static, HashMap<u64, Entry>> {
    JOBS.lock().unwrap_or_else(|p| p.into_inner())
}
fn lookup(id: u64) -> Option<Arc<Job>> {
    registry().get(&id).map(|e| e.job.clone())
}

pub fn start(
    write: bool,
    execute: impl FnOnce(&AtomicBool) -> Result<Vec<u8>> + Send + 'static,
) -> u64 {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let mut entries = registry();
    if entries.len() >= 32
        || entries.values().filter(|e| !e.worker.is_finished()).count() >= 4
        || write && entries.values().any(|e| e.write && !e.worker.is_finished())
    {
        return 0;
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let job = Arc::new(Job {
        cancelled: AtomicBool::new(false),
        result: OnceLock::new(),
    });
    let task = job.clone();
    let Ok(worker) = std::thread::Builder::new()
        .name(format!("citybake-{id}"))
        .spawn(move || {
            let result = catch_unwind(AssertUnwindSafe(|| execute(&task.cancelled)));
            let data = match result {
                Ok(Ok(bytes)) => (READY, bytes),
                Ok(Err(e)) if e.root_cause().to_string() == "cancelled" => {
                    (CANCELLED, b"cancelled".to_vec())
                }
                Ok(Err(e)) => (FAILED, format!("{e:#}").into_bytes()),
                Err(_) => (FAILED, b"native job panicked".to_vec()),
            };
            let _ = task.result.set(data);
        })
    else {
        return 0;
    };
    entries.insert(id, Entry { job, worker, write });
    id
}
pub fn poll(id: u64) -> i32 {
    lookup(id).map_or(INVALID, |j| j.result.get().map_or(RUNNING, |r| r.0))
}
pub fn cancel(id: u64) -> i32 {
    let Some(j) = lookup(id) else { return INVALID };
    j.cancelled.store(true, Ordering::Relaxed);
    j.result.get().map_or(RUNNING, |r| r.0)
}
pub fn size(id: u64) -> u64 {
    lookup(id)
        .and_then(|j| j.result.get().map(|r| r.1.len() as u64))
        .unwrap_or(0)
}
/// # Safety
/// dst must be writable for capacity bytes. No pointer is retained.
pub unsafe fn copy(id: u64, offset: u64, dst: *mut u8, capacity: usize) -> usize {
    if dst.is_null() {
        return 0;
    }
    let Some(j) = lookup(id) else { return 0 };
    let Some((_, bytes)) = j.result.get() else {
        return 0;
    };
    let Ok(pos) = usize::try_from(offset) else {
        return 0;
    };
    let Some(src) = bytes.get(pos..) else {
        return 0;
    };
    let n = src.len().min(capacity);
    // SAFETY: An Arc keeps the source alive across a concurrent release.
    // The destination is supplied by the caller and never aliases Rust storage.
    unsafe {
        std::ptr::copy_nonoverlapping(src.as_ptr(), dst, n);
    }
    n
}
pub fn release(id: u64) -> i32 {
    let mut entries = registry();
    let Some(entry) = entries.get(&id) else {
        return INVALID;
    };
    if entry.job.result.get().is_none() {
        return RUNNING;
    }
    if let Some(e) = entries.remove(&id) {
        drop(entries);
        let _ = e.worker.join();
    }
    READY
}
