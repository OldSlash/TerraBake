# Native Rust audit follow-up

Measured on Windows x64, 13 December 2026. The baseline is `65f6db9`.
The [original audit](native-rust-audit.md) records how each failure was
reproduced. The CLI and DLL share the Rust implementation. Python, the
viewer, the C ABI and the file versions are unchanged.

## Regression checks

| Audit finding | Check on the release build |
|---|---|
| 1. Misassigned features | Swapped consecutive same-layer ID rows and source records, including a source swap across Parquet groups. Invalid headers, extra fields, missing and extra IDs, and short source tables failed. The previous join stayed byte-identical. |
| 2. Integral settings | Repeated the four controlled bakes with joins. Default, integer block distance, compression level 1 and chunk size 1 each matched all 17 Python files. The offline test also uses integral tile sizes, class heights, tolerances and wall heights. |
| 3. World resume | Deleted a source table, damaged a source table and flipped a stored page byte independently. Each recovery baked one of two tiles. A clean repeat baked zero. With a missing raw input, recovery failed before cleanup and preserved the manifest. |
| 4. Set identity | Changed the point descriptor release, settings and tool separately. Changed the tool in a tile footer. Each join failed. The valid grid join passed. |
| 5. Invalid loads | Empty Parquet files with unrelated columns, missing systems or invalid extents failed in both CLI and DLL. A valid empty city and the golden city and terrain files loaded. |
| 6. Cancellation | A local server stalled before headers and during a partial body. From cancel to terminal state, release and a second writer completing a deliberately invalid job took 71 and 73 ms respectively. The server was still waiting. Three panel runs exercised queued and active cancellation. |
| 7. Incomplete raw cache | Missing file, changed bytes and a missing manifest entry each failed. Restoring the original data allowed a cache hit. A failed forced fetch preserved the old manifest. |

The initial panel test had a race. A tiny local job could finish publishing
before the stop request arrived. The test now stalls a catalogue response
and waits for the server to receive the request before issuing stop. A
successful write retains its success state if cancellation arrives too late.

## Byte comparison

The [comparison matrix](native-byte-parity.md) matched **2,101 of 2,101**
distributable files by complete-file SHA-256, including Parquet footers.
The 66,816,986 bytes per engine comprise 929 city files, 921 source tables,
201 ID tables, 16 terrain files, 12 set descriptors and 22 notices. Copies
of input city tiles used as terrain anchors were excluded. Each additional
join counted only newly produced files.

All **22 diagnostic reports** still differ after normalizing timings and
other run-dependent figures. Differences include tool identity, counters,
source summaries and nested report structure. These remain outside the
file parity claim. Graph counts, vertices, spans and grades passed their
separate comparison. Native dumps and statistics matched Python on 101 city
and 10 terrain files. Python and Node agreed on 119 canonical dumps.

## Measurements

### Sparse terrain join

The benchmark (`native/tests/sparse_terrain.py`, since removed) places two valid
terrain tiles at opposite corners of a 4,801 by 4,801 grid. It runs three
alternating pairs of fresh release processes and checks the full SHA-256
of both the map and notice each time. Windows peak working set includes
Arrow, libraries, temporary buffers and the raster. The table gives medians
from [the process sampler](../../tools/measure-native.ps1).

| Metric | Before | After |
|---|---:|---:|
| Peak working set | 635.72 MiB | 149.25 MiB |
| Process CPU | 2.875 s | 2.813 s |
| Elapsed | 2.901 s | 2.847 s |

Peak memory fell **76.5%**. Separate height and source arrays use five bytes
per point. A negative source denotes an unseen point internally. A measured
point without a provider still has source zero. The encoder writes gaps as
zero, while the notice counts them separately. The join drops its raster
before reading back statistics, and the statistics reader processes one
terrain block per batch. The memory measurement covers these changes
together. The small time difference is insufficient to establish a general
speedup.

Run from the repository root with two packaged CLIs and the project virtual
environment. The test uses the checked-in golden tile.

```powershell
.\.venv\Scripts\python.exe native/tests/sparse_terrain.py $beforeExe $afterExe
```

### Other decisions

- The cache test walks a window of up to eight adjacent tiles along 128
  positions using a generated 256 by 256 PNG. Whole-cache eviction required
  152 decodes. FIFO eviction required 128 with the same 32-entry limit.
