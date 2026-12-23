# Design

## Context

See proposal.md for the reason and the measurements. What shapes the approach:

- `native/` is one crate: the program, the plugin library and the Rust library. All of it but the
  network, the server, the locks and DuckDB is plain Rust that compiles for WebAssembly as it is.
- A trial build compiled the crate with stand-ins for `reqwest`, `fs2`, the pools of `rayon` and
  `native/db.rs`. Past those, one line of the bake stood in the way (`file.try_clone()` in
  `native/raw.rs`), and one in the `parquet` crate, whose reader of a `File` copies the handle.
- The raw files of a fetch are read again by the bake alone, which sorts what it keeps by id: the
  order of the raw rows does not reach a baked byte, only how many row groups a chunk reads.
- DuckDB stays for the native fetch: the owner's rule, and it sorts beyond memory.

## Goals / Non-Goals

**Goals:**

- One source for the bake. The browser build has its own code only where the platform differs.
- Whoever reads or changes the native program meets as little of the browser as possible.
- The equality with the native program is held by tests, not by care.

**Non-Goals:**

- Speed beyond one thread. 400 km² took 25.8 s on one; threads would need headers that isolate the
  page from other origins, and shared memory.
- A ready component for pages. The repository gives the module, the document and a test host.

## Decisions

### 1. The target `wasm32-wasip1`, not `wasm32-unknown-unknown`

With WASI the standard library's files, clocks and arguments work, so the commands, the staging
folders and the reports stay as they are, and the page supplies a small set of file functions over
memory or its own disk. The trial did so with about 70 lines of JavaScript. The bare target has no
files or clock: every `fs::` call of twenty modules would need a second form. An `emscripten` build
brings its own runtime and a large toolchain.

### 2. The platform's differences in the target, not in a feature

What differs is chosen by `cfg(target_arch = "wasm32")`, as `native/pipeline.rs` already chooses
the memory counters by `cfg(windows)`. A cargo feature could be switched on for a native build by
mistake and is united over a workspace; the target cannot. In `Cargo.toml`, `reqwest`, `tokio`,
`tiny_http` and `fs2` move to `[target.'cfg(not(target_arch = "wasm32"))'.dependencies]`, and
`arrow-select` is added for the browser and the tests. It is already in the native build through
`parquet`, at the same version.

| Module | Browser build |
|---|---|
| `web` | the retries, checks and staging shared; the request itself in a file per platform behind one small function that returns status, bytes, tag and date, or a failure that says whether to repeat it |
| `db` | the statement of a type done by a new module `ordered` (decision 3) |
| `raw`, `extras`, `acquire` | raw files opened by one helper: `File` natively, a reader over the same handle in the browser (decision 4) |
| `lib` | `pool(n)`: a `rayon` pool natively; the caller's thread in the browser, where `rayon` falls back to it |
| `panel`, `world`, `figures`, the inspection, the base map, `ffi` | not compiled; their commands answer that they are not in this build |

File locks are taken as held: one page runs one command at a time, and says so in the document.
Without `--workers` a bake in the browser takes one chunk at a time, whatever `[run] workers` says:
more would hold more chunks and gain nothing on one thread.

### 3. The fetch's statement in Rust, in the browser build only

The SQL of a type keeps the rows whose box meets the region, copies the geometry as WKB, adds the
JSON copies, and orders by place key and id. `ordered` does this with the Arrow crates:

- It reads the work file in batches with only the columns a bake reads, `place` and its fields
  included, and drops the rows outside the region.
- It holds rows up to `sort_memory_mb` of `fetch.toml`, sorts them by place key and id, and writes
  them as a sorted run; then it merges the runs into the raw file, in row groups of 16 384 rows.
  An area whose rows fit writes no run. The trial held a whole type, which is why it is not enough:
  central Bangkok's buildings take 146 MB in Arrow memory for 100 km².
- The place key is computed as `resources/sql/place_key.sql` defines it.

Alternatives: DuckDB's own WebAssembly build is a second module of many megabytes with its own
file system and worker, and would have to be driven from the page. `ordered` for every build would
leave one path, but it would replace a proven step of the native fetch for no gain there.

Two ways to do one thing can drift apart. So `ordered` is also compiled into the native **tests**,
where `cargo test` runs it and DuckDB over the same synthetic files and compares the rows, their
order and every column a bake reads. A column a bake starts to read and `ordered` does not keep
fails that test. The check needs neither the browser's tools nor a browser.

