# Rust bake comparison on Windows

This records the initial local baker. See the [full workflow comparison](native-workflows.md)
for the later release with network, planning, inspection and the panel.

Measured 12 December 2026 on a Core i7-12700H, Windows x64 build 26300.
The reference uses the project's Python 3.14.10 environment. The native
binaries use Rust 1.100.1 MSVC, the locked crates and the same GEOS 3.14.1
as Shapely. Viewer tests used Node 24.14.0.

The five single-worker city runs took **223.38 s in Python and 70.56 s in
Rust**, a 3.17× speedup for the combined workload. The largest working set
fell from **1,217.1 to 185.7 MiB**. Total CPU time fell from 218.48 to
68.20 seconds, a 68.8% reduction. This measures CPU work. No battery or
package energy meter was used.

## Paired runs

All five fetches are from Overture release `2026-11-18.0`. Each covers the
same 10 × 10 km point area for both engines, divided into 100 one-kilometre
tiles. The shipped settings use 0.1 m units, a 3 km margin, 1.4 km reach,
four chunks of 25 tiles, Zstd level 19 and no automatic join. Each process
verifies its inputs and writes a fresh output directory. Download time is
excluded. These are individual paired observations. The machine also ran
verification work. For context, an earlier five-area pass measured 214.36 s
for Python and 70.29 s for Rust.

| Area | Python s | Rust s | Speedup | Python CPU s | Rust CPU s | Python peak MiB | Rust peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| kamikochi | 4.374 | 1.742 | 2.511 | 3.813 | 0.906 | 272.0 | 46.0 |
| bangkok | 43.135 | 14.257 | 3.026 | 41.953 | 14.047 | 662.6 | 112.4 |
| boston | 43.817 | 13.189 | 3.322 | 42.594 | 12.906 | 913.0 | 158.6 |
| osaka | 62.133 | 20.688 | 3.003 | 61.031 | 20.234 | 1113.5 | 154.6 |
| tokyo | 69.922 | 20.688 | 3.380 | 69.094 | 20.109 | 1217.1 | 185.7 |

The mode comparisons use Kamikochi, except the terrain fixtures. The graph
case enables every infrastructure type, graph nodes, identifiers, automatic
join and tile retention. Grid mode uses a 1,500 m margin and 700 m reach
so the same local extract covers the strip tiles. Roads uses just segments
with identifiers. The following join reads those 100 tiles. Terrain uses
the existing local test server fixtures for GSI PNG and Mapterhorn lossless
WebP at 5 m spacing. These small tests include process startup.

| Mode | Python s | Rust s | Speedup | Python CPU s | Rust CPU s | Python peak MiB | Rust peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| graph | 10.512 | 1.332 | 7.893 | 7.734 | 1.188 | 286.5 | 45.9 |
| grid | 4.450 | 1.047 | 4.250 | 3.906 | 0.953 | 274.3 | 45.8 |
| four workers (parent counters) | 3.744 | 0.475 | 7.874 | 1.313 | 0.984 | 81.9 | 126.4 |
| roads | 2.766 | 0.563 | 4.914 | 2.141 | 0.469 | 105.1 | 14.3 |
| roads-join | 4.311 | 0.157 | 27.434 | 2.172 | 0.156 | 89.0 | 10.4 |
| terrain | 1.361 | 0.068 | 19.986 | 0.875 | 0.031 | 94.4 | 10.4 |
| terrain-join | 1.280 | 0.048 | 26.500 | 0.859 | 0.016 | 79.7 | 8.5 |

[measure-native.ps1](../../tools/measure-native.ps1) starts the actual process,
measures elapsed time with a stopwatch, reads process CPU time after exit
and samples Windows peak working set while it runs. It polls every millisecond
for the first 100 ms and every 20 ms thereafter. The last short interval
can be missed. The Python interpreter behind the virtual environment runs
with the environment's packages on its search path, avoiding launcher-only
counters. The parent process counters omit child workers.

### Four workers

A separate run put the command in a Windows Job Object and measured the
whole process tree, including Python workers and their launchers. Peak
committed memory is the Windows job counter. The working set above measures
resident memory. Do not mix these columns.

| Area | Python s | Rust s | Speedup | Python CPU s | Rust CPU s | Python peak commit MiB | Rust peak commit MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Kamikochi | 3.984 | 0.495 | 8.04 | 7.969 | 0.938 | 4027.6 | 125.0 |
| Tokyo | 26.672 | 6.815 | 3.91 | 81.094 | 21.734 | 7855.2 | 488.1 |

The job recorded ten processes during each Python run and one during each
Rust run. On Tokyo, four native workers finish sooner while spending slightly
more CPU time than one. The DLL defaults to one worker to keep memory and
CPU demand down. For a loading screen on this machine, four workers gave
the shortest measured time.

## Optimization

The first Rust build used Arrow's streaming Zstd encoder for every small
page. Kamikochi took 191.39 s and Tokyo 465.26 s. At level 19, repeatedly
initializing a large compressor window dominated work on small tiles.
Reusing a bulk compression context per file, with the uncompressed size
known, cut these times to 1.64 and 19.83 seconds in the first optimized run.
The writer transcodes its own plain v1 pages, recomputing sizes, offsets,
page checksums and group CRCs. Both readers check the resulting files.

Tokyo still reached about 288 MiB when all decoded chunks were held for
seam processing. The writer now stages completed chunks and retains only
elevated line pieces and their original row numbers for the cross-chunk
pass. A seam change rewrites the footer while preserving the compressed
pages. The final Tokyo run reached 185.7 MiB. A full join can still require
substantial memory, especially for a large sparse terrain rectangle.

