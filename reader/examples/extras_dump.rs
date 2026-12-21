use std::{path::Path, sync::atomic::AtomicBool};
use worldmaps_reader::{extras, read_file};
fn main() -> anyhow::Result<()> {
    let args: Vec<_> = std::env::args().collect();
    let tile = read_file(Path::new(&args[1]), 0, &AtomicBool::new(false))?;
    let path = Path::new(&args[2]);
    let result = extras::file(&tile.header, path, extras::ALL)?;
    for (i, &key) in extras::FIELDS.iter().enumerate() {
        let one = extras::memory(&tile.header, std::fs::read(path)?.into(), 1 << i)?;
        assert_eq!(one.values[key], result.values[key]);
        assert_eq!(one.available, result.available);
    }
    println!("{}", result.values);
    Ok(())
}
