# Acceptance

Measured on this machine: Windows 11, 24 threads, 32 GB; the release build.

## The reference

Baked by the program from before the change, every command with exit code 0.

| | Areas | Files |
|---|---|---|
| point mode, with ids, terrain and joined files | the five test areas, 100 tiles each | 2060 |
| grid mode, city tiles and joined files | the five test areas, 121 tiles each | 1232 |
| grid mode, with terrain and joined file | Bangkok, 121 tiles | 374 |
| grid mode, with terrain and joined files | the three small shapes in strips 135 and 139, 19 tiles | 83 |

In grid mode only Bangkok's kept terrain fetch reaches the tiles of the strips; those of the other
four areas were made for the tiles of point mode, and `bake-terrain` stops for them. The three shapes
stand in for them: two of them share a strip.

## The fetch's order in Rust against DuckDB

`cargo test`, on synthetic files with the nested columns of the release: the same ids in the same
order and the same value in every column a bake with any settings reads.

| Case | Rows of the files |
|---|---|
| the ten types | 70 000 for the buildings, 7 000 for each other type, about a quarter of them in the region |
| no row in the region | 30 for each of the ten types |
| one place for all rows | 300 |
| boxes ending on the region's sides, one step of the last digit before and after | 12, of which 8 are kept |
| a region over 180 degrees, features on both sides of it | 3 000, two regions |
| at least three sorted runs merged | 60 000 buildings, 14 000 segments |

With the column `speed_limits` taken out once, the test of the columns failed and named it.

## The module

`dist/browser/citybake.wasm`: 11 064 413 bytes, 2 677 929 with gzip. Built by
`tools/build-browser.ps1` in 77 s from nothing, zstd and the download of 14 crates included, and in
15 s after a change of the baker.

`tools/get-browser-deps.ps1` with an empty tools folder of its own:

| Run | Result |
|---|---|
| the first | both archives and four licence texts fetched, checked and unpacked; 38 minutes, nearly all of it the 100 MB from ziglang.org, which gave about 45 kB/s that night |
| the second | nothing fetched or written, under 1 s |
| an archive with one byte more | stops: unexpected digest |
| another Rust version | stops before anything is written, naming both versions |

The licence check passes with none of these tools in `.tools/`: 166 run-time crates of the Windows
build, 39 of the reader's, 121 of the browser build.

## The test areas with the module, under Node

100 km² each, from the kept fetches, 100 tiles in 4 chunks; one thread, the raw files in memory
beside the module, nothing else running but a slow download. "MB" is the module's memory at the end of the command.
Every file but the reports has the bytes of the program from before the change.

| Area | bake | bake-terrain | join | Files compared | Differ |
|---|---|---|---|---|---|
| Bangkok | 8.4 s, 156 MB | 9.9 s, 54 MB | 9.2 s, 165 MB | 408 | 0 |
| Boston | 7.6 s, 195 MB | 9.1 s, 86 MB | 6.9 s, 116 MB | 408 | 0 |
| Kamikochi | 0.6 s, 74 MB | 8.6 s, 74 MB | 3.5 s, 54 MB | 408 | 0 |
| Osaka | 12.7 s, 216 MB | 10.7 s, 68 MB | 11.7 s, 226 MB | 408 | 0 |
| Tokyo | 12.7 s, 226 MB | 11.3 s, 76 MB | 10.2 s, 183 MB | 408 | 0 |

## Four times the area

Bangkok from the fetch of 100 × 100 km around it (1.26 GB of raw files), under Node, `bake` alone,
one after the other, nothing else running but a slow download. No file but the report differs from the native
bake's.

| Area | Chunks | Time | Native, one worker | The module's memory | Files compared |
|---|---|---|---|---|---|
| 100 km² | 4 | 10.7 s | 9.0 s | 148 MB | 302 |
| 400 km² | 9 | 25.9 s | 23.9 s | 210 MB, 1.42 times | 1202 |

The spec allows 1.5 times.

## In a browser, from the download to the joined file

