# Native map workflow on Windows

The Windows x64 crate produces `terrabake.exe`, `terrabake_native.dll` and the
`terrabake_native` Rust library. All three run the same Rust workflows for downloads,
inspection, world plans, city and terrain baking, joins, reading and serving
the local panel. The browser
uses the JavaScript viewer of `viewer/` with its own reader.

For the Windows desktop archive, extract the entire folder and follow
[START.md](../native/START.md). Double-click `TerraBake.exe`. The Rust launcher
resolves the private runtime relative to the executable. Tao creates a native
window. Wry uses the installed WebView2 Runtime and a profile under
`runtime/data/webview`. Requests on the virtual `https://terrabake.localhost`
origin go directly to the Rust panel in process. Normal launch opens no TCP
listener or external browser. Closing the window cancels work and releases
the queue. A missing runtime, busy library or startup timeout is reported to
the caller. Run `TerraBake.exe --self-test` with redirected output for the
hidden UI check. Only `TerraBake.exe serve --port 0` or another explicit
serve command starts the loopback service and prints a local URL.

For the CLI and plugin distribution, unzip the entire folder to a writable location.
Open PowerShell there and run `.\terrabake.exe serve`. Visit
[the viewer](http://127.0.0.1:8000/viewer/index.html) and open the panel.
Keep the DLLs next to the executable. No Node, Rust installation or
package manager is needed on that machine.

## Build and package

Use Rust stable for x86_64-pc-windows-msvc,
Visual Studio C++ build tools, the Windows SDK and PowerShell: the environment and packaging
scripts run on Windows PowerShell 5.1 and on PowerShell 7.5 or later. Run from the
repository root. A first Cargo build needs access to the locked crates.

```powershell
./tools/get-native-deps.ps1
. ./tools/native-env.ps1
cargo build --workspace --locked --release
cargo test --workspace --locked --release
cargo fmt --all --check
cargo clippy --workspace --locked --release --all-targets -- -D warnings
./tools/package-native.ps1
```

The workspace holds the baker and `devkit/`, the developer kit: the generator of every
synthetic input of the tests, the bake cases and the developer program `terrabake-dev`, which
the package does not hold. The reader (`reader/`) and the desktop client (`client/`) keep
their own lock files. The reader builds into its own folder; the client builds into `target/`
and writes `target/release/terrabake_native.dll` again, so build the workspace again after it
before staging the baker's package.

To produce the separate desktop ZIP after the release build, stay in the same session, on
either PowerShell named above. The client's crates must be in Cargo's local cache, since its
lock file is separate from the workspace's: fetch them once for the Windows target with the
`cargo fetch` line below, which changes no locked version and needs network access. Acquire
the base map once, or pass another complete Natural Earth folder to the packaging script
with `-Basemap`.

```powershell
cargo fetch --manifest-path client/Cargo.toml --locked --target x86_64-pc-windows-msvc
./target/release/terrabake.exe fetch-basemap
cargo build --manifest-path client/Cargo.toml --target-dir target --locked --release
rustc --edition=2024 -O -C target-feature=+crt-static client/launcher.rs -o target/release/launcher.exe
./tools/package-desktop.ps1
```

The script creates a runnable folder next to
`releases/desktop/TerraBake-Windows-x64.zip`, with the launcher in it as `TerraBake.exe`. Use
`-Archive` to choose a new output filename. Two names that differ in case alone are one name
on Windows, so the launcher is not built as `TerraBake.exe` beside the baker's
`terrabake.exe`, and its archive lies in a folder of its own. The client and the launcher
carry the C runtime, so the package holds no Microsoft runtime file. It keeps the required
DLLs, settings, viewer, attribution and notices and omits the plugin, CLI and developer
files. It checks the map hashes and bundles both scales as gzip streams with the source
manifest under `runtime/licenses`. The viewer decompresses them locally.

### The release archives

A release is four ZIP archives and their digests in `releases/`:
`terrabake-Windows-x64.zip` (the baker), `terrabake-reader-Windows-x64.zip` (the reader
alone), `terrabake-glb-Windows-x64.zip` (the GLB export) and `desktop/TerraBake-Windows-x64.zip`
(the desktop client), with `SHA256SUMS.txt`. The
desktop script refuses a folder or archive that exists, and `tools/package-native.ps1` copies
into its folder whatever that folder holds, so start from a `releases/` without these names,
after the client's `cargo fetch` and the base map above. Build the desktop client before the
workspace, since its build writes
`target/release/terrabake_native.dll` again, then stage each package in a fresh
`powershell.exe`:

```powershell
. ./tools/native-env.ps1
cargo build --manifest-path client/Cargo.toml --target-dir target --locked --release
rustc --edition=2024 -O -C target-feature=+crt-static client/launcher.rs -o target/release/launcher.exe
cargo build --workspace --locked --release
cargo build --locked --release --manifest-path reader/Cargo.toml
cargo build --locked --release --manifest-path glb/Cargo.toml
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\package-native.ps1 -Output releases/terrabake-Windows-x64
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\package-native.ps1 -Reader -Output releases/terrabake-reader-Windows-x64
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\package-native.ps1 -Glb -Output releases/terrabake-glb-Windows-x64
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\package-desktop.ps1
```

The desktop script packs its own archive. Pack the other three folders the way it does, with
forward slashes in the entry names: Windows PowerShell 5.1 runs on .NET Framework, whose
`ZipFile` writes backslashes unless its `UseBackslash` switch is off, and the switch is read
once per process, so each folder is packed in a fresh process:

```powershell
foreach ($name in "terrabake-Windows-x64", "terrabake-reader-Windows-x64", "terrabake-glb-Windows-x64") {
    powershell.exe -NoProfile -Command {
        param($folder)
        [AppContext]::SetSwitch("Switch.System.IO.Compression.ZipFile.UseBackslash", $false)
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::CreateFromDirectory($folder, "$folder.zip",
            [IO.Compression.CompressionLevel]::Optimal, $true)
    } -args (Resolve-Path "releases/$name").Path
}
```

Then write the digests, one line `<sha256>  <archive>` per archive, in lower case, with
`\n` line ends:

```powershell
$sums = foreach ($zip in "terrabake-Windows-x64.zip", "terrabake-reader-Windows-x64.zip", "terrabake-glb-Windows-x64.zip", "desktop/TerraBake-Windows-x64.zip") {
    "{0}  {1}" -f (Get-FileHash -Algorithm SHA256 -LiteralPath "releases/$zip").Hash.ToLowerInvariant(), $zip
}
[IO.File]::WriteAllText("$PWD/releases/SHA256SUMS.txt", ($sums -join "`n") + "`n")
```

Each archive unpacks into a folder of its own name; [the offline preview
guide](interim-release.md) says what each holds and which file to read first.

The downloader fetches DuckDB 2.0.1 from DuckDB's release and verifies its SHA-256
digests; the extracted library is in `.tools/duckdb`. The geometry runs on the crates
`geo` 0.33.1 and `i_overlay` 4.5.2 (the version `geo` uses), and the Parquet writer on the
crate `parquet`, compiled into the program and the DLL. `.cargo/config.toml` links the C
runtime statically (`+crt-static`) into every Rust program and DLL of the build.
The lock file selects `idna_adapter` 1.0.0. Windows converts international
host names with `IdnToAscii` before URL parsing. The package step checks
runtime crates against the project's licence list. Build tools and their
notice files also appear in the inventory. Four crates publish no licence file
(`geo`, `i_overlay`, `i_key_sort`, `rstar`); the staging script takes `geo`'s from
`geo-types` of the same repository, `i_key_sort`'s MIT text from `i_float` of the same
author, and the Apache-2.0 text, one of the two licences they offer, for `i_overlay` and
`rstar`. The licence texts of the third-party code compiled into `duckdb.dll` are fetched by
`tools/get-native-deps.ps1` from DuckDB's source at tag `v2.0.1`, each checked by SHA-256,
and staged into `licenses/duckdb/`, one folder per component; `licences.toml` names them.

The same crate also builds for a browser, as two WebAssembly modules, with
`tools/get-browser-deps.ps1` and `tools/build-browser.ps1` ([browser-bake.md](browser-bake.md)).
Nothing of it is needed for the builds above, and what serves only the modules is chosen by their
target and not compiled into them.

The environment script puts Cargo, MSVC (with `dumpbin`) and the native libraries on the
session path. It changes no global environment variables. The staging script uses Cargo's
local cache.
Keep both DLLs together: `terrabake_native.dll` and `duckdb.dll` in `dist/terrabake`. The
program and the DLL load no other library but Windows'; no separately installed runtime is
needed. The package includes the C header,
managed wrapper, licences, notice files, area definitions, static viewer and default
settings. It contains no map data. Preserve the notices and review redistribution terms
before shipping a game.

## Bake and read

In the repository, choose a fresh output folder to keep the sets of `data/baked/` apart.
In the unpacked distribution use `$exe = ".\terrabake.exe"` instead. A first
fetch can transfer gigabytes. A local directory in the release layout also
works with `--source DIR --release VERSION`.

```powershell
$exe = ".\dist\terrabake\terrabake.exe"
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
remote anchors. The terrain bake treats ground anchors this way: in a strip, an anchor its fetch does not cover takes its four points from the
strip's terrain tile that holds them, or is written as not baked (source −1)
and counted in the report (`anchor_cells_without_terrain`); as its last step it
brings other areas' terrain tiles of the strip up to date, rewriting their
headers only (`tiles_brought_up_to_date`). A city bake in a strip answers the
strip's terrain tiles beside the city tiles it wrote, and the terrain join
samples from the fetch the anchors no tile holds. A terrain level stops the
bake for a tile the fetch did not ask for only where the fetch asks the whole
region: every GSI level and Mapterhorn's finest zoom; a coarser Mapterhorn zoom
counts such a tile as no data. Beside an absent Mapterhorn tile the fetch also
stores the coarser tiles under the stored tiles that touch it. The terrain bake
goes through the tiles in the bake's chunks and stops, with its whole message and
no area name before it, naming `terrabake` where it tells the user what to run, for
an area without city
tiles or a joined city file, a strip whose terrain tiles have another provider,
fetch date, spacing, height unit, settings or tool, and a tile the fetch did not
ask for, named as the first in (x, y) order that the chunk's points still
without a height read. A latitude past 85.0511° is
clipped. A spacing finer than the data gives warning lines on
standard error and its `finer_than_data` report entries. Of the strip's other
terrain tiles the bake reads the footer alone, and the whole tile only when it
writes the tile's header again.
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
  needing graph nodes and the Overture identifiers of the features. To include the optional
  eleventh layer, enable the types in `[infrastructure]`. A comma-separated
  `--layers` restricts the bake. Identifiers and dataset lists are side files.
- The city, terrain and join reports of two bakes of the same inputs and
  settings are equal but for the run's own figures (times, memory, and the workers with the
  time and peak estimated for them), the fields `terrabake-dev compare` leaves out. The figures count whole features once, by the chunk that first
  writes them (a building, a point or an infrastructure feature by every chunk
  that writes it), the labels of every raw row read, the height figures and,
  with `graph = true`, the road graph figures of each chunk's network, and the
  elevation tiles each sampling decodes. `--trace-memory` adds the working set
  peak under `memory`. Windows counters include the host in a game.
- `load <path>` writes binary Parquet to stdout. It checks the map version,
  coordinate system, extent, block grid, required column types, group ranges
  and checksums, and decodes a city file whole with the checks of the
  reader (below). It accepts empty city tiles. Use `dump` to print
  geometry or terrain samples.
- `join` verifies the layer and per-layer index of every source and ID,
  checks the tool version and compares point tiles with their set descriptor.
  A cut end left at the area's border keeps the anchor its tile's `cut_anchors`
  gives it, so an anchor in another area's tile of the
  strip stays in the joined file. Of a line's pieces at the same distance, the
  one that goes on from the row at a cut comes first. A grid area whose strip
  lacks a terrain tile of its outline has its city joined alone, whatever the
  grid's `set.json` says. With `[output] join`, a `format.block_m` that is not
  a whole number of tile edges stops the settings when they are read.
  Bake damaged tiles again from their fetch before retrying a join.

## Downloads, planning and the panel

`fetch` resolves the catalogue and lists S3 objects anonymously. It reads
footer statistics in parallel, then streams compressed groups that can
intersect the requested areas into a temporary Parquet file. Multiple areas
share this scan. Native DuckDB applies the embedded project SQL to produce the
ten sorted tables. Each completed area gets its plans and checksums. A fetch
can reuse a covering release after verifying the area, release, required tables
and SHA-256 checksums. An incomplete cache fails in place. Use `--force`
to fetch a replacement. Configure
timeouts and retry budgets in `fetch.toml`. Every request has a connect limit
and a limit on the wait for the next data of a response: `s3_connect_s` and
`s3_request_s`, or 30 s and 120 s where they are 0. The wait limit is per read,
so a long download is not cut while its data keeps arriving. A request that
passes a limit is a failed attempt, retried and listed in the manifest's
retries. Terrain uses GSI in Japan and
Mapterhorn elsewhere with the providers and resolutions in `terrain.toml`.

```powershell
& $exe fetch-basemap
& $exe fetch-towns
& $exe world plan valley --box "137.63,36.25,137.65,36.27"
& $exe world run valley --pieces 1 --keep-raw
& $exe world run valley
& $exe serve --bind 127.0.0.1 --port 8000
```

Review the plan in `data/world/plans/valley/plan.json` before running.
Use `--country`, `--cells`, `--tiles` and `--skip-tiles` to select work.
Omitting selection requests the configured world coverage. The native
footer index has its own JSON cache. A piece whose marker in
`data/world/plans/<name>/done/` names the plan's release is skipped without
reading its tiles. In the other pieces, resuming validates the tiles against
the recorded release, grid and settings. It verifies each stored group CRC
and checks each source table before skipping a tile or cleaning up raw files.
Incomplete tiles are baked again. `& $exe world run valley --recheck` checks
marked pieces too and removes the marker of one holding a tile that is not
done. Use `--again` to force a new bake. A regional panel run keeps each band's
plan and markers in `data/world/regions/<region-…>/`, named after the band's
tiles, source, output folder and settings, so the same request made again skips
the marked pieces and counts them as done in its progress.
The panel serves local assets, data, settings and job history under the
working directory. It runs one queued workflow at a time in process.
It requires a loopback address and validates browser origins and file paths.

## Unity and the C ABI

Copy the staged DLLs together into the Unity project's `Assets/Plugins/x86_64`
and the wrapper [Baker.cs](../native/unity/Baker.cs) into an assembly
that supports Tasks. Target Windows x64. Use absolute file paths, including
settings. A scene can await the following inside an async method with
`root` pointing to a writable folder holding the settings, areas and fetches.

```csharp
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using TerraBake;

public static class MapJobs
{
    public static async Task<byte[]> BakeAndRead(string root, CancellationToken stop)
    {
        var output = Path.Combine(root, "native");
        await Baker.FetchAsync(stop, "kamikochi",
            "--areas-dir", Path.Combine(root, "areas"),
            "--bake-settings", Path.Combine(root, "bake.toml"),
            "--settings", Path.Combine(root, "fetch.toml"),
            "--data-dir", Path.Combine(root, "data"));
        await Baker.BakeAsync(stop, "bake", "kamikochi",
            "--areas-dir", Path.Combine(root, "areas"),
            "--settings", Path.Combine(root, "bake.toml"),
            "--data-dir", Path.Combine(root, "data"),
            "--baked-dir", output, "--ids");
        return await Baker.LoadAsync(
            Path.Combine(output, "kamikochi", "tiles", "0_0.city.parquet"), stop);
    }
}
```

Use `FetchTerrainAsync(token, area, ...)` to acquire elevation and
`WorldAsync(token, "plan", name, ...)` or `WorldAsync(token, "run", name, ...)`
for world jobs. `CommandAsync(command, token, ...)` returns text for any
command that emits JSON or a dump. `RunAsync(token, command, ...)` returns
the raw bytes. `BakeAsync` takes the command as the first of its arguments,
as `RunAsync` does, and returns the report as text. Keep input paths and settings under application control.

The wrapper polls on a Task, copies the result off the Unity thread, propagates
native failures as exceptions and releases terminal jobs. Pass the returned
bytes to a Parquet map reader. Avoid synchronously waiting in a frame. Cancel
outstanding requests and await them before unloading the plugin or reloading
the scripting domain.

The public contract is [terrabake.h](../native/terrabake.h). Check that
`tb_abi_version()` returns 1. Submit the command and arguments as UTF-8 strings
separated by zero bytes, without the executable name or shell quoting. Input
is copied during `tb_start`. A zero handle indicates unavailable capacity,
an invalid input buffer or a request over 1 MiB. A DLL instance admits four
concurrent jobs, one writer at a time, and up to 32 unreleased handles. A writer
is a command that writes map files or fetches: `bake`, `bake-terrain`, `join`,
`fetch`, `fetch-terrain`, `fetch-basemap`, `fetch-towns`, `world` and `publish`, and any request
whose first string is not a command name. `load`, `dump`, `stats`, `inspect` and
`serve` write nothing and start beside a running writer, within the four jobs;
a second writer is refused with a zero handle while the first runs.

| Operation | Caller responsibility |
|---|---|
| `tb_poll` | 0 means running, 1 ready, 2 failed, 3 cancelled and −1 unknown handle. |
| `tb_cancel` | Request cancellation. Continue polling until the job reaches a terminal state. |
| `tb_size`, `tb_copy` | Read report JSON, binary map data or UTF-8 error bytes. Copy in chunks by byte offset if desired. Check the returned length. |
| `tb_release` | Release a terminal handle exactly once. A running job retains its result slot. |

Rust callers can use `terrabake_native::read_city(bytes)` to obtain a header
and decoded rows. Points are absolute integers in header units. Sidecar IDs
and sources are separate. The same function decodes tiles during a city join.

The city reader of the native crate and of the [reader package](../reader/README.md)
refuses every city file that breaks the format, with the format's message and the
row group where the fault lies: the
header (a tile's `tile`, a joined file's `tile_grid`, the shapes of
`cut_anchors` and `anchorless_rows`), the order of the row groups, part
roles, a first vertex away from the feature's origin, the line piece and
road graph columns, node numbers, spans and heights, and the anchor fields
against the segment layer. `read_city`, `load`, `dump` and `stats` decode
the whole file. A selective read checks the header and the layers it
returns. Rows of a layer code the reader does not know are skipped by a
typed read and named `layer<code>` by `dump` and `stats`; a layer is read
without the columns it does not need. A game reads a tile's cut anchors,
its rows without a ground anchor and its header with `MapLayers.Header`,
which leaves the rest of the result as it was:

```csharp
MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments | MapLayers.Header, token);
```

`tile.CutAnchors` holds three integers per cut end off the ground, in the
order of the segment rows; [prepared game maps](game-map-data.md#read-tiles-in-a-game)
shows how a game pairs them with the rows.
The reader reads a city file whose `line_key` or `piece_start_dm` column is
stored as signed integers of the same width (the same bits), and a file holding a row group of 0 rows. A pinned snapshot compares
the numbers of a tile's header with those of its manifest by value, so a tile
edge written `1000` in one and `1000.0` in the other agrees.

When the scripting domain that holds `MapReader.cs` is unloaded (leaving play
mode, a script reload), the adapter refuses new reads, cancels every read it
has pending, waits until each has ended and releases it, so the reader never
calls into the unloaded domain. A game needs no call for it; reads awaited
across the reload end with the domain, and the new domain starts its own.
`Args` implements `clap::Parser`. `run(&args, &cancel)` is synchronous for
native hosts that already own a worker pool.

## Implementation and operating limits

The baker writes Parquet with the `parquet` crate's `ArrowWriter` into memory
(`native/arrow_writer.rs`). A map file's writer closes one row group per batch and
hands back the file's bytes so far, over which the encoder records each group's
range and CRC-32; it writes ZSTD at the set level, PLAIN values without a
dictionary, statistics per column chunk, no page index and no page checksums.
Source tables use dictionary encoding, ZSTD at the crate's default level and row
groups of 1 048 576 rows. The baker writes `terrabake` into
distributable files; run reports identify the tool as `terrabake-native`.

`terrabake-dev compare <folder A> <folder B>` compares two baked folders: every
file by SHA-256 and the reports as JSON, the run's own figures left out. See the
[byte comparison and timings](reports/native-byte-parity.md).

The native reader projects only required Parquet columns and skips raw row
groups outside the chunk's read box. The read box is the box in degrees of the
border of the chunk's tiles, for segments widened by `tiles.margin_m`, then by
10 m for every type, with the border taken at points at
most 100 m apart, as the fetch takes its region. The box of the rectangle's four
corners would end short of its edge on the side of the pole: by about 20 m for
a chunk 32 km wide at 45° N, more than the 10 m margin (computed). The check
that the fetch covers the tiles and margin uses the same box. A header's `box`
stays the box of the four corners. The reader verifies manifest SHA-256 values.
The projection uses the project's own arithmetic in a fixed operation order.
Polygon repair, union and difference run on `geo` and `i_overlay` (`native/planar.rs`),
in integers on the unit grid where the tiles cut. Integer clipping protects shared edges.
A spatial index restricts deck crossing tests, and the road solver operates on
the network before cutting. Two edges cross where `geo`'s `line_intersection` puts their
meeting point; where a deck edge and a lower edge lie along one line, the crossing is the
end of their shared stretch that comes first along the deck; parallel edges apart do not
cross. Segments follow these rules: `[heights]` asks more than 0 only of the grades and
`reach_m` (so `low_bridge_m = 0` bakes); a line counts as light for the height
rules when its deck is thinner than `deck_thickness_m`; a segment whose
geometry is not one line is dropped, and so is a rule whose `between` is not a
pair of numbers; a segment is a link where its subclass is not given and any
road flag entry lists `is_link`; the distance of an added knee or hump is
rounded to six decimals before its vertex is placed. The bake cases `light`,
`lowbridge`, `parts`, `stretch`, `links`, `hump` and `loop` bake each of them, and `levels`
a tram in a street, a viaduct and a railway on a bank with only a level.
The other layers follow these rules: of a crossing's
`crossing:markings`, `crossing` and `crossing_ref`, the first with a value
decides, an unlisted value included (`crossing:markings` maps exact values, a
`zebra:`, `ladder:` or `lines:` value to its family, anything else to "other";
an unlisted `crossing` is "unknown"); a row whose first source entry names no
dataset has no first dataset; the distance a piece of a water line or wall
starts at counts the parts the bake drops before it; a building is never
repaired, whatever `min_area_m2`, and a building part that simplification
splits is left out of the simplified form (the building falls back to its
unsimplified form only when nothing is left); a simplified building or infrastructure
area left invalid keeps the loops that turn the way its shell mostly turns, as a buffer
of zero distance keeps them, so that a building whose outline crosses itself keeps one
loop. The bake cases `markings`,
`firstset`, `pieces`, `bowtie` and `split` bake each of them. An area's outline
in grid mode is cut at each strip's meridians before points are added along its
edges; the test `outline_across_strips` counts the tiles listed for an outline
1 000 km long across three strips. A tile counts when the
interior of the outline's part rounded to units meets the interior of its square
(DE-9IM `T********`), so a part that rounds to a line inside a tile counts it
(the case `outline-line`): in integers, a tile counts when an edge of the part enters the
open square or the square's centre lies inside the part by parity, which needs no repair
of a part rounding has collapsed. A ring that crosses each meridian at most twice is cut
edge by edge, its points kept as they are; any other outline is cut by an overlay. A strip whose part holds no tile is left out
(`outline-sliver`: a tip that crosses a meridian by 1e-7°
and rounds to a point on a tile edge). An outline that meets no tile stops the
bake with the message `area <name>: its outline meets no tile`
(`point_without_tile`). The reader stops, naming the raw file and the column, when a
column it reads has an Arrow type it does not read (`large_text`). The settings in a
file's header are built field by field: a key the bake does not read is not written, and the
infrastructure types appear once each, in the order of the type table.
Before cutting, a coordinate at or beyond 2^29 units from the system's origin
stops the bake, and no tile is written. The class
codes have one table, `native/classes.json`.

A bake keeps one chunk in memory, whatever its workers: these, `[run] workers` of `bake.toml`, 8
as shipped, or `--workers`, share the work inside the chunk ([bake.md](bake.md)), and a chunk is
encoded before the next one is read. The seam pass retains elevated line
pieces and updates metadata without re-encoding the data pages. Elevation
decoding retains up to 32 raster tiles per level, in one store for all workers of a terrain bake, and
evicts the oldest first.
City join assembles decoded rows in memory. Terrain join reads every tile's
header first (its sources and anchors), then builds the joined raster one row
of blocks at a time from the tiles that touch it, five bytes per point of that
row, and encodes its blocks before the next; the joined file has no limit on
its points. Joined 10 001 by 10 001 points from two tiles at opposite corners,
with blocks of 2 000 m and points 5 m apart, the native join peaked at 61 MiB
of working set in 7.8 s (this machine). A full-file load retains the file until release and
the managed copy requires additional memory. For streaming, load individual
tiles and release them promptly.

Writes stage beside their destination under a name fixed by what they stage,
`.<name>.partial`, while the process holds an exclusive lock on `.<name>.lock` in
the same folder: a fetch `data/raw/<area>/.<release>.partial`, a terrain fetch
`data/raw/<area>/terrain/.<date>.partial`, a city bake `.<area>.partial`, a terrain
bake `.<area>.terrain.partial` and a join `.<area>.join.partial` in the output
folder, a publication `<root>/.<dataset>.partial`, a world plan
`data/world/plans/.<plan>.partial`, the base map
`data/basemap/.<source>-<version>.partial`, the towns `data/towns/.<source>.partial`, a panel run `data/runs/.<run>.partial`
and an inspection's DuckDB work folder `data/duckdb/.<area>.partial`. A world run's step areas go into
`data/world/.<plan>.run.partial`, under `data/world/run.lock` as well. The
operating system drops a lock when its process ends, however it ends. Before
staging, a leftover folder of the same name is removed, since holding the lock
proves no live process owns it; only a fetch opens it and takes over the types a
broken fetch had finished ([fetch.md](fetch.md)). A destination that a stopped replacement had
moved to `.<name>.old` is put back first. A second process that finds the lock
held stops with `another process is writing <destination>`. The folder and the
lock file are removed when the work ends; a fetch that breaks leaves the folder
with its finished types, if it has any. Files of the shared footer cache and
the world folder's outline and footer downloads are written as
`.<file>.partial` and renamed. Cancellation is cooperative, including
while waiting for HTTP headers and bodies, during retry waits and between
chunks, batches and terrain rows. A pending HTTP operation checks cancellation
at 50 ms intervals. This interval does not bound total job shutdown time.
Panel stop returns the latest state. Poll the run until it reaches a terminal
state. SQL, filesystem operations and a final publication already in progress
can finish after a cancellation request. Each area publishes separately. A failed file move
triggers rollback. A multi-file replacement is not crash-atomic. Avoid
concurrent writes to the same set from other processes. Load a newly baked set
after its write completes.

`native/tests/verification.test.mjs` bakes and publishes at each verification
depth, damages stored files and checks that a failed publication leaves no
`.stage-`, `.<dataset>.partial` or `.<dataset>.lock` entry in the root.
`native/tests/observations.test.mjs` bakes and publishes each optional field
alone and all four together, and compares what the browser reader and the
reader crate's `extras_dump` example read. Both build their fixture themselves
with `terrabake-dev fixture-demo <folder>` (a synthetic release and a demo area,
in a temporary folder of their own). Run them from the repository root, with
the program in `TERRABAKE_EXE` (default `target/release/terrabake.exe`), the
developer program in `TERRABAKE_DEV` (default `target/release/terrabake-dev.exe`;
both need the environment script for their libraries, or the package's DLLs
beside them) and, for the second, the reader crate's examples built
(`cargo build --release --examples --manifest-path reader/Cargo.toml`):

```powershell
$env:TERRABAKE_EXE = "dist/terrabake/terrabake.exe"
node --test native/tests/verification.test.mjs native/tests/observations.test.mjs
```

See [measurements and verification](reports/native-workflows.md) for the exercised
configurations, comparison commands and platform limits.

## Tests and the developer program

`cargo test --workspace --locked --release` runs every test of the baker and of `devkit/`,
and `cargo test --locked --release --manifest-path reader/Cargo.toml` those of the reader
crate, from the repository root. Their inputs are generated by
`devkit/`: synthetic Overture releases written in metres from an anchor, elevation tiles
(GSI PNG, Terrarium lossless WebP, a PMTiles coverage index), area and settings files and a
synthetic Natural Earth outline. The tests:

- `fixtures`: `terrabake-dev fixtures <folder>` writes the golden and damaged city and
  terrain files, the reader's fixtures and the viewer's `testdata/viewer/settings.json`;
  the test finds them equal to the committed ones, byte for byte. The dumps beside the
  golden files and `testdata/anchors/` are written by hand.
- `bake_cases`: each case of `devkit/src/cases.rs` is baked (and joined) with one worker from
  its generated input and its files compared with `testdata/expected/<case>.json`, the SHA-256
  of every file and the reports without the run's own figures; then baked again with four
  workers to the same files. A changed byte, a file more or less fails the test naming the
  case and the path. An intended change is recorded again with `TERRABAKE_RECORD=1` and
  shows as a diff of `testdata/expected/`; `TERRABAKE_CASE=<name>[,<name>]` runs some cases.
  A terrain fetch of a case is dated 2099-01-02 so that its outputs do not change with the
  day. Every case also checks every polygon its city files hold: each ring of three points
  or more with an area, each polygon (a shell with its holes) valid.
- `geometry`: what the baker relies on of `i_overlay` and `geo`, probed on small shapes:
  the fill rules, coordinates near 2^29 units, collinear and touching edges, `Relate`,
  `Covers`, `Buffer` and `Simplify`.
- the unit tests of `native/ordered`: the order of the fetched rows that the browser build
  makes in Rust against DuckDB's, on synthetic files of the ten types.
- the unit tests of `native/network/levels`: what a level without a bridge flag comes to on
  made-up lines, the heights and the metres of the report.
- `names`: no former name of the project in a tracked file.
- `stops`, `network`, `process`, `runs`, `numbers`, `conformance`, `tools`, `expected`:
  refusals with their whole messages, fetches against a local HTTP server, runs killed while
  they write, the C ABI and the reader's jobs, world resume, publication, the panel, the
  projection and the terrain spacing, the two readers' dumps under Node (`node` on the
  path), the developer tools. A test that needs fetched data (`data/raw/kamikochi`) prints
  what it lacks and passes without it.

`terrabake-dev` writes the inputs (`fixtures`, `fixture-demo`, `release`,
`elevation-tiles`, `outline`, `case <name> <folder>` for a case's inputs and steps), runs
the baker in its own process (`native <arguments>`), and holds the developer tools:
`seams <grid folder> [--json <path>]`, `compare <folder A> <folder B>`, `views` and
`mask <Natural Earth folder>`.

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
usual run endpoint. Repeating the request skips the pieces its bands marked
done and checks the release and output settings of the others' files against
the files already in the output folder, skipping matching work. Set `again: true` to force a
rebake. Selecting a new release can invalidate prior tiles.

Default output is `data/baked/grid` for the configured edge and
`data/baked/world-<size_m>m/grid` for other edges, and for the configured one
too where `data/baked/grid` was baked with another edge. An incompatible output
folder that is named in the request is rejected. Desktop paths are relative to `runtime`. Both
world paths bake city data. Point workflows retain terrain and joins.

The native static server lists directories under the configured data folder
for the viewer to discover sets and tiles. Listings skip hidden dot names and
symlinks. File URLs stay subject to the same path and loopback checks.
