# WorldMaps for Windows x64

Extract the complete directory into a writable location. Keep all DLLs
beside the executable. The viewer is local and the package includes no map
data. A first download can transfer gigabytes.

## Use the panel

From PowerShell in the extracted folder run `.\citybake-rs.exe serve`.
Visit [the local map](http://127.0.0.1:8000/viewer/index.html). Select an
area, review the estimate and start the desired steps. Use Ctrl+C to close
the server when all jobs have finished.

## Run a city and elevation job

```powershell
.\citybake-rs.exe fetch kamikochi
.\citybake-rs.exe inspect kamikochi
.\citybake-rs.exe bake kamikochi --ids
.\citybake-rs.exe fetch-terrain kamikochi
.\citybake-rs.exe bake-terrain kamikochi
.\citybake-rs.exe join kamikochi
.\citybake-rs.exe stats data/baked/kamikochi.city.parquet
```

See `areas` and the TOML files for settings. Run `fetch-basemap` for
the global overview. Use `--help` for the CLI options. Inspect
`data/baked/kamikochi/set.json` and retain the data notices when
distributing maps.

## Plan a region

```powershell
.\citybake-rs.exe world plan valley --box "137.63,36.25,137.65,36.27"
.\citybake-rs.exe world run valley --pieces 1
.\citybake-rs.exe world run valley
```

Review `data/world/plans/valley/plan.json` before running. Omitting the
selection requests the configured world coverage. Completed tiles that match
the release and settings are reused.

## Publish a game map

Run one of these commands after baking the complete selection. Keep the
individual city tiles and their source and optional field files.

```powershell
.\citybake-rs.exe publish releases alps-01 --area kamikochi
.\citybake-rs.exe publish releases valley-01 --plan valley
```

For an area, use the same `--settings` and `--areas-dir` as the bake.
A plan uses the saved settings under `<data-dir>/world/plans`. Use
`--baked-dir` to select a custom source. The publisher checks the staged
tiles, internal borders, sources and credits, then renames the complete
directory into place. Use a new ID on each run. Distribute the whole
directory, including `manifest.json` and `NOTICE.txt`. Keep older IDs in
place while clients still use them.

## Integrate the plugin

Copy all eight DLLs into `Assets/Plugins/x86_64` and include `CityBake.cs` in
the game. Keep the included versions of Arrow and Parquet together. The
writer uses their native APIs without a Python interpreter. Deploy settings and areas into a writable application directory.
Pass absolute paths for files and data. Use `WorldMaps.CityBake.FetchAsync`,
`BakeAsync`, `LoadAsync`, `WorldAsync` and `PublishAsync` with a cancellation token.
`CommandAsync` accepts a command name followed by the token and arguments.
`RunAsync` accepts the token and complete argument list and returns bytes.
Load one tile at a time to limit managed memory. The C ABI is documented in
`citybake.h`. Cancel and await outstanding jobs before unloading the DLL.
The plugin targets Windows x64. Validate it in your Unity player build.
