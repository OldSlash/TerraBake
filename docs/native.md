# Native map workflow on Windows

The Windows x64 crate produces `citybake-rs.exe`, `citybake_native.dll` and the
`citybake_native` Rust library. All three run the same Rust workflows for downloads,
inspection, world plans, city and terrain baking, joins, reading and serving
the local panel. Python remains available as a separate reference. The browser
uses the existing JavaScript viewer with its independent reader.

For the Windows desktop archive, extract the entire folder and follow
[START.md](../native/START.md). Double-click `WorldMaps.exe`. The Rust launcher
resolves the private runtime relative to the executable. Tao creates a native
window. Wry uses the installed WebView2 Runtime and a profile under
`runtime/data/webview`. Requests on the virtual `https://worldmaps.localhost`
origin go directly to the Rust panel in process. Normal launch opens no TCP
listener or external browser. Closing the window cancels work and releases
the queue. A missing runtime, busy library or startup timeout is reported to
the caller. Run `WorldMaps.exe --self-test` with redirected output for the
hidden UI check. Only `WorldMaps.exe serve --port 0` or another explicit
serve command starts the loopback service and prints a local URL.

For the CLI and plugin distribution, unzip the entire folder to a writable location.
Open PowerShell there and run `.\citybake-rs.exe serve`. Visit
[the viewer](http://127.0.0.1:8000/viewer/index.html) and open the panel.
Keep the DLLs next to the executable. No Python, Node, Rust installation or
package manager is needed on that machine.

## Build and package

Use Rust stable for x86_64-pc-windows-msvc,
Visual Studio C++ build tools, the Windows SDK and PowerShell 7. Run from the
repository root. A first Cargo build needs access to the locked crates.

```powershell
./tools/get-native-deps.ps1
. ./tools/native-env.ps1
cargo build --locked --release
cargo test --locked --release
cargo fmt --check
cargo clippy --locked --release --all-targets -- -D warnings
./tools/package-native.ps1
```

To produce the separate desktop ZIP after the release build, use PowerShell
7.5 or later. Acquire the base map once, or pass an existing full Natural
Earth directory to the packaging script with `-Basemap`.

```powershell
./target/release/citybake-rs.exe fetch-basemap
cargo build --manifest-path client/Cargo.toml --target-dir target --locked --release
rustc --edition=2024 -O -C target-feature=+crt-static client/launcher.rs -o target/release/WorldMaps.exe
./tools/package-desktop.ps1
```

The script creates a runnable folder next to
`releases/WorldMaps-Windows-x64.zip`. Use `-Archive` to choose a new output
filename. It reads the x64 CRT redistribution folder from Visual Studio
or `-Runtime`. It keeps the required DLLs, settings, viewer, attribution
and notices and omits the plugin, CLI and developer files. It checks
the map hashes and bundles both scales as gzip streams with the source
manifest under `runtime/licenses`. The viewer decompresses them locally.

The downloader verifies SHA-256 digests for DuckDB 2.0.1, Shapely 2.2.0
containing GEOS 3.14.1, and PyArrow 26.0.1 containing Arrow C++ and Parquet.
The extracted native dependencies are in `.tools/duckdb`, `.tools/geos` and
`.tools/arrow`. The C++ adapter builds with MSVC in C++20 mode. Only reference
tests and comparisons require the [Python environment](../README.md#install-and-check).
The lock file selects `idna_adapter` 1.0.0. Windows converts international
host names with `IdnToAscii` before URL parsing. The package step checks
runtime crates against the project's licence list. Build tools and their
notice files also appear in the inventory.

The environment script puts Cargo and MSVC on the session path, extracts the
GEOS C exports and generates the import library in `target/geos`. It changes
no global environment variables. The staging script uses Cargo's local cache.
Keep all eight DLLs together, including `arrow.dll`, `parquet.dll` and the
versioned Microsoft runtime libraries in `dist/citybake`. The package includes the C header, managed wrapper,
licences, notice files, area definitions, static viewer and default settings. It contains no map data. Keep GEOS
replaceable, preserve the notices and review redistribution terms before
shipping a game. The staged program and plugin do not start Python.

## Bake and read

In the repository, choose a fresh output folder to keep existing sets separate.
In the unpacked distribution use `$exe = ".\citybake-rs.exe"` instead. A first
fetch can transfer gigabytes. A local directory in the release layout also
works with `--source DIR --release VERSION`.

```powershell
$exe = ".\dist\citybake\citybake-rs.exe"
& $exe fetch kamikochi
& $exe inspect kamikochi
& $exe bake kamikochi --baked-dir data/native --ids --workers 2
& $exe fetch-terrain kamikochi
& $exe bake-terrain kamikochi --baked-dir data/native
& $exe join kamikochi --baked-dir data/native
& $exe stats data/native/kamikochi.city.parquet
& $exe dump data/native/kamikochi.terrain.parquet
& $exe bake kamikochi --layers segments --baked-dir data/roads --trace-memory
```

Bake city first so elevation sampling can use
remote anchors. Repeat terrain after changes to road cuts in an existing grid.
Keep the area definition available for the display name and grid selection.

- Pass one or more area keys or `--all`. Use `--areas-dir`, `--data-dir` and
  `--baked-dir` to give explicit paths. The default settings are `bake.toml`
  and `terrain.toml`. The city commands take `--settings` and join accepts
  `--terrain-settings`. The terrain command takes `--settings` for terrain
  and `--bake-settings` for the city layout.
- `[tiles]` controls point or grid output, size, margin and chunk. `[output]`
  controls automatic join and tile retention. Grid tiles are shared between
  areas. A join must stay inside one coordinate system. See [data layout](data-layout.md).
- Enable `graph = true` under `[segments]` and request `--ids` for clients
  needing graph nodes and original feature identifiers. To include the optional
  eleventh layer, enable the types in `[infrastructure]`. A comma-separated
  `--layers` restricts the bake. Identifiers and dataset lists are side files.
- The city report records distinct input features and emitted rows separately.
  It includes column and tile sizes, drop reasons, estimates, chunk reads,
  timings and process memory. The terrain report covers source counts,
  missing anchors and elevation bounds. `--trace-memory` adds the working set
  peak as a top-level field. Windows counters include the host in a game.
  Python allocator tracing does not apply to Rust. See the
  [comparison](reports/native-workflows.md) for diagnostic differences.
- `load <path>` writes binary Parquet to stdout. It checks the map version,
  coordinate system, extent, block grid, required column types, group ranges
  and checksums. It accepts empty city tiles. These checks cover the envelope
  and stored pages. Use `dump` to decode geometry or terrain samples.
- `join` verifies the layer and per-layer index of every source and ID,
  checks the tool version and compares point tiles with their set descriptor.
  Rebuild damaged tiles from the original fetch before retrying a join.

## Downloads, planning and the panel

`fetch` resolves the catalogue and lists S3 objects anonymously. It reads
footer statistics in parallel, then streams compressed groups that can
intersect the requested areas into a temporary Parquet file. Multiple areas
share this scan. Native DuckDB applies the embedded project SQL to produce the
ten sorted tables. Each completed area gets its plans and checksums. A fetch
can reuse a covering release after verifying the area, release, required tables
and SHA-256 checksums. An incomplete cache fails in place. Use `--force`
to fetch a replacement. Configure
timeouts and retry budgets in `fetch.toml`. Terrain uses GSI in Japan and
Mapterhorn elsewhere with the providers and resolutions in `terrain.toml`.

```powershell
& $exe fetch-basemap
& $exe world plan valley --box "137.63,36.25,137.65,36.27"
& $exe world run valley --pieces 1 --keep-raw
& $exe world run valley
& $exe serve --bind 127.0.0.1 --port 8000
```

Review the plan in `data/world/plans/valley/plan.json` before running.
Use `--country`, `--cells`, `--tiles` and `--skip-tiles` to select work.
Omitting selection requests the configured world coverage. The native
footer index has its own JSON cache. Resuming validates the tiles against
the recorded release, grid and settings. It verifies each stored group CRC
and checks each source table before skipping a tile or cleaning up raw files.
Incomplete tiles are baked again. Use `--again` to force a new bake.
The panel serves local assets, data, settings and job history under the
working directory. It runs one queued workflow at a time in process.
It requires a loopback address and validates browser origins and file paths.

## Unity and the C ABI

Copy the staged DLLs together into the Unity project's `Assets/Plugins/x86_64`
and the wrapper [CityBake.cs](../native/unity/CityBake.cs) into an assembly
that supports Tasks. Target Windows x64. Use absolute file paths, including
settings. A scene can await the following inside an async method with
`root` pointing to a writable folder holding the settings, areas and fetches.

```csharp
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using WorldMaps;

public static class MapJobs
{
    public static async Task<byte[]> BakeAndRead(string root, CancellationToken stop)
    {
        var output = Path.Combine(root, "native");
        await CityBake.FetchAsync(stop, "kamikochi",
            "--areas-dir", Path.Combine(root, "areas"),
            "--bake-settings", Path.Combine(root, "bake.toml"),
            "--settings", Path.Combine(root, "fetch.toml"),
            "--data-dir", Path.Combine(root, "data"));
        await CityBake.BakeAsync(stop, "bake", "kamikochi",
            "--areas-dir", Path.Combine(root, "areas"),
            "--settings", Path.Combine(root, "bake.toml"),
            "--data-dir", Path.Combine(root, "data"),
            "--baked-dir", output, "--ids");
        return await CityBake.LoadAsync(
            Path.Combine(output, "kamikochi", "tiles", "0_0.city.parquet"), stop);
    }
}
```

Use `FetchTerrainAsync(token, area, ...)` to acquire elevation and
`WorldAsync(token, "plan", name, ...)` or `WorldAsync(token, "run", name, ...)`
for world jobs. `CommandAsync(command, token, ...)` returns text for any
command that emits JSON or a dump. `RunAsync(token, command, ...)` returns
the raw bytes. The original `BakeAsync` also expects the command in its
argument list. Keep input paths and settings under application control.

The wrapper polls on a Task, copies the result off the Unity thread, propagates
native failures as exceptions and releases terminal jobs. Pass the returned
bytes to a Parquet map reader. Avoid synchronously waiting in a frame. Cancel
outstanding requests and await them before unloading the plugin or reloading
the scripting domain.

The public contract is [citybake.h](../native/citybake.h). Check that
`cb_abi_version()` returns 1. Submit the command and arguments as UTF-8 strings
separated by zero bytes, without the executable name or shell quoting. Input
is copied during `cb_start`. A zero handle indicates unavailable capacity,
an invalid input buffer or a request over 1 MiB. A DLL instance admits four
concurrent jobs, one writer at a time, and up to 32 unreleased handles.

| Operation | Caller responsibility |
|---|---|
| `cb_poll` | 0 means running, 1 ready, 2 failed, 3 cancelled and −1 unknown handle. |
| `cb_cancel` | Request cancellation. Continue polling until the job reaches a terminal state. |
| `cb_size`, `cb_copy` | Read report JSON, binary map data or UTF-8 error bytes. Copy in chunks by byte offset if desired. Check the returned length. |
| `cb_release` | Release a terminal handle exactly once. A running job retains its result slot. |

Rust callers can use `citybake_native::read_city(bytes)` to obtain a header
and decoded rows. Points are absolute integers in header units. Sidecar IDs
and sources are separate. The same function decodes tiles during a city join.
`Args` implements `clap::Parser`. `run(&args, &cancel)` is synchronous for
native hosts that already own a worker pool.

## Implementation and operating limits

Rust hands batches to the same Parquet library as the Python reference through
the Arrow C Data Interface. The build compiles the small adapter in
`native/arrow_bridge.cpp`. Its input buffers are shared with Rust. The final
file is copied into a Rust-owned buffer before the native writer is released.
The map writer records CRCs over the stored groups, with statistics on each page.
Source tables use dictionary encoding. Both engines write `citybake` into
distributable files. Native run reports identify the backend as `citybake-native`.

Run `.venv/Scripts/python.exe native/tests/byte_parity.py <reference> <native>`
to check relative paths and distributable hashes. The paired benchmark plan
also applies this check. Use `tools/compare_bakes.py` for the separate full
comparison including diagnostic fields. See the [byte comparison and timings](reports/native-byte-parity.md).

The native reader projects only required Parquet columns and skips raw row
groups outside the chunk's bounding box. It verifies manifest SHA-256 values.
The projection follows the Python scalar arithmetic and operation order.
GEOS handles polygon repair and union. Integer clipping protects shared edges.
A spatial index restricts deck crossing tests, and the road solver operates on
the network before cutting. The native lookup tables are checked against
the Python schema by `native/tests/reference_tables.py`.

One worker is the default. More workers can keep several chunks in memory.
Completed chunks are encoded immediately. The seam pass retains elevated line
pieces and updates metadata without re-encoding the data pages. Elevation
decoding retains up to 32 raster tiles per level and evicts the oldest first.
City join assembles decoded rows in memory. Terrain join allocates five bytes
per point for the rectangular raster, limited to 100 million points. This
excludes input buffers and Parquet encoding. A full-file load retains the file until release and
the managed copy requires additional memory. For streaming, load individual
tiles and release them promptly.

Writes stage beside their destination. Cancellation is cooperative, including
while waiting for HTTP headers and bodies, during retry waits and between
chunks, batches and terrain rows. A pending HTTP operation checks cancellation
at 50 ms intervals. This interval does not bound total job shutdown time.
Panel stop returns the latest state. Poll the run until it reaches a terminal
state. SQL, filesystem operations and a final publication already in progress
can finish after a cancellation request. Each area publishes separately. A failed file move
triggers rollback. A multi-file replacement is not crash-atomic. Avoid
concurrent writes to the same set from other processes. Load a newly baked set
after its write completes.

See [measurements and verification](reports/native-workflows.md) for the exercised
configurations, comparison commands and platform limits.

## Interactive world API

The native server advertises `world_size_m` from `world.toml` and supported
edges in `world_edges`. POST a JSON
`box` of west, south, east and north in degrees to `/api/world/grid`, optionally
with `baked_dir`, `unit_m` and `size_m`. A distant view returns `zoom: true`
to switch to overview editing. Each returned cell includes its strip, column and row in `id`,
four corners, file presence and verified city coverage. The check reads the
set, tile identity, stored groups and source table. The viewer clips the
footprint to the owning longitude strip.

POST `world` (an array of distinct tile triples) and `size_m` to `/api/runs`
with optional settings, preset, command options and output path as for area
runs. A replacement requires `replace: true`. The worker fetches one bounding
region per selection, then publishes one city tile per step. The step's
`tile` identifies it in the log and history. Each step has its own snapshot
and report. A repeated selection shares the raw cache. Choose force to fetch
fresh input. This local path retains raw inputs and supports up to 128 tiles
within about 110 km. The panel switches to regional execution for larger jobs.

For regional jobs add `mask`, `omit` and `replace: true`. The mask is 129,600
bytes encoded as standard Base64. Each bit denotes one 0.25° geographic cell,
least significant bit first, 1,440 columns west to east, 720 rows south to
north, starting at (−180, −90). `world` adds exact tiles and `omit` subtracts
them. Each list accepts up to 20,000 distinct addresses. The worker groups
cells by longitude strip and four-degree band. It expands just one band
at a time and splits it by the world planner's download budget. Temporary
raw pieces are removed after publication. Progress records contain the
current `block`, `phase`, `active` tiles, `finished` and total `bands`, tile
count `done` and a `published` example per completed strip. Stop via the
usual run endpoint. Repeating the request checks the release and output
settings against existing files and skips matching work. Set `again: true`
to force a rebake. Selecting a new release can invalidate prior tiles.

Default output is `data/baked/grid` for the configured edge and
`data/baked/world-<size_m>m/grid` for other edges. Incompatible output
folders are rejected. Desktop paths are relative to `runtime`. Both
world paths bake city data. Point workflows retain terrain and joins.

The native static server lists directories under the configured data folder
for the viewer to discover sets and tiles. Listings skip hidden dot names and
symlinks. File URLs stay subject to the same path and loopback checks.
