# Prepared game maps

Bake and publish on a Windows x64 host. The player only needs prepared tiles and the [reader package](../reader/README.md). Plain city files, loose tile directories and plain joins remain usable. No PMTiles archive, online service, settlement index, Unity scene or rendering dependency is required.

## Bake settings

The nine Boolean keys in `[extras]` of [bake.toml](../bake.toml) can be saved independently with existing presets. Missing keys default to false. Both bakers bake `street_names`, `places`, `roof_shape`, `facade_material` and `num_floors`. Only the native baker bakes `building_names`, `speed_limits`, `prohibited_transitions` and `operating_status` ([fields of the native baker](interim-release.md#choose-optional-fields)). The Python baker reads all nine keys, and a bake by it with one of those four on stops before it reads any data, naming the key and the native baker. For example, a road and place game can use this section in a copy named `game.toml`.

```toml
[extras]
street_names = true
places = true
roof_shape = false
facade_material = false
num_floors = false
```

Enable fields before the bake. Use an existing Overture fetch containing the corresponding raw types. In the extracted Windows baker package, use an area previously fetched under `data/raw`.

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
| building_names | 5 | Observed nonempty primary names or null, one per building row |
| speed_limits | 6 | An object holding the segment ID and its nonempty array of speed rule objects as Overture gives them (interval, maximum and minimum speed with unit, variable flag, conditions), or null, one per segment row |
| prohibited_transitions | 7 | An object holding the segment ID and its nonempty array of turn rule objects as Overture gives them, each with a nonempty sequence of segment and connector ID pairs, a final heading, an interval and conditions, or null, one per segment row |
| operating_status | 8 | An array of place ID, nonempty status and the place's dataset, license and record ID triples, or null, one per place in the order of `places`; with `places` present the ID and triples equal the place's |

Ordinals refer to the final rows within that tile and layer. A split road repeats its name reference on each piece. No exported ID table is needed. Positions use absolute integer units and the same half-open ownership rule as other points. Taxonomy primary takes precedence over basic category. Missing names and categories are null. Places stay independent of overlapping buildings. Building heights and their inference never fill missing observations. Check `report.json` or the grid bake report under `extras` for the per-field counts and missing-column flag.

Python reads use `citymap.extras.read_extras(city.header, path, ["places"])`. JavaScript uses `readExtras(header, arrayBuffer, ["places"])` from `viewer/reader.js`. Both expose available fields, decoded values and coverage. Missing selected companions fail validation. An enabled empty group returns an empty array. The [native reader](../reader/README.md) also accepts memory buffers. Selective loads check the directory and every requested group. Use full checks before distribution.

## Read tiles in a game

The [reader package](../reader/README.md) reads a city tile from a path or from bytes on a worker thread. It refuses a file that the format's reference reader refuses, with the reference's message and the row group where the fault lies: a damaged header (coordinate system, extent, block grid, a tile's `tile`, a joined file's `tile_grid`, the shapes of `cut_anchors` and `anchorless_rows`), row groups out of order, part roles a layer does not allow, a first vertex away from the feature's origin, incomplete line piece or road graph columns, node numbers, spans and heights, and anchor fields that do not match the segment layer. A selective read checks the header and the layers it returns. Rows of a layer code the reader does not know are skipped, and a layer without the columns it does not need is read. Before distribution check every file whole, for example with `citybake-rs load`, which decodes a city file entirely.

A deck or a raised road cut at a tile border keeps its height at the cut. To slope it across the border without loading the neighbouring tile, read the tile with `MapLayers.Header`. `CutAnchors` then holds three integers per cut end off the ground, in the order of the segment rows, a row's start before its end: the distance in centimetres along the line to its nearest ground anchor at or beyond the cut, and that anchor's x and y less the cut point's, in units. A distance of −1 means the line leaves the baked tiles off the ground or runs into a tunnel to its end. `AnchorlessRows` lists the segment rows whose line touches the ground only at its own ends, such as a tunnel all the way; take those ends as the row's anchors. `Header` is the file's header as JSON, with the `license` and `attribution` from which its credit is built. Without the flag the three are null and the reader's result is unchanged.

```csharp
// Inside an async method, with a CancellationToken named token
MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments | MapLayers.Header, token);
int next = 0;
for (int f = 0; f < tile.Features.Length; f++)
{
    MapFeature row = tile.Features[f];
    int first = row.FirstHeight;
    int last = f + 1 < tile.Features.Length ? tile.Features[f + 1].FirstHeight : tile.Heights.Length;
    if (row.Layer != 2 || first == last) continue; // no heights: every vertex is on the ground
    foreach (bool atEnd in new[] { false, true })
    {
        int cut = atEnd ? row.EndCut : row.StartCut;
        if (cut == 0 || tile.Heights[atEnd ? last - 1 : first] == 0) continue;
        int centimetres = tile.CutAnchors[next], dx = tile.CutAnchors[next + 1], dy = tile.CutAnchors[next + 2];
        next += 3;
        // -1 cm: no anchor; else the deck reaches the ground at the cut point + (dx, dy).
    }
}
```

Reads need no care at a domain reload: when the scripting domain that holds `MapReader.cs` is unloaded (leaving play mode, a script reload), the adapter refuses new reads, cancels every read it has pending, waits until each has ended and releases it; the new domain starts its own reads. A component that stops earlier cancels its own reads with their token and awaits them. While a bake runs in the baker's library, `load`, `dump`, `stats`, `inspect` and `serve` start beside it; a second bake, join, fetch, world job or publication is refused until it ends. A tile read through a pinned snapshot is checked against the manifest by the values of its numbers, so `1000` and `1000.0` agree.

## Publish and roll back

From the extracted native package, select an area as above or a completed plan. Use a new identifier for each publication. For example, given a plan named `coast` in `data/world`, run the following command.

```powershell
.\citybake-rs.exe publish target/releases coast-01 --plan coast --data-dir data
```

The Rust executable and `CityBake.PublishAsync` in the native baker run the entire publication locally without Python. The Python `tools.publish` command remains a reference implementation for comparison. Use `--baked-dir` to override the plan's baked folder. Staging copies only the selected city files, required source tables, requested companions and credits into a temporary sibling on the destination filesystem. Budget free space for another copy of the selection. Staged files undergo full validation, including internal same-strip borders. An exterior border remains open. A failure, Ctrl+C or an occupied identifier leaves earlier releases intact. The completed directory becomes visible by rename. The working `set.json` is unchanged.

The snapshot contains `manifest.json`, `NOTICE.txt` and either `tiles/` or a folder per strip. The manifest records dataset ID, release, common grid and units, required city format, optional fields, credits, settings and their SHA-256. Pin the ID with `MapReader.Pin`, Rust `snapshot::pin` or Python `tools.publish.pin`. Unsupported requirements fail during opening. Leave published directories read-only for clients. Publish a second ID, then select it for new sessions. Existing sessions stay on the first ID. For rollback, point the game at the previous ID. There is no in-place patching or mutable latest pointer.

Distribute the credit files with the data. The baker keeps source-specific dataset names, licences and record identifiers as supplied, including Places records outside the city credit list. Publication appends the Places credits from the selected tiles. Check the selected Overture release and each source's attribution and notice requirements before external distribution, including any missing licence fields. The generated source summary does not certify redistribution rights. See [data licensing](../DATA-LICENSE.md) and [measurements](reports/game-map-data.md).
