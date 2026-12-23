use std::{io::Write, sync::atomic::AtomicBool};
use terrabake_native::{Args, run};
fn main() {
    let args = Args::read(std::env::args_os()).unwrap_or_else(|e| e.exit());
    match run(&args, &AtomicBool::new(false)) {
        Ok(data) => {
            if let Err(e) = std::io::stdout().lock().write_all(&data) {
                eprintln!("{e}");
                std::process::exit(1)
            }
        }
        Err(e) => {
            if args.debug {
                eprintln!("terrabake: {e:?}");
            } else {
                eprintln!("terrabake: {e:#}");
            }
            std::process::exit(1)
        }
    }
}
