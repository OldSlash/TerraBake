use citybake_native::{Args, run};
use clap::Parser;
use std::{io::Write, sync::atomic::AtomicBool};
fn main() {
    let args = Args::parse();
    match run(&args, &AtomicBool::new(false)) {
        Ok(data) => {
            if let Err(e) = std::io::stdout().lock().write_all(&data) {
                eprintln!("{e}");
                std::process::exit(1)
            }
        }
        Err(e) => {
            if args.debug {
                eprintln!("citybake: {e:?}");
            } else {
                eprintln!("citybake: {e:#}");
            }
            std::process::exit(1)
        }
    }
}
