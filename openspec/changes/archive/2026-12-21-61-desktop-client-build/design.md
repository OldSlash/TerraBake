# Design

## Context

Read on the tree of `feature/python-to-rust` (this machine):

- `client/Cargo.toml` takes `citybake-native` by path, `tao` 0.38, `wry` 0.58 and
  `idna_adapter` =1.0.0. `client/Cargo.lock` holds 377 packages; every crate it shares with
  `Cargo.lock` is locked at the same version there (both files compared), and it holds
  `geo` 0.33.1 with its checksum and no `geos`.
- 70 registry crates of `client/Cargo.lock` are not in Cargo's cache here, `tao` 0.38.0 and
  `wry` 0.58.2 among them; most of the others serve other targets (`gtk`, `cairo-rs`,
  `glib`, `objc2`, `openssl`, `wasm-bindgen`).
- The client uses three public items of the baker's library: `DesktopPanel`, `Args` and
  `run` (`client/src/lib.rs`); all three are still public in `native/lib.rs`.
- `docs/native.md` gives the build: `cargo build --manifest-path client/Cargo.toml
  --target-dir target --locked --release`, then `rustc ... client/launcher.rs -o
  target/release/WorldMaps.exe`, then `tools/package-desktop.ps1`. The staging script needs a
  complete Natural Earth fetch (`data/basemap/natural-earth-5.1.2` here) and Visual Studio's
  x64 CRT folder, refuses an archive path that exists, and calls
  `tools/package-native.ps1 -Desktop`, which reads the client's runtime crates with
  `cargo metadata` and `cargo tree --offline` for `x86_64-pc-windows-msvc` and stops on a
  licence outside the allowed list.
- `--self-test` (`client/src/probe.js`) opens a hidden window and checks the overview, a grid
  request, the point preview, the world modes, painting, erasing, undo, the detailed grid and
  a single tile pick; when `/data/baked/__worldmaps_check.city.parquet` is served it also
  opens the viewer on it and reports its triangles.

## Goals / Non-Goals

**Goals:**

- A desktop archive staged from the current tree that a user can unpack and run.
- The client's crates checked against the allowed licences, on its current lock file.

**Non-Goals:**

- Changing the client's behaviour or its window.
- A second check of the baker: its package and real-data runs are in
  `63-interim-release-check`.

## Decisions

### Fetch for the Windows target only

`cargo fetch --manifest-path client/Cargo.toml --locked --target x86_64-pc-windows-msvc`
fetches the crates the Windows build needs and nothing for other systems. Alternative
rejected: a plain `cargo fetch`, which also fetches the `gtk`, `cairo`, `glib` and `objc2`
crates listed above that this build never compiles. If `cargo metadata` in the staging script
then asks for a crate of another target, the task stops and asks the owner before fetching
it.

### Fixes in the client, not in the baker

A call that no longer compiles is changed in `client/` to the baker's current public items.
Read: the three items the client uses are still public. Alternative rejected: changing
`native/`, whose files `60-rust-geometry` accepted on the five test areas; a change there
would call for that comparison again.

### The client's licences checked by the staging script

The staging script already reads the client's runtime crates and stops on a licence outside
the list (`tools/package-native.ps1`, the `-Desktop` path). Alternative rejected: adding the
client's manifest to `devkit/tests/licences.rs`, which would make `cargo test` need the
client's crates in Cargo's cache on every machine that runs the checks, offline, where today
it needs only the workspace's.

### Hidden check from an unpacked copy, with a reduced path

The archive is unpacked into an empty folder under `data/61/`; one city tile of a test area
is copied into the unpacked copy where the program serves `/data/baked/`, named as the check
expects; the program is started with `--self-test` from another folder, with `PATH` holding
only `C:\Windows\System32` and `C:\Windows`, its output redirected. This shows that the
package needs no Rust, Node or Python and finds its runtime from its own folder.

### The staged archive kept apart

This change stages into `releases/61/WorldMaps-Windows-x64.zip` (`-Archive`), so that the
release archive of `63-interim-release-check` gets the script's default path.

## Risks / Trade-offs

- [The fetch writes to Cargo's cache, outside the project, over the network] → done once,
  with the owner's consent given before the task starts; the count and size of the crates
  fetched are recorded.
- [`--locked` refuses the lock file] → no version of a locked crate may change; if Cargo asks
  for one, the task stops for the owner.
- [The current baker breaks the client at run time, not at build time] → the hidden check
  runs the panel, the grid and the viewer through the packaged runtime; a failure is fixed in
  `client/` or, if it lies in the baker, stops the change for the owner.
- [The WebView2 Runtime is missing on a user's machine] → the client reports it, as the
  `desktop-client` spec says; not tested here, where the runtime is installed.
