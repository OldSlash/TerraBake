# Native map workflows on Windows x64

These measurements used the earlier Parquet writer. See the
[byte comparison and updated timings](native-byte-parity.md) for the shared writer.

Measured on 12 December 2026 with Overture release `2026-11-18.0`, Python
3.14.10, Rust 1.100.1 MSVC release, DuckDB 2.0.1 and GEOS 3.14.1. The
[initial local bake study](rust-bake.md) covers the compression and seam
optimizations in the first version. This run includes acquisition, planning,
inspection, the panel, managed clients and the expanded bake reports.

## City and elevation

The five point bakes took **217.12 s in Python and 72.62 s in Rust**
combined, a **2.99× speedup**. The largest process working set fell
from **1226.9 to 219.4 MiB**. Summed process CPU fell from
213.30 to 69.94 seconds (67.2% less). The city times below include the
final whole-road diagnostic pass. A paired run immediately before the last
diagnostic changes took 72.87 s in Rust. The final executable produced
byte-identical city files in all nine city configurations. Timings predate
the final switch to Windows IDN tables for network host names. That build
repeated the graph comparison, the public catalogue and range probe, HTTP
fixtures and plugin tests.

| Case | Python s | Rust s | Speedup | Python CPU s | Rust CPU s | Python peak MiB | Rust peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Kamikochi | 3.846 | 2.056 | 1.87× | 3.516 | 0.875 | 290.6 | 63.6 |
| Bangkok | 40.855 | 15.309 | 2.67× | 40.016 | 14.703 | 704.8 | 136.2 |
| Boston | 41.026 | 13.296 | 3.09× | 40.516 | 12.891 | 933.5 | 176.3 |
| Osaka | 63.042 | 21.386 | 2.95× | 62.344 | 21.109 | 1117.1 | 185.9 |
| Tokyo | 68.352 | 20.576 | 3.32× | 66.906 | 20.359 | 1226.9 | 219.4 |
| Graph, infrastructure, IDs and join | 9.116 | 1.229 | 7.42× | 6.828 | 1.188 | 286.9 | 51.1 |
| Shared grid | 4.032 | 0.966 | 4.18× | 3.641 | 0.922 | 265.1 | 51.4 |
| Four workers | 3.159 | 0.427 | 7.40× | 1.109 | 0.984 | 82.4 | 122.6 |
| Roads and IDs | 2.268 | 0.453 | 5.01× | 1.969 | 0.375 | 105.6 | 19.2 |
| Join roads | 3.279 | 0.153 | 21.48× | 2.125 | 0.125 | 88.9 | 14.7 |
| Terrain | 1.254 | 0.072 | 17.33× | 0.844 | 0.047 | 94.9 | 14.8 |
| Join terrain | 1.085 | 0.047 | 23.31× | 0.734 | 0.031 | 81.0 | 11.7 |

Each city covers 100 km² in point mode with 100 one-kilometre tiles.
One worker handles four chunks with a 3 km margin. Both engines read the
same files acquired by Rust and write to new directories. The alternate modes
use Kamikochi. The graph case includes infrastructure, IDs and automatic
join. The grid uses a 1.5 km margin and 700 m reach. The roads case includes
IDs. Terrain uses the two small provider fixtures and their joins.

## Downloads and services

Two complete anonymous downloads of all five areas selected the same
2,283,387,259 bytes of compressed groups and footers as the Python manifest.
This number excludes HTTP overhead and extra suffix reads. Comparing all 50
tables in batches found identical values in all columns, including nested
values, in the same order across 4,241,260 rows. The Parquet encoders can
express nullability differently.

| Five-area fetch | Wall s | CPU s | Peak working set MiB |
|---|---:|---:|---:|
| Python reference manifest, earlier run | 329.79 | unavailable | unavailable |
| Rust first complete run | 410.38 | 75.09 | 818.2 |
| Rust after tuning | 318.00 | 66.58 | 508.2 |

The first implementation fetched one group at a time. The tuned path uses
up to 12 concurrent footer requests and reuses the tail already read for
large footers. It batches up to eight selected ranges with a 32 MiB
compressed budget or a single oversized group. It writes the original
compressed columns in release order, then applies embedded SQL in DuckDB.
The query memory target is 384 MB with a 768 MB fallback for sorts that
cannot spill enough data. The process also uses memory outside DuckDB.
The last fetch recovered from four transient failures. The two engines ran
at different times. Network conditions limit direct comparisons.

The remaining comparisons use a local release, controlled HTTP fixtures
and small plans so both engines see the same inputs. Inspection uses the
real Kamikochi extract. Startup dominates subsecond runs.

| Case | Python s | Rust s | Speedup | Python CPU s | Rust CPU s | Python peak MiB | Rust peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Fetch ten types | 1.637 | 0.685 | 2.39× | 1.359 | 0.625 | 118.6 | 45.2 |
| Fetch terrain | 1.078 | 0.103 | 10.43× | 0.828 | 0.047 | 81.6 | 13.3 |
| Fetch base map | 0.833 | 0.070 | 11.93× | 0.563 | 0.031 | 61.3 | 11.6 |
| Inspect Kamikochi | 2.980 | 2.568 | 1.16× | 2.719 | 2.344 | 153.5 | 109.9 |
| Plan two tiles | 0.916 | 0.051 | 17.99× | 0.672 | 0.047 | 75.0 | 11.9 |
| Run plan | 2.752 | 1.392 | 1.98× | 2.203 | 1.125 | 121.3 | 45.3 |
| Resume completed plan | 0.907 | 0.025 | 35.62× | 0.734 | 0.016 | 75.5 | 7.3 |
| Dump | 0.705 | 0.025 | 27.70× | 0.531 | 0.016 | 66.8 | 7.3 |
| Stats | 0.925 | 0.025 | 36.44× | 0.688 | 0.016 | 80.0 | 7.4 |

