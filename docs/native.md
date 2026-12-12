# Native city and terrain bake

The Windows x64 crate produces `citybake-rs.exe`, `citybake_native.dll` and the
`citybake_native` Rust library. They share code for reading local fetches,
baking city and terrain tiles, joining sets and checking map files. Python
continues to supply network fetches, world scheduling, inspection, the web
panel and the reference bake. The browser viewer has its own independent reader.

## Build and package

Use the [pinned Python environment](../README.md#install-and-check) to supply
Shapely's GEOS 3.14.1 binaries. Use Rust stable for x86_64-pc-windows-msvc,
Visual Studio C++ build tools, the Windows SDK and PowerShell 7. Run from the
repository root. A first Cargo build needs access to the locked crates.

```powershell
. ./tools/native-env.ps1
cargo build --locked --release
cargo test --locked --release
cargo fmt --check
cargo clippy --locked --release --all-targets -- -D warnings
./tools/package-native.ps1
```

The environment script puts Cargo and MSVC on the session path, extracts the
GEOS C exports and generates the import library in `target/geos`. It changes
no global environment variables. The staging script uses Cargo's local cache.
Keep the plugin, both GEOS libraries and the versioned C++ runtime DLL from
`dist/citybake` together. The package includes the C header, managed wrapper,
licences, notice files and default settings. It contains no map data. Keep GEOS
replaceable, preserve the notices and review redistribution terms before
shipping a game. The staged program and plugin do not start Python.

## Bake and read

Run the following with the repository as the working directory. Choose a fresh
output folder to keep the Python reference and earlier sets separate.

```powershell
.\.venv\Scripts\citybake.exe fetch kamikochi
$exe = ".\dist\citybake\citybake-rs.exe"
& $exe bake kamikochi --baked-dir data/native --ids --workers 2
& $exe join kamikochi --baked-dir data/native
& $exe bake kamikochi --layers segments --baked-dir data/roads --trace-memory
```

For terrain, run `citybake fetch-terrain` for the same area, then
`citybake-rs bake-terrain kamikochi --baked-dir data/native`. Run `join`
again for the combined extent. Bake city first so elevation sampling can use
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
- A write returns a UTF-8 JSON array of reports in area order. Reports are
  compact. The city report includes row totals, tile bytes and elapsed time
  through encoding. `--trace-memory` adds Windows process peak working set in
  bytes at this point. This includes host memory in a game. Use the Python
  reports for detailed drop reasons, quality figures and phase diagnostics.
- `load <path>` writes binary Parquet to stdout. It checks the map envelope,
  version, row group ranges and checksums. It accepts city and terrain files.
  It does not print JSON or decode the whole file into managed objects.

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
decoding caches up to 32 raster tiles per level. City join assembles decoded
rows in memory, and terrain join allocates a rectangular raster with a limit
of 100 million points. A full-file load retains the file until release and
the managed copy requires additional memory. For streaming, load individual
tiles and release them promptly.

Writes stage beside their destination. Cancellation is cooperative, including
between chunks, batches and terrain rows. The final publish step can finish
after a late cancellation. Each area publishes separately. A failed file move
triggers rollback. A multi-file replacement is not crash-atomic. Avoid
concurrent writes to the same set from other processes. Load a newly baked set
after its write completes.

See [measurements and verification](reports/rust-bake.md) for the exercised
configurations, comparison commands and platform limits.
