# terrabake for Windows x64

Extract the complete directory into a writable location. Keep both DLLs,
`terrabake_native.dll` and `duckdb.dll`, beside `terrabake.exe`; the program
loads no other library but Windows'. The viewer is local and the package
includes no map data. A first download can transfer gigabytes.

## Use the panel

From PowerShell in the extracted folder run `.\terrabake.exe serve`.
Visit [the local map](http://127.0.0.1:8000/viewer/index.html). Select an
area, review the estimate and start the desired steps. Use Ctrl+C to close
the server when all jobs have finished.

## Run a city and elevation job

```powershell
.\terrabake.exe fetch kamikochi
.\terrabake.exe inspect kamikochi
.\terrabake.exe bake kamikochi --ids
.\terrabake.exe fetch-terrain kamikochi
.\terrabake.exe bake-terrain kamikochi
.\terrabake.exe join kamikochi
.\terrabake.exe stats data/baked/kamikochi.city.parquet
```

See `areas` and the TOML files for settings. Run `fetch-basemap` for
the global overview and `fetch-towns` for the list in which `serve` finds a town by name. Use `--help` for the CLI options. Inspect
`data/baked/kamikochi/set.json` and retain the data notices when
distributing maps.

## Verification depth

`bake`, new bakes under `world run` and `publish` check the city files they
write or copy, each to the depth its own `--verify` gives:

- `full` (the default): every stored group's checksum, every row decoded,
  the seams between tiles and the optional fields checked.
- `fast`: every checksum, the rows of segments, water lines and walls, and
  the seams; no optional fields.
- `crc`: the stored checksums only.

Use `full` for maps you hand on. The lighter modes can miss an invalid value
whose checksum matches.

## Optional fields

Each key under `[extras]` in `bake.toml` writes one field into an
`.extras.parquet` file beside each city tile; all are `false` by default:
`street_names`, `places`, `roof_shape`, `facade_material`, `num_floors`,
`building_names`, `speed_limits`, `prohibited_transitions` and
`operating_status`. A joined city file holds none of them: with
`join = true` under `[output]`, set `keep_tiles = true` there too to keep the
tiles that carry them.

## Plan a region

```powershell
.\terrabake.exe world plan valley --box "137.63,36.25,137.65,36.27"
.\terrabake.exe world run valley --pieces 1
.\terrabake.exe world run valley
```

Review `data/world/plans/valley/plan.json` before running. Omitting the
selection requests the configured world coverage. Completed tiles that match
the release and settings are reused.

## Publish a game map

Run one of these commands after baking the complete selection. Keep the
individual city tiles and their source and optional field files.

```powershell
.\terrabake.exe publish releases alps-01 --area kamikochi
.\terrabake.exe publish releases valley-01 --plan valley
```

For an area, use the same `--settings` and `--areas-dir` as the bake.
A plan uses the saved settings under `<data-dir>/world/plans`. Use
`--baked-dir` to select a custom source. The publisher checks the staged
tiles, internal borders, sources and credits, then renames the complete
directory into place. Use a new ID on each run. Distribute the whole
directory, including `manifest.json` and `NOTICE.txt`. Keep older IDs in
place while clients still use them.

## Integrate the plugin

Copy both DLLs, `terrabake_native.dll` and `duckdb.dll`, into
`Assets/Plugins/x86_64` and include `Baker.cs` in the game. Deploy settings
and areas into a writable application directory.
Pass absolute paths for files and data. Use `TerraBake.Baker.FetchAsync`,
`BakeAsync`, `LoadAsync`, `WorldAsync` and `PublishAsync` with a cancellation token.
`CommandAsync` accepts a command name followed by the token and arguments.
`RunAsync` accepts the token and complete argument list and returns bytes.
Load one tile at a time to limit managed memory. The C ABI is documented in
`terrabake.h`. Cancel and await outstanding jobs before unloading the DLL.
The plugin targets Windows x64. Validate it in your Unity player build.
