//! Bounded async interface. A handle owns its worker until the terminal result
//! has been released. Only the optional notification and its opaque token
//! are retained from the caller.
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

pub type Notify = extern "C" fn(usize, i32);

pub fn start(
    write: bool,
    notification: Option<(Notify, usize)>,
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
        .name(format!("terrabake-{id}"))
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
            let state = data.0;
            let _ = task.result.set(data);
            if let Some((notify, context)) = notification {
                notify(context, state);
            }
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
    // A callback runs on this worker. Joining it from itself would panic
    // across the C boundary. Its owner can still release from another thread.
    if entry.job.result.get().is_none() || entry.worker.thread().id() == std::thread::current().id()
    {
        return RUNNING;
    }
    if let Some(e) = entries.remove(&id) {
        drop(entries);
        let _ = e.worker.join();
    }
    READY
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{atomic::AtomicU64, mpsc};
    use std::time::Duration;

    struct Probe {
        id: AtomicU64,
        events: mpsc::Sender<(i32, i32, i32)>,
    }

    extern "C" fn completed(context: usize, state: i32) {
        // SAFETY: The test keeps the probe alive until the worker is joined.
        let probe = unsafe { &*(context as *const Probe) };
        let id = probe.id.load(Ordering::Acquire);
        let _ = probe.events.send((state, poll(id), release(id)));
    }

    #[test]
    fn notification_after_publication_and_no_self_join() {
        for expected in [READY, FAILED, CANCELLED] {
            let (events, received) = mpsc::channel();
            // Keep the probe allocated even if a timeout panics before release.
            let probe = Box::into_raw(Box::new(Probe {
                id: AtomicU64::new(0),
                events,
            }));
            let (go, wait) = mpsc::channel();
            let id = start(false, Some((completed, probe as usize)), move |cancelled| {
                wait.recv()?;
                anyhow::ensure!(!cancelled.load(Ordering::Relaxed), "cancelled");
                anyhow::ensure!(expected == READY, "damaged");
                Ok(vec![42])
            });
            assert_ne!(id, 0);
            // SAFETY: This test owns the allocation throughout the job.
            unsafe { (*probe).id.store(id, Ordering::Release) };
            assert_eq!(release(id), RUNNING);
            if expected == CANCELLED {
                assert_eq!(cancel(id), RUNNING);
            }
            go.send(()).unwrap();
            let message = received.recv_timeout(Duration::from_secs(10)).unwrap();
            assert_eq!(message, (expected, expected, RUNNING));
            assert_eq!(release(id), READY);
            // SAFETY: Release joined the only worker that could access probe.
            drop(unsafe { Box::from_raw(probe) });
            assert_eq!(poll(id), INVALID);
            assert!(received.try_recv().is_err());
        }
    }
}
