# Native bake file comparison

Measured 12–13 December 2026 on Windows x64 using Overture release
`2026-11-18.0`, Python 3.14.10, Arrow C++ 26.0.1, GEOS 3.14.1 and the MSVC
Rust release build. The Python baker and the browser reader are unchanged.

## Files

All 2,101 distributable files matched their reference SHA-256 over 66,816,986
bytes per engine. The comparison includes paths and full files, including
the Parquet footer. It excludes copied inputs and counts each additional
join once, without recounting the tiles used to create it.

| Output | SHA-256 matches | Differences |
|---|---:|---:|
| City tiles and joins | 929 | 0 |
| Source tables | 921 | 0 |
| ID tables | 201 | 0 |
| Terrain tiles and joins | 16 | 0 |
| Set descriptors | 12 | 0 |
| Notices | 22 | 0 |

The primary matrix has five 100-tile point sets, a 121-tile grid, a four-worker
bake, a graph with infrastructure and automatic join, a roads-only bake and join,
and two four-tile elevation fixtures with joins. Additional cases join all
five cities and the grid without ID files, and bake six grid terrain tiles.
The separate offline test compares synthetic sets at 500, 1,000 and 2,000 m,
including joins with and without ID files. Tests also reject an extra path or
a changed byte even when parsed JSON is equivalent.

**The complete directory comparison still reports 22 differences.** All are
run reports. The directory comparison ignores step times, total time, memory
and placement error. Even then, the native tool identity, chunk and layer
counters, estimates, source summaries and nested join reports differ. The
native report retains its own fields for clients. The graph check agrees on
read and written counts, building vertices, nodes, edges, spans and grades.
Report compatibility remains separate from the byte result above.

## Why bytes differed

* The original Rust writer stored page statistics differently and recompressed
  pages. A sample column took 36 bytes instead of 66. Even Arrow C++ defaults
  to a separate page index, while the Python configuration disables it. On
  the joined graph's first page this changed 69 bytes to 39 with the same
  compressed payload. The new native path uses the reference library directly.
* Source tables use dictionaries and their Arrow list child is named `item`.
  The map schema uses `element`. Schema metadata, page checksums, group offsets
  and compression settings all affect the final digest.
* Header JSON follows the reference's ordering, spaces, Unicode escaping and
  float formatting. Set descriptors use one-space indentation and a final LF.
  Notices include the same source counts, bounds, settings and credits.
* In Tokyo's joined file two pairs of roads swapped places on equal spatial
  keys. The join now follows tile order by j, then i, and uses the earliest
  contributing input row to break ties. Source attribution keeps the first
  dataset distinct from the sorted list of all datasets.
* A fetch timestamp is part of terrain provenance. A fixed test date and a
  fresh download produced different bytes. The controlled HTTP test feeds
  both bakers the same manifest, including the real date. No comparison
  rewrites an output to remove metadata.

## Process measurements

The packaged CLI ran with the same data and settings as the saved Python
reference measurements from the [workflow study](native-workflows.md).
Each point area covers 100 km². Alternative city modes use Kamikochi.
`tools/measure-native.ps1` measures elapsed time, process CPU and sampled
peak working set. The four-worker row covers the parent process only.
These are single observations taken at different times. Other tests ran
concurrently. Small timing differences may reflect system load or caching.

| Mode | Python s | Rust s | Python CPU s | Rust CPU s | Python peak MiB | Rust peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| Kamikochi | 3.85 | 1.15 | 3.52 | 1.06 | 290.58 | 55.61 |
| Bangkok | 40.85 | 15.63 | 40.02 | 15.14 | 704.76 | 142.38 |
| Boston | 41.03 | 14.09 | 40.52 | 13.69 | 933.51 | 182.66 |
| Osaka | 63.04 | 22.62 | 62.34 | 21.95 | 1117.06 | 195.92 |
| Tokyo | 68.35 | 21.77 | 66.91 | 21.33 | 1226.88 | 228.20 |
| Four workers | 3.16 | 0.68 | 1.11 | 1.39 | 82.40 | 126.19 |
| Grid | 4.03 | 1.50 | 3.64 | 1.20 | 265.15 | 56.26 |
| Graph, IDs, infrastructure and join | 9.12 | 1.72 | 6.83 | 1.64 | 286.93 | 55.69 |
| Roads and IDs | 2.27 | 0.68 | 1.97 | 0.53 | 105.55 | 24.34 |
| Join roads | 3.28 | 0.17 | 2.12 | 0.19 | 88.92 | 20.05 |
| Terrain | 1.25 | 0.15 | 0.84 | 0.06 | 94.91 | 19.40 |
| Join terrain | 1.09 | 0.06 | 0.73 | 0.09 | 81.04 | 17.78 |

For the five single-worker cities the totals are 217.12 s and
75.25 s, a 2.89× speedup. Process CPU fell from 213.30 to 73.17 seconds.
Maximum working set fell from 1,226.88 to 228.20 MiB. The previous Rust
writer took 72.62 s and peaked at 219.4 MiB on this suite. The new package
adds Arrow and Parquet DLLs. Power consumption was not measured.

## Reproduction and limits

Follow the [native build instructions](../native.md). With paired raw data, the
runs were planned and made by a script since removed from the repository; its permanent
plan included the Tokyo and grid joins. The five shared fields of the output folders were
compared by another script since removed. The additional diagnostic comparison of two
output folders, which leaves out the run's own figures, is
`citybake-dev compare <folder A> <folder B>`.

The packaged C# test ran without Python on PATH. It exercised fetch, bake,
join, asynchronous load, dump, statistics and world jobs. The ABI test
verified 100 file reads across four concurrent jobs. A separate call to
`cb_start` baked the graph and both terrain sets directly through the DLL.
Their files passed the same hash check. Loading the joined graph and a joined
terrain file through the DLL also returned the Python reference bytes.

The independent Node
and Python readers agreed on 119 dumps, including eight city inputs to the
terrain fixture. The native dump and statistics comparison matched 101 city
files and ten terrain files.

Rust had 15 passing tests and one ignored live catalogue test. All 436 Node
tests passed. Python had 2,265 passes and 15 skips in the isolated checkout
with current baked sets. Four Windows sandbox failures passed individually
on rerun outside the sandbox. The reference source and test files were
checked against the working tree. Ruff, Pyright, rustfmt, Clippy and strict
OpenSpec validation passed.

A built Unity player, Linux, other Arrow builds,
arbitrary input datasets and identical raw download containers are outside
these measurements.