- On five 100-tile city sets, an instrumented bake skipped 21 redundant
  seam reads totalling 623,686 bytes. Existing neighbours are still read
  when stale seam metadata may need removal. The 500 source files totalled
  4,099,392 bytes. Writing borrowed Arrow buffers directly eliminates one
  allocation and one copy of each of those buffers. This is a count of
  avoided copies over the entire run. Peak memory was measured separately.
- A temporary road parser retained excess capacity for connector references.
  Giving those pairs their own allocation reduced peak working set from
  233.74 to 224.87 MiB in Tokyo and from 149.45 to 144.43 MiB in Bangkok
  relative to the intermediate build. Both outputs retained their hashes.
- Warm resume of the 121-tile grid took 48.6 ms before and 101.3 ms after
  the integrity checks. Each value is the median of seven new CLI processes
  after a warm-up. All reported zero new bakes. The extra reads are a
  deliberate cost of detecting page and companion damage before cleanup.
- The DLL host measured 48.92 MiB warm, 236.30 MiB while retaining 32
  results of 6,137,893 bytes each and 48.93 MiB after release. No additional
  handle budget or eviction policy was added. Clients must release owned
  results. The managed wrapper also allocates a copy.
- Kept independent checksum validation in report accounting and owned map
  buffers for the reader. No measured benefit justified weakening validation
  or extending native buffer lifetimes across the ABI.

### City and small terrain runs

The following table compares the previous release against this build.
Kamikochi values are medians of three additional paired runs alternating
engine order. Bangkok uses one additional pair with the same input.
Other rows use one run from the full regression matrix per build. Some jobs
ran alongside verification tasks. Treat timings as observations, especially
for short jobs. All paired runs checked output hashes.

| Case | Before, s | After, s | Before, peak MiB | After, peak MiB |
|---|---:|---:|---:|---:|
| Kamikochi, one worker | 1.167 | 1.157 | 55.53 | 55.81 |
| Kamikochi, four workers | 0.534 | 0.538 | 126.21 | 135.62 |
| Bangkok | 15.284 | 15.266 | 142.70 | 143.23 |
| Boston | 14.086 | 14.216 | 182.66 | 181.20 |
| Osaka | 22.617 | 22.283 | 195.92 | 192.38 |
| Tokyo | 21.765 | 21.425 | 228.20 | 224.87 |
| Grid | 1.500 | 1.546 | 56.26 | 56.34 |
| Graph with join | 1.715 | 1.653 | 55.69 | 55.91 |
| Roads only | 0.677 | 0.664 | 24.34 | 23.68 |
| Roads join | 0.174 | 0.192 | 20.05 | 19.93 |
| Small terrain bake | 0.155 | 0.104 | 19.40 | 20.00 |
| Small terrain join | 0.063 | 0.070 | 17.78 | 17.33 |

No uniform city speedup was observed. Four-worker peak memory varied from
126.04 to 150.79 MiB before and 126.45 to 141.48 MiB after. The median
increased by 9.4 MiB. Median CPU time with four workers was 1.219 seconds
in both builds. A memory-constrained host should start with one worker.

## Verification

Rustfmt, Clippy with warnings denied, Ruff format and lint, Pyright and
strict OpenSpec validation passed. The optional Clippy review found zero
functions above cognitive complexity 25, down from five. Twenty functions
still exceeded its 100-line threshold, down from 24. The unnecessary result
wrapper was removed.

The release suite passed 17 Rust tests and ignored one live catalogue test.
The packaged ABI test checked 100 byte-identical loads with four concurrent
jobs and 32 retained failures. A C# caller ran fetch, bake, join, dump,
statistics, load and world jobs in an isolated distribution without Python
on its search path. Controlled HTTP, terrain providers, grid, panel and
offline tests passed.

The full Python suite passed 2,265 tests and skipped 15 data-dependent
cases. It used a separate local copy with 500 current reference tiles to
avoid replacing legacy local bakes. Source, tests and viewer files were
checked against the working tree. Node passed all 436 tests.

No planet-wide bake, Unity player, live public service, direct energy
measurement or non-Windows build was tested. CPU seconds measure process
time. They cannot establish device power consumption.
