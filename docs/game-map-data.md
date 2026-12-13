# Prepared game maps

Bake and publish on a Windows x64 host. The player only needs prepared tiles and the [reader package](../reader/README.md). Plain city files, loose tile directories and plain joins remain usable. No PMTiles archive, online service, settlement index, Unity scene or rendering dependency is required.

## Bake settings

The five Boolean keys in `[extras]` of [bake.toml](../bake.toml) can be saved independently with existing presets. Missing keys default to false. For example, a road and place game can use this section in a copy named `game.toml`.

```toml
[extras]
street_names = true
places = true
roof_shape = false
facade_material = false
num_floors = false
```

Enable fields before the bake. Use an existing Overture fetch containing the corresponding raw types. The Python and native bakers use the same options. In the extracted Windows baker package, use an area previously fetched under `data/raw`.

```powershell
.\citybake-rs.exe bake kamikochi --settings game.toml --baked-dir target/game
.\citybake-rs.exe publish target/releases alps-01 --area kamikochi --settings game.toml --baked-dir target/game
```

A city tile with at least one selected field gets a sibling `i_j.extras.parquet`. Keep the per-tile output when joining. A joined city has its own feature ordering and carries no extras. Leave `output.join` off or enable `output.keep_tiles`. Changing the requested fields of a world plan requires a bake with those settings. Completion checks inspect actual files even when a done marker exists. Base-only runs ignore stale extras and publication excludes them.

## Extra data contract

The Parquet metadata key `cityextras` holds version 1, the tile entry, units, coordinate system, release, ordered city row directory with checksums, field directory and applicable Places notices. A change to seam anchors alone does not change the binding. Each enabled field occupies one row group with a required binary payload containing a compact UTF-8 JSON array, compressed with Zstandard. The directory holds offset, compressed length, CRC-32, known and total rows, and a flag for a missing source column. This representation keeps field selection independent and uses a per-field decode. A single observation requires decoding its whole field. The current reader limits an uncompressed field to 128 MiB.

| Field | Bit | Payload |
|---|---:|---|
| street_names | 0 | Sorted distinct primary names and a second array of zero-based dictionary indices or null, one per segment row |
| places | 1 | Points sorted by ID, each holding ID, X, Y, category, primary name and an array of dataset, license and record ID triples |
| roof_shape | 2 | Observed nonempty strings or null, one per building row |
| facade_material | 3 | Observed nonempty strings or null, one per building row |
| num_floors | 4 | Positive integer observations or null, one per building row |

Ordinals refer to the final rows within that tile and layer. A split road repeats its name reference on each piece. No exported ID table is needed. Positions use absolute integer units and the same half-open ownership rule as other points. Taxonomy primary takes precedence over basic category. Missing names and categories are null. Places stay independent of overlapping buildings. Building heights and their inference never fill missing observations. Check `report.json` or the grid bake report under `extras` for the per-field counts and missing-column flag.

Python reads use `citymap.extras.read_extras(city.header, path, ["places"])`. JavaScript uses `readExtras(header, arrayBuffer, ["places"])` from `viewer/reader.js`. Both expose available fields, decoded values and coverage. Missing selected companions fail validation. An enabled empty group returns an empty array. The [native reader](../reader/README.md) also accepts memory buffers. Selective loads check the directory and every requested group. Use full checks before distribution.

## Publish and roll back

From the extracted native package, select an area as above or a completed plan. Use a new identifier for each publication. For example, given a plan named `coast` in `data/world`, run the following command.

```powershell
.\citybake-rs.exe publish target/releases coast-01 --plan coast --data-dir data
```

The Rust executable and `CityBake.PublishAsync` in the native baker run the entire publication locally without Python. The Python `tools.publish` command remains a reference implementation for comparison. Use `--baked-dir` to override the plan's baked folder. Staging copies only the selected city files, required source tables, requested companions and credits into a temporary sibling on the destination filesystem. Budget free space for another copy of the selection. Staged files undergo full validation, including internal same-strip borders. An exterior border remains open. A failure, Ctrl+C or an occupied identifier leaves earlier releases intact. The completed directory becomes visible by rename. The working `set.json` is unchanged.

The snapshot contains `manifest.json`, `NOTICE.txt` and either `tiles/` or a folder per strip. The manifest records dataset ID, release, common grid and units, required city format, optional fields, credits, settings and their SHA-256. Pin the ID with `MapReader.Pin`, Rust `snapshot::pin` or Python `tools.publish.pin`. Unsupported requirements fail during opening. Leave published directories read-only for clients. Publish a second ID, then select it for new sessions. Existing sessions stay on the first ID. For rollback, point the game at the previous ID. There is no in-place patching or mutable latest pointer.

Distribute the credit files with the data. The baker keeps source-specific dataset names, licences and record identifiers as supplied, including Places records outside the city credit list. Publication appends the Places credits from the selected tiles. Check the selected Overture release and each source's attribution and notice requirements before external distribution, including any missing licence fields. The generated source summary does not certify redistribution rights. See [data licensing](../DATA-LICENSE.md) and [measurements](reports/game-map-data.md).
