//! The jobs behind the C interface: each runs one export on a thread of its own and holds its
//! outcome until the caller releases it. Of the caller nothing is kept but the notification and
//! its token.
use crate::{Cancel, Export};
use anyhow::Result;
use std::{
    collections::HashMap,
    panic::{AssertUnwindSafe, catch_unwind},
    sync::{
        Arc, LazyLock, Mutex, MutexGuard, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    thread::JoinHandle,
};

pub(crate) const INVALID: i32 = -1;
pub(crate) const RUNNING: i32 = 0;
pub(crate) const READY: i32 = 1;
pub(crate) const FAILED: i32 = 2;
pub(crate) const CANCELLED: i32 = 3;

/// Jobs that may run at a time, and jobs a caller may hold without releasing them.
const MOST_RUNNING: usize = 4;
const MOST_HELD: usize = 32;

/// The part numbers of `terrabake_glb.h`. From `NOTICES` on two parts belong to each notice: its
/// file name and its text.
const GLB: u32 = 0;
const REPORT: u32 = 1;
const MESSAGE: u32 = 2;
const NOTICES: u32 = 16;

pub type Notify = extern "C" fn(usize, i32);

/// What a job ended with: the export, or why there is none.
enum Outcome {
    Ready { export: Export, report: Vec<u8> },
    Failed(String),
    Cancelled,
}

impl Outcome {
    /// An export that ran to its end after it was cancelled counts as cancelled.
    fn of(run: impl FnOnce(&Cancel) -> Result<Export>, cancel: &Cancel) -> Self {
        let run = AssertUnwindSafe(|| {
            let export = run(cancel)?;
            cancel.check()?;
            let report = serde_json::to_vec(&export.report)?;
            Ok::<_, anyhow::Error>((export, report))
        });
        match catch_unwind(run) {
            Ok(Ok((export, report))) => Self::Ready { export, report },
            Ok(Err(_)) if cancel.is_cancelled() => Self::Cancelled,
            Ok(Err(e)) => Self::Failed(format!("{e:#}")),
            Err(_) => Self::Failed("the export panicked".to_owned()),
        }
    }

    fn state(&self) -> i32 {
        match self {
            Self::Ready { .. } => READY,
            Self::Failed(_) => FAILED,
            Self::Cancelled => CANCELLED,
        }
    }

    /// The bytes of a part; a part the outcome does not have is empty.
    fn part(&self, part: u32) -> &[u8] {
        match self {
            Self::Ready { export, report } => match part {
                GLB => &export.bytes,
                REPORT => report,
                MESSAGE => &[],
                _ => part
                    .checked_sub(NOTICES)
                    .and_then(|k| Some((export.notices.get(k as usize / 2)?, k % 2)))
                    .map_or(&[], |((name, text), which)| {
                        if which == 0 { name } else { text }.as_bytes()
                    }),
            },
            Self::Failed(message) if part == MESSAGE => message.as_bytes(),
            Self::Cancelled if part == MESSAGE => b"cancelled",
            _ => &[],
        }
    }
}

#[derive(Default)]
struct Job {
    cancel: Cancel,
    outcome: OnceLock<Outcome>,
}

impl Job {
    fn state(&self) -> i32 {
        self.outcome.get().map_or(RUNNING, Outcome::state)
    }
}

struct Entry {
    job: Arc<Job>,
    worker: JoinHandle<()>,
}

static JOBS: LazyLock<Mutex<HashMap<u64, Entry>>> = LazyLock::new(Mutex::default);

fn registry() -> MutexGuard<'static, HashMap<u64, Entry>> {
    JOBS.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn lookup(id: u64) -> Option<Arc<Job>> {
    registry().get(&id).map(|entry| entry.job.clone())
}

/// Starts `run` on a thread of its own and gives its handle; 0 when too many jobs run or are
/// held. The notification comes once, after the outcome can be read.
pub(crate) fn start(
    notification: Option<(Notify, usize)>,
    run: impl FnOnce(&Cancel) -> Result<Export> + Send + 'static,
) -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let mut entries = registry();
    let running = entries.values().filter(|e| !e.worker.is_finished()).count();
    if entries.len() >= MOST_HELD || running >= MOST_RUNNING {
        return 0;
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let job = Arc::new(Job::default());
    let task = job.clone();
    let worker = std::thread::Builder::new()
        .name(format!("terrabake-glb-{id}"))
        .spawn(move || {
            let outcome = Outcome::of(run, &task.cancel);
            let state = outcome.state();
            let _ = task.outcome.set(outcome);
            if let Some((notify, context)) = notification {
                notify(context, state);
            }
        });
    let Ok(worker) = worker else { return 0 };
    entries.insert(id, Entry { job, worker });
    id
}

pub(crate) fn poll(id: u64) -> i32 {
    lookup(id).map_or(INVALID, |job| job.state())
}

pub(crate) fn cancel(id: u64) -> i32 {
    let Some(job) = lookup(id) else {
        return INVALID;
    };
    job.cancel.cancel();
    job.state()
}

/// The bytes of a part, 0 while the job runs.
pub(crate) fn size(id: u64, part: u32) -> u64 {
    lookup(id)
        .and_then(|job| job.outcome.get().map(|o| o.part(part).len() as u64))
        .unwrap_or(0)
}

/// Copies what fits of a part from `offset` on and gives how many bytes that were.
///
/// # Safety
/// `dst` must be writable for `capacity` bytes. No pointer is kept.
pub(crate) unsafe fn copy(id: u64, part: u32, offset: u64, dst: *mut u8, capacity: usize) -> usize {
    if dst.is_null() {
        return 0;
    }
    let Some(job) = lookup(id) else { return 0 };
    let bytes = job.outcome.get().map_or(&[][..], |o| o.part(part));
    let Some(source) = usize::try_from(offset).ok().and_then(|at| bytes.get(at..)) else {
        return 0;
    };
    let n = source.len().min(capacity);
    // SAFETY: the Arc keeps the source alive across a release on another thread; the caller owns
    // the destination, which never lies in memory of this library.
    unsafe { std::ptr::copy_nonoverlapping(source.as_ptr(), dst, n) };
    n
}

/// Frees an ended job. A running one, or one released from its own notification, stays held and
/// gives `RUNNING`: a thread cannot wait for its own end.
pub(crate) fn release(id: u64) -> i32 {
    let mut entries = registry();
    let Some(entry) = entries.get(&id) else {
        return INVALID;
    };
    if entry.job.outcome.get().is_none()
        || entry.worker.thread().id() == std::thread::current().id()
    {
        return RUNNING;
    }
    if let Some(entry) = entries.remove(&id) {
        drop(entries);
        let _ = entry.worker.join();
    }
    READY
}