Inspect reads building geometry in Arrow batches and returns DuckDB result
chunks through its C interface. Removing intermediate JSON files and
redundant schema queries reduced a development run from 3.58 s and
124.4 MiB to 3.41 s and 110.2 MiB. Inspection results were compared by
field and query values, allowing ordering of tied SQL rows and a tolerance
of 1e-8 for floating-point distance summaries.

## Checks and limits

- The five point sets contain 1,171,675 decoded rows. Across point, grid,
  graph, roads, parallel and joined results, 923 city files matched by
  decoded row content, semantic header, dataset lists and optional IDs.
  The comparison excludes tool metadata and physical row group encoding.
  It compares multisets when row order differs. Aggregate point city sizes
  were 32,858,753 bytes for Python and 31,307,399 for Rust, excluding sidecars.
- Eight terrain tiles and two joined rasters matched heights, source indices
  and semantic headers. An additional live GSI and Mapterhorn check compared
  all 3,528 points across two small Tokyo and Boston subsets, including six
  absent GSI tiles. The live Natural Earth check verified ten GeoJSON files.
- The graph case matched read, written and tile-row counts for all eleven
  layers, building vertex distributions, span counts, placement counts and
  graph totals. Both engines reported 406 nodes, 888 references, 523 edges
  and the same 67 steep ramps by segment ID and grade. Reports have their
  own schemas. Native phase timings, drop categories and some geometry
  diagnostics have different detail. Python allocation tracing is inapplicable
  and the Rust Arrow allocator peak is null. Use process counters in a host.
- The Rust dump and stats commands matched the Python reader on 101 city
  files and ten terrain files. The Python and Node readers agreed on all
  119 canonical dumps in the graph and terrain test folders, including the
  eight city tiles used as anchor fixtures.
- A controlled HTTP service simulated a 503 and a connection closed before
  headers. The client retried, verified complete data, reused it and preserved
  the old release when a forced fetch failed. World tests exercised default,
  country, box, cell and explicit tile selection, skipped tiles, splitting,
  resume, reuse, forced work and missing-tile repair. The native footer index
  uses a separate JSON cache. A whole-planet run was outside the test.
- The standalone panel served the viewer, checked settings and area changes,
  saved presets, validated requests and ran a fetch, bake and join through its
  queue. The test covered logs, reports, failed, stopped and interrupted runs.
  The managed client used a copied package with a system-only PATH.
  C# exercised acquisition, baking, joining, loading, statistics, dumps,
  world planning and execution, and server cancellation. The ABI test checked
  100 loads, four concurrent jobs and 32 retained error handles. Unity Editor,
  IL2CPP and non-Windows targets were not exercised.
- Ruff, Pyright, Rust formatting, Clippy and 12 release tests passed. The opt-in
  catalogue test passed separately. Node passed 436 tests on Node 24. Strict
  OpenSpec validation passed 38 items. The Python suite passed 2,265 tests
  and skipped 15 in an isolated copy with current reference sets. The
  checkout's old sets use `index.json` and fail five checks that require
  `set.json`. They were left intact. Skips include unavailable Kobe and wide
  margin extracts, and missing combined graph or terrain fixtures.

## Method and reproduction

[The Windows sampler](../../tools/measure-native.ps1) launches a fresh
process per case and samples its OS working set. CPU is process time.
In the four-worker case Python workers run in separate processes, so the
parent figures undercount Python CPU and memory. The [earlier process-tree
measurements](rust-bake.md) include those children. Short runs can have a
missed memory peak or only one CPU timer tick. These are observations on
a shared machine. CPU time is an indicator of work. No energy meter was used.

Build and stage as in [the native guide](../native.md). Use an unused run
name and a fresh data directory. The example assumes Python reference
extracts for the same five areas and release already exist in `data/raw`.

```powershell
. ./tools/native-env.ps1
$env:CITYBAKE_EXE = "dist/citybake/citybake-rs.exe"
$env:CITYBAKE_DATA = "data/native-check"
$env:PYTHONPATH = "$PWD\.venv\Lib\site-packages;$PWD\src"
$py = ".\.venv\Scripts\python.exe"
& $env:CITYBAKE_EXE fetch --all --data-dir $env:CITYBAKE_DATA
& $py native/tests/compare_fetch.py data/raw data/native-check/raw
& $py native/tests/plan.py paired02
& $py .tools/task-queue/run.py .tools/task-queue/native-paired02.json
$graph = "data/native-bench/paired02/graph"
& $py native/tests/reports.py "$graph/py" "$graph/rs"
& $py native/tests/workflows.py $env:CITYBAKE_EXE data/native-fixtures --measure
& $py native/tests/panel.py dist/citybake data/native-panel data/native-fixtures/bucket
& $py native/tests/abi.py dist/citybake/citybake_native.dll
& $py native/tests/offline.py $env:CITYBAKE_EXE
```
