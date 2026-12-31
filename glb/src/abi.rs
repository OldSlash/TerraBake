//! The C interface of `terrabake_glb.dll` (`terrabake_glb.h`): a job makes a GLB from the bytes
//! of a city file and of its terrain file. Both are copied before the start returns, and no panic
//! leaves the library.
use crate::{Options, Style, export, jobs};
use anyhow::{Result, bail, ensure};
use std::panic::catch_unwind;

/// The flags of `tbg_start`.
const SMALL: u32 = 1;
const TEMPLATE_TREES: u32 = 2;
const SHAPES_ONLY: u32 = 4;
const EDITABLE: u32 = 8;
const NATURAL: u32 = 16;
const MODEL: u32 = 32;

#[unsafe(no_mangle)]
pub extern "C" fn tbg_abi_version() -> u32 {
    1
}

/// Starts an export; 0 when it cannot start.
///
/// # Safety
/// Both spans must be readable until the function returns; `terrain` may be null with a length of
/// 0. `notify` and what `context` stands for must stay valid until the job is released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbg_start(
    city: *const u8,
    city_length: usize,
    terrain: *const u8,
    terrain_length: usize,
    flags: u32,
    threads: u32,
    notify: Option<jobs::Notify>,
    context: usize,
) -> u64 {
    catch_unwind(|| {
        // SAFETY: the caller owns both spans during this call.
        let (city, terrain) =
            unsafe { (copied(city, city_length), copied(terrain, terrain_length)) };
        let (Some(city), Some(terrain)) = (city, terrain) else {
            return 0;
        };
        if city.is_empty() {
            return 0;
        }
        submit(
            city,
            Some(terrain).filter(|t| !t.is_empty()),
            options(flags, threads),
            notify.map(|f| (f, context)),
        )
    })
    .unwrap_or(0)
}

/// The caller's bytes; none when the span cannot be one.
///
/// # Safety
/// A pointer that is not null must be readable for `length` bytes.
unsafe fn copied(data: *const u8, length: usize) -> Option<Vec<u8>> {
    if length == 0 {
        return Some(vec![]);
    }
    if data.is_null() || length > isize::MAX as usize {
        return None;
    }
    // SAFETY: not null and no longer than a slice may be; the caller vouches for the rest.
    Some(unsafe { std::slice::from_raw_parts(data, length) }.to_vec())
}

/// A flag this library does not know ends the job with a message, so that a caller made for a
/// later one is told why.
fn options(flags: u32, threads: u32) -> Result<Options> {
    let unknown = flags & !(SMALL | TEMPLATE_TREES | SHAPES_ONLY | EDITABLE | NATURAL | MODEL);
    ensure!(unknown == 0, "unknown option flags {unknown:#x}");
    let style = match flags & (NATURAL | MODEL) {
        0 => Style::Plain,
        NATURAL => Style::Natural,
        MODEL => Style::Model,
        _ => bail!("a file has one look, not the natural and the model look at once"),
    };
    Ok(Options {
        style,
        small: flags & SMALL != 0,
        trees: flags & TEMPLATE_TREES != 0,
        source: flags & SHAPES_ONLY == 0,
        editable: flags & EDITABLE != 0,
        threads: usize::try_from(threads)?,
        ..Options::default()
    })
}

fn submit(
    city: Vec<u8>,
    terrain: Option<Vec<u8>>,
    options: Result<Options>,
    notification: Option<(jobs::Notify, usize)>,
) -> u64 {
    jobs::start(notification, move |cancel| {
        export(&city, terrain.as_deref(), &options?, cancel)
    })
}

/// -1 unknown, 0 running, 1 ready, 2 failed, 3 cancelled.
#[unsafe(no_mangle)]
pub extern "C" fn tbg_poll(id: u64) -> i32 {
    jobs::poll(id)
}

/// Asks a job to end; gives its state at that moment.
#[unsafe(no_mangle)]
pub extern "C" fn tbg_cancel(id: u64) -> i32 {
    jobs::cancel(id)
}

#[unsafe(no_mangle)]
pub extern "C" fn tbg_size(id: u64, part: u32) -> u64 {
    jobs::size(id, part)
}

/// # Safety
/// `dst` must be writable for `capacity` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tbg_copy(
    id: u64,
    part: u32,
    offset: u64,
    dst: *mut u8,
    capacity: usize,
) -> usize {
    // SAFETY: the caller supplies the writable span.
    unsafe { jobs::copy(id, part, offset, dst, capacity) }
}

