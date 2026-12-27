//! The native baker's developer kit: the generator of every synthetic input of the tests,
//! the comparison with recorded outputs, a local HTTP server and the developer tools.
pub mod case;
pub mod cases;
pub mod citymap;
pub mod edits;
pub mod elevation;
pub mod expected;
pub mod files;
pub mod golden;
pub mod handmade;
pub mod ordered;
pub mod release;
pub mod runner;
pub mod server;
pub mod situations;
pub mod tools;
pub mod towns;
pub mod world;

use std::path::{Path, PathBuf};

/// The repository's root folder: the shipped settings files, `areas/` and `testdata/`.
pub fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("devkit/ lies in the repository")
        .to_path_buf()
}
