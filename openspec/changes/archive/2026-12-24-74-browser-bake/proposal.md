# Proposal

## Why

A bake runs only on a computer that has the program: the Windows packages. Someone who opens a
map in a browser can look at it and cannot bake an area of their own. A bake server for such
visitors would cost money, need a queue and protection, and bake on somebody else's computer what
the visitor's own can bake.

The bake can run in the page itself. A trial build of today's code for WebAssembly gave, on this
machine, the same bytes as the native program:

- Tokyo, Boston and Kamikochi, 303 files each with terrain, under Node;
- Lake Bled, 8 x 8 km, in the browser from the download to the joined file: 199 files, 44 to 61 s,
  once more than 78 s, nearly all of it the download of 219 MB;
- 400 km² of Bangkok in the browser, the city only, from 1.26 GB of raw files on the browser's
  disk: 802 files, 25.8 s, with 209 MB of module memory (native with one worker: 26.0 s).

Four things keep the repository's code from being built that way: the fetch needs DuckDB, a
library of the operating system; the network, the file locks and the thread pools need calls a
page does not have; one read of the raw files copies a file handle; and nothing says how large a
download will be before it starts.

## What Changes

- A **browser build** of the baker: the same crate built as a WebAssembly module, by one script,
  with the commands `fetch`, `fetch-terrain`, `bake`, `bake-terrain` and `join`. The other
  commands stop there with a message.
- In that build only, the fetch filters and orders its rows in Rust instead of DuckDB, the page
  answers the network calls, and the bake tells the page how far it is.
- `citybake fetch --size-only`, in every build: how many bytes a fetch would download, without
  downloading the rows.
- Tests that hold the browser build to the native program's rows and bytes.
- A document of what a page has to give the module.

The Windows program, the plugin library and the desktop client keep DuckDB, their network code,
their threads and their bytes. What is only for the browser is not compiled into them.

Out of scope: a page, a user interface, a worker or storage code to use the module in a product;
a change to the viewer; baking the whole world in a browser; threads in the browser build;
replacing DuckDB in the native build; the size of a terrain download before it starts; a file
format change; a new or changed package version; Linux.

## Capabilities

### New Capabilities

- `browser-bake`: the bake as a WebAssembly module: its commands, its equality with the native
  program, its memory, and what it asks of the page.

### Modified Capabilities

- `overture-fetch`: the size of a download before it starts.
- `project-checks`: the licence check also covers the crates of the browser build.

## Impact

- Code: `Cargo.toml` (dependencies split by target), `native/db.rs`, `native/web.rs`,
  `native/acquire.rs`, `native/raw.rs`, `native/extras.rs`, `native/pipeline.rs`,
  `native/terrain/bake.rs`, `native/lib.rs`, new modules for the browser under `native/`,
  `devkit/tests/licences.rs`, a new Node test in `native/tests/`.
- Tools: two scripts in `tools/`, one that fetches the parts of the toolchain and one that builds
  the module. They need the Rust standard library for `wasm32-wasip1` (24 MB) and Zig as the C
  compiler of zstd (100 MB), both from their publishers at pinned versions, checked by SHA-256 and
  kept in `.tools/`. Neither is needed to build or test the native program.
- Dependencies: `arrow-select` becomes a direct dependency of the browser build and of the tests,
  at the version the lock file already holds. No version changes.
- Documents: a new `docs/browser-bake.md`; `docs/ARCHITECTURE.md`, `docs/fetch.md`,
  `docs/native.md`, `docs/packages.md`, `docs/testing.md`, `licences.toml`,
  `THIRD-PARTY-NOTICES.md`.
- Existing raw folders, baked files and settings stay valid.
