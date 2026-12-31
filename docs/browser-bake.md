# The bake in a browser

The baker as a WebAssembly module: a page can fetch, bake and join an area on its visitor's own
computer, with the files the native program writes. It is the crate of `native/`, built twice:

- `terrabake.wasm`, for the target `wasm32-wasip1`: one thread, for every browser;
- `terrabake-threads.wasm`, for `wasm32-wasip1-threads`: `bake` and `bake-terrain` share their work
  among up to four threads, for a page that may share memory ([below](#several-threads)).

What the platform changes is chosen by `cfg(target_arch = "wasm32")`, what the threads change by
`cfg(terrabake_threads)`, which the build script sets; neither is compiled into the native program.
The repository gives the modules, this document and the host of the tests
(`native/tests/browser-host.mjs`), no ready component for a page.

## Building

On Windows x64, in a session that has run `. .\tools\native-env.ps1`:

```powershell
.\tools\get-browser-deps.ps1
.\tools\build-browser.ps1
```

`get-browser-deps.ps1`, needed once, fetches into `.tools/browser/` the Rust standard library of
both targets (24 MB each) and Zig, the C compiler of zstd (100 MB), from their publishers, checked by
SHA-256, and the licences of the targets' C library. It stops when the installed Rust is not the
version whose digests it holds: a new Rust version changes the version and the digests in the
script together. `rustup target add` is not used, so the installed toolchain stays as it is.

`build-browser.ps1` does for each target: it compiles the C sources of the locked `zstd-sys` crate
with Zig, writes Cargo's settings of the build into `.tools/browser/cargo.toml` or
`cargo-threads.toml` and builds the program with `--locked` in a target folder of its own. Then it
stages `dist/browser/`: both modules, `LICENSE`,
`DATA-LICENSE.md`, `THIRD-PARTY-NOTICES.md` and `licenses/` (the crates', zstd's and the C
library's). It prints the size of each module, plain and with gzip (2.8 and 2.9 MB). Its first run lets Cargo download
the locked crates that the Windows build does not need. Neither script is needed to build or to
test the native program.

## What it does and does not

The commands `fetch` (with `--size-only`), `fetch-terrain`, `bake`, `bake-terrain` and `join`,
with the flags, settings files, folders, messages and exit codes of [packages.md](packages.md).
Any other command ends with exit code 1 and `<command> is not in the browser build`; a flag the
command does not read with exit code 2.

From the same raw files, area and settings every baked file has the bytes the native program
gives it, except the reports, which hold times and memory. What differs:

- **The fetch orders its rows without DuckDB** (`native/ordered.rs`): the same rows in the same
  order, in row groups of 16 384 rows. Its raw files hold the columns a bake reads with any
  settings and leave out the others, so `inspect` of the native program does not run on them. A
  type whose rows take more than `sort_memory_mb` of `fetch.toml` is sorted in parts, written
  into the fetch's partial folder and merged. `sort_memory_retry_mb` has no effect, and the
  manifest's `duckdb` is null.
- **Few threads.** In `terrabake.wasm` a city or terrain bake does its work on the page's one
  thread, whatever `[run] workers` or `--workers` says. In `terrabake-threads.wasm` they are taken up
  to 4; every other command has one thread. No byte of a map file depends on the module or on the
  number. Requests go out one after another whatever `[download]` and `[requests]` allow at a time.
- **The time limits of a request are the page's**: `[timeouts]` and `timeout_s` have no effect. The
  repeats and the pauses of `[retries]` hold.
- **`If-Match` is not sent**, since a page would have to be allowed it by the server first. The
  `ETag` of an answer is compared with the listed one, where the server lets the page read it.
- **No file locks**: run one command at a time over one set of files.

## What the page gives

A module instance runs one command, from `_start` to its exit, and waits for every answer: it
belongs in a worker, where a page may make a request that waits (`XMLHttpRequest` with `async`
false) and use files that answer at once (`createSyncAccessHandle` of the origin's private file
system). `terrabake.wasm` takes the functions below and no other, `terrabake-threads.wasm` also those
of [Several threads](#several-threads); a test compares them with these lists.

### Import module `terrabake`

Texts are UTF-8, given by their address in the module's memory and their length in bytes.

| Function | What it does |
|---|---|
| `http_get(url, url_len, range, range_len) -> i32` | makes a GET request and waits for the whole answer; `range` is the value of the `Range` header, of length 0 for none. The HTTP status, or 0 when there was no answer (no network, the page's own time limit) |
| `http_body_len() -> i32` | the length of the last answer's body in bytes |
| `http_body_take(to)` | writes that body to `to`; the page may then let go of it |
| `http_header(name, name_len, to, cap) -> i32` | writes the first `cap` bytes of a header of the last answer to `to`; the header's whole length, or −1 where it is missing or the page may not read it. Asked for: `etag` and `last-modified` |
| `progress(done, total)` | the parts of the running bake that are done, after each: the chunks of `bake`, the tiles of `bake-terrain`. The checks, the notices and the publication of the files follow the last part |

A request without an answer, or with the status 429, 500, 502, 503 or 504, is repeated by
`[retries]` of `fetch.toml`; the manifest lists each repeat.

### Import module `wasi_snapshot_preview1`

WASI preview 1. An error is a number of its list (`noent` 44, `exist` 20, `notdir` 54, `isdir`
31, `notempty` 55, `badf` 8). The program finds four descriptors open: 0, 1 and 2, the standard
streams, and 3, the folder `.`, in which every path of a command lies.

| Function | What the baker needs of it |
|---|---|
| `args_sizes_get` | the number of the arguments and their length: `terrabake`, the command, its flags |
| `args_get` | the arguments |
| `environ_sizes_get` | the environment, which may be empty |
| `environ_get` | the same |
| `clock_time_get` | the time (clock 0), which the manifests and the notices name, and a clock that only goes forward (clock 1) |
| `random_get` | random bytes, for the order of tables in memory; no file depends on them |
| `poll_oneoff` | a pause of the length given, between the repeats of a request |
| `sched_yield` | nothing: 0 |
| `proc_exit` | the end of the command with its exit code; it must not return, so it throws |
| `fd_prestat_get` | the folder of descriptor 3, `badf` for any other |
| `fd_prestat_dir_name` | its name, `.` |
| `fd_fdstat_get` | the kind of a descriptor and its rights |
| `fd_filestat_get` | the kind and the size of an open file |
| `fd_read` | reads from the descriptor's position |
| `fd_write` | writes there; the output of the command comes on 1 (the reports as JSON) and its messages on 2 |
| `fd_seek` | moves the position; raw files are read in parts this way, many parts of one file in turn |
| `fd_readdir` | the entries of a folder. The baker removes entries while it reads them: the reading goes on over the entries that were there when it began |
| `fd_close` | closes a descriptor |
| `path_open` | opens or makes a file, or opens a folder |
| `path_filestat_get` | the kind and the size at a path |
| `path_create_directory` | makes a folder |
| `path_remove_directory` | removes an empty folder |
| `path_rename` | moves a file or a folder with all it holds, in place of a file that is there; every result is put in place by it |
| `path_unlink_file` | removes a file |

A path is relative to the open folder given with it, which is not always descriptor 3: a tree of
folders is removed from inside.

## Several threads

`terrabake-threads.wasm` starts its threads through the page. The command stays in the worker that
calls `_start`; this one worker has the files, the network and `progress`, and while the bake
computes it waits and reads and writes what the others need. The threads are further workers, the
helpers: they only compute. With `--workers N` a bake starts N helpers, for N from 2 to 4 (4 for
more); with `--workers 1`, and for the other commands, none.

### What a site changes

1. **Lets its page share memory.** The page, and the scripts of its workers, are answered with

   ```
   Cross-Origin-Opener-Policy: same-origin
   Cross-Origin-Embedder-Policy: require-corp
   ```

   Then `crossOriginIsolated` is true in the page and its workers. Such a page loads from other
   origins only what is asked for with CORS or allows it by `Cross-Origin-Resource-Policy`: images,
   fonts, frames and scripts of others have to be looked over. The requests of the module are made
   with CORS already. `same-origin` also cuts the page off from windows it opens on other origins,
   such as those of a sign-in.
2. **Chooses the module.** Where `crossOriginIsolated` is false, or `navigator.hardwareConcurrency` is
   1, it takes `terrabake.wasm` and everything stays as described above. A visitor downloads one of
   the two.
3. **Gives the memory, the helpers and `thread-spawn`** to `terrabake-threads.wasm`, as below, and
   passes `--workers` with `Math.min(4, navigator.hardwareConcurrency)`. The module cannot ask for the
   number of processors: without the flag it takes `[run] workers` of the settings for `bake` and 6 for
   `bake-terrain`, both at most 4.
4. **Ends all workers together**, also when a helper fails (below).

### What the module takes besides

| Import | What it is |
|---|---|
| `memory` (module `env`) | the shared memory, made by the page for each command: `new WebAssembly.Memory({ initial: 320, maximum: 65536, shared: true })`. `maximum`, in pages of 64 KB, may be less, where a browser refuses 4 GB; `initial` is best left as small as this, since the baker does not use what a page gives beyond its own beginning |
| `thread-spawn(start) -> i32` (module `wasi`) | gives a helper that waits the thread to run, by the number `start`, and returns at once: the id of the thread, a number from 1 on that no other thread of the command has, or a negative number when no helper waits. The command then ends with exit code 1 and `the page did not start N threads` |

The functions of `wasi_snapshot_preview1` and `terrabake` go to the command's worker as before. A
helper gives its instance the same names. Of them it needs `clock_time_get`, `random_get`,
`sched_yield`, `environ_sizes_get` and `environ_get` with an empty environment and, for the message of
a failure, `fd_write` on descriptor 2; the others are never called there and may throw. The
environment is asked for when an error arises on a helper: a helper without these two functions
stops there, and the message of the error is lost.

### In this order

1. The worker of the command makes the memory and **its own instance first**. The first instance over
   a memory prepares it for the thread that will run `_start`; started from a later one, the command
   would overwrite memory.
2. It makes the N helpers, sends each the module, the memory and a small shared array, and waits
   until each has made its instance, with the functions a helper needs (above, `environ_sizes_get` and
   `environ_get` among them), and said so. They have to be ready before `_start`: from then on
   the worker does not return to its event loop, without which a browser starts no worker.
3. It calls `_start`. `thread-spawn` writes the id and `start` into the array of a waiting helper and
   wakes it.
4. When the command has ended, the page ends the helpers. They do not end by themselves, and the
   next command takes a new memory and new instances.

```js
// in the worker of the command
const memory = new WebAssembly.Memory({ initial: 320, maximum: 65536, shared: true })
const calls = []                                  // per helper: its state, the id, start
const spawn = start => {
  const i = calls.findIndex(call => Atomics.load(call, 0) === 1)
  if (i < 0) return -1
  calls[i][1] = i + 1
  calls[i][2] = start
  Atomics.store(calls[i], 0, 2)
  Atomics.notify(calls[i], 0)
  return i + 1
}
const { exports } = await WebAssembly.instantiate(module,
  { wasi_snapshot_preview1, terrabake, env: { memory }, wasi: { 'thread-spawn': spawn } })
const helpers = await Promise.all(Array.from({ length: workers > 1 ? workers : 0 }, () =>
  new Promise((resolve, reject) => {
    const call = new Int32Array(new SharedArrayBuffer(12))
    const helper = new Worker('helper.js', { type: 'module' })
    helper.onmessage = () => { calls.push(call); resolve(helper) }
    helper.onerror = reject
    helper.postMessage({ module, memory, call })
  })))
try { exports._start() } catch (e) { /* the exit code proc_exit threw */ }
for (const helper of helpers) helper.terminate()

// helper.js
onmessage = async ({ data: { module, memory, call } }) => {
  const { exports } = await WebAssembly.instantiate(module, importsOfAHelper(memory))
  Atomics.store(call, 0, 1)
  postMessage('ready')
  Atomics.wait(call, 0, 1)
  try { exports.wasi_thread_start(call[1], call[2]) } catch (e) { /* tell the page: see below */ }
}
```

**A helper that fails** stops with an error out of `wasi_thread_start`, for example when the memory is
used up, and the command waits for it without end. The worker of the command cannot hear of it, so
the helper tells the page itself, by a `BroadcastChannel` or a `MessagePort` the page gave it, and
the page ends the worker of the command; its helpers end with it. What is left is what a stopped
command leaves.

**Shared memory in the page's functions.** `TextDecoder.decode` and `crypto.getRandomValues` refuse a
view of shared memory, and so may the functions that read and write files: copy the bytes with
`slice()` first. When the memory grows, `memory.buffer` becomes another object: take it anew at every
call.

### What it gains

Tokyo's 10 × 10 km (release 2026-11-18.0) in Edge 159 on the owner's machine (24 processors), files
in memory, one run each; the memory is that of the module at the end of the command:

| Module, `--workers` | `bake --ids` | `bake-terrain` |
|---|---|---|
| `terrabake.wasm` | 14.0 s, 249 MB | 11.0 s, 52 MB |
| `terrabake-threads.wasm`, 2 | 9.3 s, 285 MB | 6.2 s, 78 MB |
| `terrabake-threads.wasm`, 4 | 7.7 s, 288 MB | 3.7 s, 99 MB |

A city bake gains less, since one thread reads and unpacks the raw files and does the steps between
two shared ones. The helpers were ready in 10 ms.

### Inside

`native/browser.rs` (`threads`) keeps the command on its thread and gives the work that
`native/workers.rs` divides to a pool of helpers, whose files it reads and writes for them.
`native/browser/memory.rs` is the allocator of this module: the C library's has one lock, at which a
city bake on four threads lost all it gained. It also waits, after another thread has made the memory
larger, until the engine has told this one: V8 does so a little late, and a copy into the new part
would stop the bake before.

## Files

Before a command the page puts these under the folder `.`, with the paths of the repository;
the flags name others as in the native program ([data-layout.md](data-layout.md)).

| Command | Needs | Leaves |
|---|---|---|
| `fetch` | `areas/<area>.toml`, `bake.toml`, `fetch.toml` (without it the defaults) | `data/raw/<area>/<release>/`, and the footers it read in `data/source-footers/` |
| `fetch-terrain` | the same and `terrain.toml` | `data/raw/<area>/terrain/<date>/` |
| `bake` | `bake.toml`, the fetch, `areas/<area>.toml` (without it the outline the fetch recorded) | `data/baked/<area>/` |
| `bake-terrain` | the same, `terrain.toml`, the terrain fetch, `data/baked/<area>/` | the terrain tiles in `data/baked/<area>/` |
| `join` | `bake.toml`, `terrain.toml`, `data/baked/<area>/`, in grid mode `areas/<area>.toml` | `data/baked/<area>.city.parquet` and `.terrain.parquet` with their notices and reports |

In grid mode the baked tiles lie in `data/baked/grid/`. The raw files are the large ones: they
are read in parts, so a page keeps them on the browser's disk and not in memory. Once an area is
baked nothing reads them again but another bake.

## Starting and stopping

```js
const module = await WebAssembly.compileStreaming(fetch('terrabake.wasm'))
const args = ['terrabake', 'bake', 'home']       // what args_get gives
const { exports } = await WebAssembly.instantiate(module, { wasi_snapshot_preview1, terrabake })
memory = exports.memory                         // what the functions above read and write
try { exports._start() } catch (e) { /* the exit code proc_exit threw */ }
```

A command that ends without an error returns from `_start` or exits with 0. The next command
takes a new instance over the same files.

To stop a command, end its worker, and with it its helpers. What it leaves is what a killed native command leaves: the
map files as they were before it, and a folder `.<name>.partial`, which the next run of the
command removes, or, for a fetch, goes on from after the last finished type
([fetch.md](fetch.md)).

## Memory

A module can address 4 GB. A bake's memory follows its chunk and not the size of the raw files or
the number of chunks; a fetch holds at most one batch of row groups (`batch_mib`, or one larger
group) and the rows of its sort. What the page itself holds, its files in memory above all,
comes on top. Measured, at the end of a command: 148 MB for the bake of 100 km² of central
Bangkok and 210 MB for 400 km² (under Node, release 2026-11-18.0), 226 MB for the largest of the
five test areas, Tokyo; 199 MB for the fetch of Tokyo with `sort_memory_mb = 128` (in Edge,
365 MB of row groups).

## What a download costs

`terrabake fetch <area> --size-only` gives the bytes of the row groups before they are asked for
([fetch.md](fetch.md)); reading the footers for it takes about 16 MB for a small area, once. For
8 × 8 km around Lake Bled it said 186 MB, and for Tokyo's 10 × 10 km 365 MB (release
2026-12-16.0). The page counts the bytes of its own answers for the progress of a download. The
elevation tiles come on top and are not counted beforehand.

The module asks these addresses, all from its settings, and no other:

| Provider | Address | Named in |
|---|---|---|
| Overture's release catalogue | `https://stac.overturemaps.org/` | `--catalog` |
| Overture's bucket | `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/` | `--source`, `[download] region` of `fetch.toml` |
| GSI, for areas in Japan | `https://cyberjapandata.gsi.go.jp/` | `terrain.toml` |
| Mapterhorn, elsewhere | `https://tiles.mapterhorn.com/`, `https://download.mapterhorn.com/` | `terrain.toml` |

They answer pages of any origin. A provider that stops doing so ends the fetch in a page, and
nothing in the module can help; `--source` and the addresses of `terrain.toml` can name a copy.

## Credits

A baked file is a database under ODbL wherever it was baked, and [DATA-LICENSE.md](../DATA-LICENSE.md)
says what follows. A page that shows the map gives, where its visitors look for credits, the
credit line of each file drawn (`attribution` of its header; for terrain that of the terrain
file) and that the data is under ODbL. A page that lets its visitor keep a file gives the file's
notice with it. The module itself is under MIT; it is handed on with the notices staged beside
it.
