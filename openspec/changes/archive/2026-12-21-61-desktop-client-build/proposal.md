# Proposal

## Why

The desktop client (`client/`, the program `WorldMaps.exe`) is the first thing `README.md`
offers a user, and it has been neither built nor staged since the baker lost Python
(`58-remove-python`) and GEOS (`60-rust-geometry`). An interim release cannot hand it on
as it is:

- `client/Cargo.lock` locks `tao` 0.38.0 and `wry` 0.58.2; 70 of its registry crates,
  these two among them, are not in this machine's Cargo cache (counted against the lock
  file), so the client cannot be built here offline.
- The client has not been compiled against the current `citybake-native` since the program
  was renamed and the geometry replaced.
- The staging script has not read the licences of the client's runtime crates since its lock
  file lost `geos` and gained `geo`; the `devkit` licence test reads the baker's and the
  reader's lock files only.
- The hidden check of the packaged program (`--self-test`) has not run on the current tree.

## What Changes

- The client's locked crates are fetched once for the Windows target, with the owner's
  consent; no version in `client/Cargo.lock` changes.
- The client and its launcher are built from the current tree with `--locked`; what no
  longer compiles against `citybake-native` is fixed in `client/`.
- The desktop package is staged with `tools/package-desktop.ps1`: its licence check of the
  client's runtime crates passes, and it holds no GEOS file.
- The packaged program passes its hidden check from an unpacked copy, started from another
  folder with no developer tool on the path, the 3D scene included.
- `docs/native.md` says that the desktop build needs the client's crates in Cargo's cache.

Out of scope: a version change of any crate (it stops the change for the owner); the
baker's code under `native/`; the viewer; the baker's and the reader's packages and the
release check on real data (`63-interim-release-check`); the licence texts of the code inside
DuckDB (`62-release-notices-and-docs`); signing the executable; Linux, postponed by the
project's rules (the client is Windows-only); a machine without the WebView2 Runtime.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `desktop-client`: the desktop package is staged from the client's locked crates and the
  baker of the same tree, and passes its hidden check with no developer tool on the path.

## Impact

- `client/src/lib.rs` and `client/launcher.rs`, only where they no longer compile;
  `client/Cargo.lock` unchanged.
- `tools/package-desktop.ps1` and `tools/package-native.ps1`, only if staging fails on the
  current tree.
- `docs/native.md`.
- Cargo's cache on this machine gains the client's crates for the Windows target; the staged
  package goes to `releases/` (ignored by git).