#[unsafe(no_mangle)]
pub extern "C" fn tbg_release(id: u64) -> i32 {
    jobs::release(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, MutexGuard, atomic::AtomicU64, mpsc};
    use std::time::Duration;

    const CITY: &[u8] = include_bytes!("../../testdata/golden/tile_anchors.city.parquet");
    const TERRAIN: &[u8] = include_bytes!("../../testdata/golden/tile_anchors.terrain.parquet");
    const OTHER_TERRAIN: &[u8] = include_bytes!("../../testdata/golden/tile_point.terrain.parquet");

    const GLB: u32 = 0;
    const REPORT: u32 = 1;
    const MESSAGE: u32 = 2;
    const NOTICES: u32 = 16;

    /// No more than four jobs run at a time, so the tests take turns.
    fn turn() -> MutexGuard<'static, ()> {
        static TURN: Mutex<()> = Mutex::new(());
        TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn started(city: &[u8], terrain: &[u8], flags: u32) -> u64 {
        // SAFETY: both slices live until the call returns, and nothing is to be called.
        unsafe {
            tbg_start(
                city.as_ptr(),
                city.len(),
                terrain.as_ptr(),
                terrain.len(),
                flags,
                1,
                None,
                0,
            )
        }
    }

    fn end(id: u64) -> i32 {
        while tbg_poll(id) == 0 {
            std::thread::sleep(Duration::from_millis(1));
        }
        tbg_poll(id)
    }

    /// A part copied in pieces of `step` bytes.
    fn part(id: u64, part: u32, step: usize) -> Vec<u8> {
        let mut out = vec![];
        let mut piece = vec![0; step];
        loop {
            // SAFETY: the piece is writable for its whole length.
            let n = unsafe { tbg_copy(id, part, out.len() as u64, piece.as_mut_ptr(), step) };
            if n == 0 {
                break;
            }
            out.extend(&piece[..n]);
        }
        assert_eq!(out.len() as u64, tbg_size(id, part));
        out
    }

    fn text(id: u64, number: u32) -> String {
        String::from_utf8(part(id, number, 4096)).unwrap()
    }

    /// The message of a job that is to fail, which gives nothing else.
    fn failure(id: u64) -> String {
        assert_ne!(id, 0);
        assert_eq!(end(id), 2);
        for empty in [GLB, REPORT, NOTICES, NOTICES + 1] {
            assert_eq!(tbg_size(id, empty), 0, "part {empty}");
        }
        let message = text(id, MESSAGE);
        assert_eq!(tbg_release(id), 1);
        message
    }

    #[test]
    fn a_map_on_terrain_and_a_flat_one() {
        let _turn = turn();
        let cancel = crate::Cancel::new();
        for (terrain, notices) in [(TERRAIN, 2), (&[][..], 1)] {
            let given = Some(terrain).filter(|t| !t.is_empty());
            let direct = export(CITY, given, &Options::default(), &cancel).unwrap();
            // The caller's bytes are gone as soon as the start has returned.
            let mut mine = CITY.to_vec();
            let id = started(&mine, terrain, 0);
            mine.fill(0);
            assert_ne!(id, 0);
            assert_eq!(end(id), 1);
            let glb = part(id, GLB, 1000);
            assert_eq!(&glb[..4], b"glTF");
            assert_eq!(glb, direct.bytes);
            let report: serde_json::Value = serde_json::from_str(&text(id, REPORT)).unwrap();
            assert_eq!(report, direct.report);
            assert_eq!(text(id, MESSAGE), "");
            for k in 0..notices {
                let held = (text(id, NOTICES + 2 * k), text(id, NOTICES + 2 * k + 1));
                assert_eq!(held, direct.notices[k as usize]);
            }
            assert_eq!(tbg_size(id, NOTICES + 2 * notices), 0);
            assert_eq!(tbg_size(id, u32::MAX), 0);
            // Beyond the end, and into no buffer: nothing.
            let mut one = [0u8];
            // SAFETY: one byte is writable; the null buffer is refused before it is used.
            unsafe {
                assert_eq!(tbg_copy(id, GLB, u64::MAX, one.as_mut_ptr(), 1), 0);
                assert_eq!(tbg_copy(id, GLB, 0, std::ptr::null_mut(), 1), 0);
            }
            assert_eq!(tbg_release(id), 1);
            assert_eq!(tbg_release(id), -1);
            assert_eq!(tbg_poll(id), -1);
            assert_eq!(tbg_cancel(id), -1);
            assert_eq!(tbg_size(id, GLB), 0);
        }
    }

    #[test]
    fn editable_scene_through_the_c_interface() {
        let _turn = turn();
        let id = started(CITY, TERRAIN, EDITABLE | SHAPES_ONLY);
        assert_eq!(end(id), 1);
        let options = Options {
            editable: true,
            source: false,
            ..Options::default()
        };
        let direct = export(CITY, Some(TERRAIN), &options, &crate::Cancel::new()).unwrap();
        assert_eq!(part(id, GLB, 1000), direct.bytes);
        assert_eq!(tbg_release(id), 1);
    }

    #[test]
    fn cancelled_in_the_middle() {
        let _turn = turn();
        let (reached, waits) = mpsc::channel();
        let id = jobs::start(None, move |cancel| {
            reached.send(())?;
            while !cancel.is_cancelled() {
                std::thread::yield_now();
            }
            // It runs to its end all the same: what it made is not given.
            export(CITY, None, &Options::default(), &crate::Cancel::new())
        });
        waits.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(
            (tbg_poll(id), tbg_release(id), tbg_size(id, GLB)),
            (0, 0, 0)
        );
        assert_eq!(tbg_cancel(id), 0);
        assert_eq!(end(id), 3);
        assert_eq!(text(id, MESSAGE), "cancelled");
        assert_eq!((tbg_size(id, GLB), tbg_size(id, NOTICES)), (0, 0));
        assert_eq!(tbg_release(id), 1);

        // The export itself stops when it is told to.
        let cancel = crate::Cancel::new();
        cancel.cancel();
        let stopped = export(CITY, Some(TERRAIN), &Options::default(), &cancel).unwrap_err();
        assert_eq!(stopped.root_cause().to_string(), "cancelled");
    }

    #[test]
    fn inputs_that_give_no_glb() {
        let _turn = turn();
        let message = failure(started(CITY, OTHER_TERRAIN, 0));
        assert!(message.contains("another area"), "{message}");
        let message = failure(started(&CITY[..CITY.len() / 2], TERRAIN, 0));
        assert!(
            message.contains("the city file cannot be read"),
            "{message}"
        );
        let message = failure(started(CITY, &TERRAIN[..TERRAIN.len() / 2], 0));
        assert!(
            message.contains("the terrain file cannot be read"),
            "{message}"
        );
        let message = failure(started(TERRAIN, &[], 0));
        assert!(
            message.contains("the city file cannot be read"),
            "{message}"
        );
        assert_eq!(failure(started(CITY, &[], 65)), "unknown option flags 0x40");
        assert!(failure(started(CITY, &[], 48)).contains("one look"));
        let panics = jobs::start(None, |_| panic!("on purpose"));
        assert_eq!(failure(panics), "the export panicked");
    }

    #[test]
    fn a_result_beyond_the_limit() {
        let _turn = turn();
        let options = Options {
            limit: 1000,
            ..Options::default()
        };
        let message = failure(submit(CITY.to_vec(), None, Ok(options), None));
        assert!(message.contains("4 GiB"), "{message}");
        assert!(message.contains("tiles of the set"), "{message}");
    }

    static REFUSED_CALLS: AtomicU64 = AtomicU64::new(0);
    extern "C" fn unexpected(_: usize, _: i32) {
        REFUSED_CALLS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }

    #[test]
    fn a_refused_start_calls_nobody() {
        let _turn = turn();
        let start = |city: *const u8, n: usize, terrain: *const u8, m: usize| {
            // SAFETY: no pointer here is read: each start is refused for its length or its null.
            unsafe { tbg_start(city, n, terrain, m, 0, 0, Some(unexpected), 0) }
        };
        let none = std::ptr::null();
        let one = [0u8].as_ptr();
        assert_eq!(start(none, 1, none, 0), 0);
        assert_eq!(start(one, 0, none, 0), 0);
        assert_eq!(start(one, usize::MAX, none, 0), 0);
        assert_eq!(start(one, 1, none, 1), 0);
        // As is the fifth job at a time.
        let (go, wait) = mpsc::channel::<()>();
        let wait = std::sync::Arc::new(Mutex::new(wait));
        let running: Vec<u64> = (0..4)
            .map(|_| {
                let wait = wait.clone();
                jobs::start(None, move |_| {
                    let _ = wait.lock().unwrap().recv();
                    anyhow::bail!("over")
                })
            })
            .collect();
        assert!(running.iter().all(|id| *id != 0));
        assert_eq!(started(CITY, &[], 0), 0);
        drop(go);
        for id in running {
            assert_eq!(failure(id), "over");
        }
        assert_eq!(REFUSED_CALLS.load(std::sync::atomic::Ordering::Relaxed), 0);
    }

    struct Probe {
        id: AtomicU64,
        events: mpsc::Sender<(i32, i32, i32)>,
    }

    /// What a caller finds inside its notification: the status can be read, and the job cannot
    /// be released on its own thread.
    extern "C" fn completed(context: usize, state: i32) {
        // SAFETY: the test keeps the probe until the job is released.
        let probe = unsafe { &*(context as *const Probe) };
        while probe.id.load(std::sync::atomic::Ordering::Acquire) == 0 {
            std::thread::yield_now();
        }
        let id = probe.id.load(std::sync::atomic::Ordering::Acquire);
        let _ = probe.events.send((state, tbg_poll(id), tbg_release(id)));
    }

    #[test]
    fn notified_once_after_the_end() {
        let _turn = turn();
        for (city, state) in [(CITY, 1), (&CITY[..100], 2)] {
            let (events, received) = mpsc::channel();
            let probe = Box::new(Probe {
                id: AtomicU64::new(0),
                events,
            });
            let context = &raw const *probe as usize;
            // SAFETY: the city lives until the call returns, the probe until the release.
            let id = unsafe {
                tbg_start(
                    city.as_ptr(),
                    city.len(),
                    std::ptr::null(),
                    0,
                    0,
                    0,
                    Some(completed),
                    context,
                )
            };
            assert_ne!(id, 0);
            probe.id.store(id, std::sync::atomic::Ordering::Release);
            let found = received.recv_timeout(Duration::from_secs(60)).unwrap();
            assert_eq!(found, (state, state, 0));
            assert_eq!(tbg_release(id), 1);
            assert!(received.try_recv().is_err());
        }
    }
}
