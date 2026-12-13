use anyhow::Result;
use std::{env, path::PathBuf, sync::atomic::AtomicBool, time::Instant};
fn main() -> Result<()> {
    let mut args = env::args().skip(1);
    let mask = args.next().unwrap().parse()?;
    let files: Vec<_> = args.map(PathBuf::from).collect();
    let cancel = AtomicBool::new(false);
    for pass in 0..6 {
        let start = Instant::now();
        let mut bytes = 0;
        let mut rows = 0;
        for f in &files {
            let r = worldmaps_reader::read_file(f, mask, &cancel)?;
            bytes += r.ranges.iter().map(|r| r.1).sum::<usize>();
            rows += r.rows.len();
        }
        println!(
            "pass {pass} files {} mask {mask} bytes {bytes} rows {rows} elapsed {:.3} ms",
            files.len(),
            start.elapsed().as_secs_f64() * 1000.
        );
    }
    Ok(())
}