### 4. Reading a raw file without a second handle

WASI has no way to copy a handle, and the `parquet` crate copies one for every page reader of a
`File`. In the browser a small type implements the crate's `ChunkReader` over a shared `File`: it
seeks and reads for each part. On one thread nothing moves the position in between. The native
build keeps `File`. Reading whole files into memory instead would be simpler and would tie the
memory to the size of the raw files.

### 5. What the page gives

The WASI functions the module imports, and one import module `citybake`:

| Function | Meaning |
|---|---|
| `http_get(url, url_len, range, range_len) -> i32` | makes the request and waits; the status, or 0 for no answer |
| `http_body_len() -> i32`, `http_body_take(to)` | the length of the last answer, and its bytes into the module's memory |
| `http_header(name, name_len, to, cap) -> i32` | a header of the last answer; its length, or −1 |
| `progress(done, total)` | the parts of the running bake |

The calls wait for their answer, so the module runs in a worker, where a page may make a waiting
request. An asynchronous interface would need the fetch rewritten or a tool that rewrites the
module. One request at a time costs little: more at a time did not make the native fetch faster
(2.0 to 2.9 MB/s with 4 to 24 in flight), and the trial's downloads ran at 4 to 7 MB/s. The page
counts the bytes of its own answers, which with `--size-only` gives the progress of a download.

`If-Match` is not sent from the browser: with it the page's request would first have to be allowed
by the server. The tag of the answer is compared with the listed one, as the native code does too.

A command is stopped by ending its worker. What it leaves is what a killed native command leaves,
and the next run clears it or goes on from it in the same way.

### 6. `--size-only` from the plan the fetch already makes

`scan` of `native/acquire.rs` lists the files, reads the footers and chooses the row groups before
it reads any; without a target it stops there. The option runs it so for every type and prints the
sums. The footers go into the cache every fetch uses. For a small area they are about 16 MB (Lake
Bled: 19 footers, 16.2 MB), so the size itself is not free, and the document says so.

### 7. The tools

- `tools/get-browser-deps.ps1`: the standard library for `wasm32-wasip1` of the Rust version in use
  and Zig 0.17.1, from their publishers' sites, by SHA-256, into `.tools/`. It stops when the
  installed Rust is not the version the digest belongs to. `rustup target add` is not used: it
  would change the user's toolchain outside the project.
- `tools/build-browser.ps1`: compiles the C sources of the locked `zstd-sys` with Zig, writes a
  cargo configuration into `.tools/`, builds the program with it and `--locked`, and stages the
  module, `LICENSE`, `DATA-LICENSE.md` and the notices into `dist/browser/`.

Zig is one archive that needs no installation, and it compiled zstd for WASI in the trial. The WASI
SDK is 674 MB for the same step. Neither Zig nor its libraries are linked into the module; the
module holds zstd and the C library that comes with Rust's own target, whose licences go into
`licences.toml` and the notices.

### 8. The tests

- `cargo test`: `ordered` against DuckDB; `--size-only` against a fetch from the tests' server; the
  licences of the browser build's crates from the lock file.
- `node --test native/tests/browser.test.mjs`: a host in the test, with files in memory, runs the
  module over the synthetic release of the other Node tests and compares each step's files with
  those of the native program; it also covers a lost connection, a left-out command, the progress
  and the list of functions. Without a built module it passes with a printed note, as tests without
  real data do.
- On real data, once, for `acceptance.md`: the test areas under Node, and one area in a browser from
  the download to the joined file.

## Risks / Trade-offs

- [The two ways of ordering drift apart] → decision 3: compared in `cargo test`.
- [Moving the request behind a function changes how the native fetch repeats a request] → the tests
  of retries, time limits and cancellation in `native/web.rs` stay and must pass unchanged.
- [`cfg` lines spread through the code] → they stand in the modules of the table; the bake's rules
  hold none.
- [A module can address 4 GB] → the bake stays far below it (209 to 231 MB measured); the merge of
  runs keeps the fetch below it too.
- [A provider stops answering pages of other origins] → nothing here can help; all four answered in
  December 2026, and the document names the dependence.
- [A new Rust version] → the digest in the script is changed with it; until then the script stops
  and says why.

## Migration Plan

Nothing to migrate. The browser build is added beside the others; taking it out again leaves the
native program as it is.