## Output checks

| Area | City files | Decoded rows | Differing rows |
|---|---:|---:|---:|
| Kamikochi | 100 | 1,832 | 0 |
| Bangkok | 100 | 271,511 | 0 |
| Boston | 100 | 175,916 | 0 |
| Osaka | 100 | 382,661 | 0 |
| Tokyo | 100 | 339,755 | 0 |
| Total | 500 | 1,171,675 | 0 |

The comparison (`native/tests/compare.py`, since removed) validates both files with
the Python reader. It checks header fields except the producing tool and
physical row-group descriptions, then compares decoded Arrow rows per
layer and block. For groups with a different order or schema it compares
multisets of non-null values, retaining row multiplicity and vertex order.
It compares ID files and source tables in file order. All 500 source tables
matched. The city files totalled 32,858,753 bytes for Python and 31,307,399
for Rust in the final paired run, excluding sidecars. The two
encoders use different layouts. File hashes across engines will differ.

- Graph mode matched across the 100 tiles and joined file, including all
  101 ID files. The adjacent GooGame checkout's `Tools/Maps/city_reader.py`
  loaded the joined city and exposed 1,380 identifiers and graph lists.
  No Rust reader was present in that checkout.
- Grid mode matched on 121 tiles. The seam checker verified all 220 shared
  borders, 726 cut ends and 20 off-ground anchors with zero failures. The
  44 outer borders were open. Strip-to-strip stitching is outside this test.
- The independent Python and Node readers emitted identical canonical dumps
  for all 923 city files across the benchmark modes and ten terrain files.
  Each engine also joined
  tiles produced by the other. The terrain comparison covered 3,528 tile
  points including shared edges, and 3,362 joined points. Heights, per-point
  source codes and credits matched.
- An offline synthetic test checks 500 m, 1 km and 2 km tiles, joining,
  dropping tiles, clearing obsolete IDs and protecting existing output
  against a bad manifest hash. Loading all 25 golden files through the CLI
  preserved every byte.
- A compiled C# consumer baked buildings, loaded a tile, observed a missing
  file error and cancelled a bake with its old output intact. A separate
  ABI test checked 100 byte-for-byte reads with up to four concurrent jobs
  and exercised the limit of 32 retained failures.

## Reproduction

Build and stage using [native.md](../native.md). Supply the five local
fetches for the same release. Use a new run name each time. The plan
generates its settings from `bake.toml`, prepares its own offline elevation
fixtures and checks each pair before advancing.

```powershell
. ./tools/native-env.ps1
$env:PYTHONPATH = "$PWD\.venv\Lib\site-packages;$PWD\src"
.\.venv\Scripts\python.exe native/tests/plan.py paired01
.\.venv\Scripts\python.exe native/tests/plan.py --run data/native-bench/paired01/plan.json
.\.venv\Scripts\python.exe native/tests/reference_tables.py
.\.venv\Scripts\python.exe native/tests/offline.py dist/citybake/citybake-rs.exe
.\.venv\Scripts\python.exe native/tests/abi.py dist/citybake/citybake_native.dll
$root = 'data/native-bench/paired01'
$cases = 'kamikochi','bangkok','boston','osaka','tokyo','graph','roads','grid','parallel'
$folders = $cases | ForEach-Object { "$root/$_/rs" }
.\.venv\Scripts\python.exe native/tests/readers.py @folders
.\.venv\Scripts\python.exe tools/check_seams.py data/native-bench/paired01/grid/rs/grid
.\.venv\Scripts\python.exe native/tests/tree_bench.py py data/native-bench/py-tree01 tokyo
.\.venv\Scripts\python.exe native/tests/tree_bench.py rs data/native-bench/rs-tree01 tokyo
```

The plan writes timing JSON, comparison JSON and maps under
`data/native-bench/paired01`. Compile the managed smoke test with a Windows
x64 C# compiler and run it from the repository root with a fresh output path.

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /out:dist\citybake\ManagedSmoke.exe native\tests\ManagedSmoke.cs native\unity\CityBake.cs
.\dist\citybake\ManagedSmoke.exe kamikochi data/native-bench/managed01
```

## Project checks

- Cargo formatting, Clippy with warnings denied, the locked release build and
  eight Rust tests passed. Ruff formatting and lint, Pyright, 436 Node tests
  and all 37 strict OpenSpec checks passed.
- The original working directory held five earlier sets with `index.json`
  and no `set.json`. Five report tests failed there. The original directories
  were preserved. Seven other cases hit Windows sandbox restrictions on file
  operations and process termination. All seven passed outside the sandbox.
- A separate copy with the same raw inputs and freshly baked Python sets
  ran 2,280 pytest cases. There were 2,258 initial passes, 15 skips and seven
  sandbox failures. Those seven passed on retry outside the sandbox, giving
  **2,265 verified cases**. Missing fixtures included Kobe, wider fetch margins
  and some combined city, graph and terrain sets.
- An additional run supplied native graph tiles and a combined city and
  elevation fixture. A 140 m bridge crossed the border between two 100 m
  tiles. The two remote anchors were each 70 m away. Six tests passed for
  graph reconstruction, anchor cells, terrain seams and merged viewer lines.

## Limits

The results cover Windows x64 and local inputs. No Unity Editor, IL2CPP,
mobile player or physical energy meter was exercised. Real city geometry
and controlled elevation fixtures serve different purposes. The terrain
timings do not predict a full city elevation bake. This earlier version used Python
for network acquisition and world scheduling. Both are implemented in the
[full Rust workflow](native-workflows.md). See [the native API](../native.md) for memory limits,
cancellation semantics and grid rebaking.
