//! Work shared among the threads of the pool a command runs on.
use super::*;
use rayon::prelude::*;
use std::sync::atomic::AtomicUsize;

/// `work` done on every item by the workers, the results in the order of the items. Of several
/// items that fail, the error of the first in that order is returned, whatever the workers;
/// the items after a failed one are left out.
pub fn in_order<I, R>(items: I, work: impl Fn(I::Item) -> Result<R> + Sync) -> Result<Vec<R>>
where
    I: IntoParallelIterator<Iter: IndexedParallelIterator>,
    R: Send,
{
    let failed = AtomicUsize::new(usize::MAX);
    let done: Vec<Option<Result<R>>> = items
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
        .collect();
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
