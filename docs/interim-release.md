# TerraBake offline preview

TerraBake bakes Overture extracts into local datasets. The Windows x64 desktop app includes a Three.js example viewer. The baker package provides command-line and library access. The separate reader loads city layers without the desktop app or a rendering engine. This preview works with local files. It has no PMTiles streaming service.

## The archives

The preview is four ZIP archives. Each unpacks into a folder of its own name. They run on
Windows x64. The desktop client's archive and the baker's have names that differ in case
alone, which Windows takes for one: keep and unpack them in two folders.

| Archive | Holds | Read first |
| --- | --- | --- |
| `TerraBake-Windows-x64.zip` | The desktop client: `TerraBake.exe`, and in `runtime/` the client library, DuckDB, the viewer and the offline overview map. It also needs the Microsoft WebView2 Runtime. | `START.md` |
| `terrabake-Windows-x64.zip` | The baker: `terrabake.exe`, the library `terrabake_native.dll` with `terrabake.h` and the C# wrapper `Baker.cs`, DuckDB, the settings files, the test areas and the viewer | `USAGE.md` |
| `terrabake-reader-Windows-x64.zip` | The reader alone: `terrabake_reader.dll`, `terrabake_reader.h` and the C# wrapper `MapReader.cs`. It holds no baker and no DuckDB. | `README.md` |
| `terrabake-glb-Windows-x64.zip` | The GLB export: `terrabake-glb.exe`, the library `terrabake_glb.dll` with `terrabake_glb.h` and the C# wrapper `MapGlb.cs`. It holds no baker and no DuckDB. | `README.md` |

Each archive holds the licence (`LICENSE`), the data licence (`DATA-LICENSE.md`) and a
`licenses/` folder for the code it contains; the desktop client keeps them in `runtime/`. `SHA256SUMS.txt` beside the archives gives the
SHA-256 of each. Compare it with `Get-FileHash <archive>` before unpacking. "The release
archives" in [native.md](native.md#the-release-archives) gives the steps that make the four
archives and the digest file from the repository.

## Produce a snapshot

Use a copy of `bake.toml` called `local.toml`. Publication takes the individual tiles. A bake keeps them unless `join = true` is set in the `[output]` section; with it, set `keep_tiles = true` there as well (the key matters only with `join = true`). Joined files omit optional fields. Run these commands in the extracted baker folder with the source release available for the named area.

```powershell
.\terrabake.exe bake tokyo --settings local.toml
.\terrabake.exe publish snapshots tokyo-01 --area tokyo --settings local.toml
```

Fetch the area first with `.\terrabake.exe fetch tokyo` if its raw files are absent. Publish to a new ID each time. Transfer the entire ID directory including its manifest and NOTICE. Terrain is separate. Pin the new ID after copying it completely. Keep the previous directory until all readers have closed it.

Publication copies each file into a temporary directory, then verifies the copy using the same open file. The new files inherit destination permissions. The publisher processes up to four tiles at a time by default and combines the results in map order before exposing the complete snapshot. Use `publish --workers 1` to limit peak memory on large tiles. The range is 1 through 64. Worker count does not change verification depth. A bake takes the number of its workers from `--workers`, else from `[run] workers` of the bake settings, else 4, the last two at most the number of processors; `bake --workers 1` takes the least memory.

## Set the verification depth

`bake`, new bakes under `world run` and `publish` default independently to `--verify full`. Set the flag separately on each command. The desktop uses the default. The bake report records `verification` and elapsed seconds in `seconds.validate_output`. Validation reads staged tiles after anchor reconciliation, before installation.

| Mode | Read and CRC all stored city and extra groups | Decode city rows | Check internal seams | Decode optional payloads |
| --- | --- | --- | --- | --- |
| `full` | Yes | All | Yes | Yes |
| `fast` | Yes | Segments, water lines and walls | Yes | No |
| `crc` | Yes | None | No | No |

Use full verification for release builds. For quick local iterations append `--verify fast` to keep border checks or `--verify crc` to check stored bytes only for city and extra groups. Both lighter modes can miss invalid values with matching CRCs. They still check tile and companion identity, directories and source structure. Source tables lack equivalent group checksums and still require reading. Publication also copies files and verifies attribution by default.

On trusted local input only, `publish --skip-credit-check` skips detailed source and notice comparisons. It can allow incorrect credits. On the client, `MapReader.Pin(root, id, verifyTiles: false)` skips per-tile identity comparisons against the pinned snapshot. It can allow a swapped tile. Each switch leaves the other checks in place.

## Choose optional fields

In the desktop panel open **Advanced settings** and expand **[extras]**.
In the CLI set the matching keys in the `[extras]` section of
`local.toml`. Every field defaults to false and can be enabled independently.
Retain individual tiles. The joined city file contains no companion fields.

| Key | Data in final tile order | C# result |
| --- | --- | --- |
| `building_names` | Primary name per building | `BuildingNames` |
| `speed_limits` | Segment ID and speed rules with units, intervals and conditions | `SpeedLimitsJson` |
| `prohibited_transitions` | Segment ID and turn rules with connector and segment sequences | `ProhibitedTransitionsJson` |
| `operating_status` | Known status with place ID and sources, or null | `OperatingStatus` |

The other five keys, `street_names`, `places`, `roof_shape`,
`facade_material` and `num_floors`, switch the street names, places, roof
shapes, facade materials and floor counts. Each group can be read alone. A null
slot indicates an unknown value. A disabled group is absent. Place status
uses the same sorted ID order as Places, even when Places is disabled.
No status implies no conclusion about opening hours. The report lists
`known`, `total` and whether the source column was missing.

Road data keeps the reference frame of the whole Overture segment. A clipped
piece repeats its parent's rules, including any `between` interval. A
referenced segment can be outside the extract. These observations require
interpretation by the consumer before use for routing. Use the reader and the
wrapper of one package: a reader refuses a companion field it does not know.

## Verify a transfer

After unpacking the outer archive, pass one complete `*.city.parquet` byte buffer to `MapReader.VerifyCity(bytes)`, C `tbr_verify_city(data, length)` or Rust `terrabake_reader::verify_city(bytes)`. Leave internal Parquet compression intact. A successful check covers the city directory and stored group CRCs. It does not authenticate the source, verify the other files or compare a tile to the manifest. Use a trusted archive hash for distribution. The manifest settings hash covers settings only.

For immediate use, request the needed layers directly. A normal selective read already checks their CRCs. A separate full-file scan is useful when accepting every stored group into a cache. It costs an additional pass for layers you read again. The C wrapper copies the incoming buffer during the call.