Lake Bled, 8 × 8 km, release 2026-12-16.0, in Edge 159 without a window, by a test page outside git:
the module in a worker, every file above 1 MB on the browser's private disk.

| Command | Time | The module's memory | Downloaded |
|---|---|---|---|
| `fetch --size-only` | 12.9 s | 27 MB | 16.8 MB, of it 16.2 MB of footers |
| `fetch` | 17.4 s | 62 MB | 186.4 MB, of it 185 815 164 bytes of row groups |
| `fetch-terrain` | 2.9 s | 20 MB | 16.8 MB |
| `bake` | 1.0 s | 45 MB | |
| `bake-terrain` | 5.5 s | 121 MB | |
| `join` | 3.0 s | 52 MB | |

- The size printed was 185 815 164 bytes in 24 row groups: the bytes the fetch after it downloaded in
  ranges, and no footer among them.
- Fetched and baked natively the same day: `citybake-dev compare` finds the 268 baked files equal, and
  the raw files hold the same rows in the same order with the same values in every column the
  module's hold (37 430 rows of seven types).
- Every request went to the four addresses of the settings.

## A type larger than the sort's memory

Tokyo, 10 × 10 km and the margin, release 2026-12-16.0, in the same browser with
`sort_memory_mb = 128`: 365 MB in 46.3 s. The buildings were written in 3 sorted runs and one
type after them in 2, then merged; the module's memory was 199 MB at the end, and the files the page held
in memory at most 9 MB. Against the native fetch of the same day with the shipped settings:

| Type | Rows, all the same in the same order | Largest row group |
|---|---|---|
| building | 674 679 | 16 384 |
| segment | 152 496 | 16 384 |
| infrastructure | 117 293 | 16 384 |
| land | 14 431 | 14 431 |
| land_use | 13 919 | 13 919 |
| water | 1 591 | 1 591 |
| land_cover | 192 | 192 |

## The native program before and after

The bakes of the first table again with the program of this change; `citybake-dev compare` over
each pair of folders.

| | Files | Result |
|---|---|---|
| point mode, five areas with terrain and joined files | 2060 | equal |
| grid mode, five areas, city tiles and joined files | 1232 | equal |
| grid mode, Bangkok with terrain and joined file | 374 | equal |
| grid mode, the three shapes with terrain and joined files | 83 | equal |

The Windows build's run-time crates are the same 220 lines of `cargo tree` as before, versions
included; `Cargo.lock` gained one line, `arrow-select` among the dependencies of the baker, at the
version it already held.

## The tests of the module

`node --test native/tests/browser.test.mjs`, 8 tests, 2 s. The five commands over the synthetic
release leave the native program's files: with the shipped settings 45 files byte for byte, 24 raw
rows, 2 manifests; with every field of `[extras]` on 51 files, 26 rows, 2 manifests. Without a
module the tests pass with a note.

## The checks

Once, on the final code, all with exit code 0: `cargo fmt --check`, clippy with warnings denied,
`cargo test --workspace` (146 tests, one more ignored as before), the two Node tests of the native
program, and the browser build's test with the module built. The reader and the viewer did not
change, and their checks were not run.

## Not tested

- Browsers other than Edge 159 on Windows without a window; telephones and tablets; a page with a
  user in front of it.
- Areas above 400 km² with the module, and above 100 km² with its fetch in a browser; the terrain
  of an area above 100 km².
- The bakes of the five test areas and of Bangkok's 400 km² in a browser: they ran under Node, with
  the files in memory.
- Grid mode with the module, and the settings `graph` and `[infrastructure] types`: one source with
  the native program, not compared.
- A disk that fills up while the module writes, and a browser that takes its stored files away.
- GSI's elevation tiles from a page: the server allows pages of any origin by its headers, the
  tiles came from a test host.
- A Mapterhorn or Overture outage in the middle of a browser's download; the repeats were tested on
  the test host alone.
- Grid-mode terrain of Tokyo, Osaka, Kamikochi and Boston before and after: their kept terrain
  fetches do not reach the tiles of the strips.
- Another Windows machine, and Windows PowerShell of another version, for the two scripts.
- Linux, postponed by the project's rules.
