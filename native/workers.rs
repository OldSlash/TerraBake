//! Work shared among the threads of the pool a command runs on.
use super::*;
use rayon::prelude::*;
use std::sync::atomic::AtomicUsize;

/// How the shared work reaches the threads and the files. A command runs on its pool, and each
/// thread may use the files.
#[cfg(not(terrabake_threads))]
mod place {
    pub use std::fs::{read, write};
    /// `work`, which uses no file but by `read` and `write`, on the pool.
    pub fn compute<R: Send>(work: impl FnOnce() -> R + Send) -> R {
        work()
    }
    /// `compute` with `own` at the same time, which may use the files. One thread does `work`
    /// first.
    pub fn beside<A: Send, B: Send>(
        work: impl FnOnce() -> A + Send,
        own: impl FnOnce() -> B + Send,
    ) -> (A, B) {
        rayon::join(work, own)
    }
}
/// In the browser build with threads the command stays on the one thread that has the files.
#[cfg(terrabake_threads)]
use browser::threads as place;
pub use place::{beside, compute, read, write};

/// `work` done on every item by the workers, the results in the order of the items. Of several
/// items that fail, the error of the first in that order is returned, whatever the workers;
/// the items after a failed one are left out.
pub fn in_order<I, R>(items: I, work: impl Fn(I::Item) -> Result<R> + Sync) -> Result<Vec<R>>
where
    I: IntoParallelIterator<Iter: IndexedParallelIterator> + Send,
    R: Send,
{
    let failed = AtomicUsize::new(usize::MAX);
    let done: Vec<Option<Result<R>>> = compute(|| {
        items
            .into_par_iter()
            .enumerate()
            .with_max_len(1)
            .map(|(i, item)| {
                if i > failed.load(Ordering::Relaxed) {
                    return None;
                }
                let result = work(item);
                if result.is_err() {
                    failed.fetch_min(i, Ordering::Relaxed);
                }
                Some(result)
            })
            .collect()
    });
    // no item before the first failed one is left out
    done.into_iter().flatten().collect()
}

#[test]
fn results_and_the_first_failure_in_the_order_of_the_items() -> Result<()> {
    for workers in [1, 8] {
        pool(workers)?.install(|| -> Result<()> {
            let doubled = in_order(0..1000, |i| Ok(2 * i))?;
            assert!(doubled.iter().enumerate().all(|(i, &v)| v == 2 * i));
            for _ in 0..50 {
                let failed = in_order(0..1000, |i| {
                    ensure!(i % 300 != 299, "item {i}");
                    Ok(())
                });
                assert_eq!(failed.unwrap_err().to_string(), "item 299");
            }
            Ok(())
        })?;
    }
    Ok(())
}
