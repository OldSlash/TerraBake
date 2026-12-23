# Standalone Windows x64 city reader

From the repository root, use a Rust MSVC toolchain with the Windows SDK and Visual C++ build tools. The reader manifest has no native writer build script.

```powershell
cargo build --release --locked --manifest-path reader/Cargo.toml
./tools/package-native.ps1 -Reader
```

The reader builds into its own folder, `reader/target/`, where the packaging script takes it from. Built into the root `target/`, its copies of the shared crates stop the next build of the native crate there.

Copy the resulting dist/reader package to the host. Keep the notices with the package. Baking, and decoding a whole file with every check, take the terrabake package. The reader needs no data services, DuckDB or other DLLs.

The C interface uses caller-owned input spans and job-owned immutable results. On success use tbr_size and tbr_copy before tbr_release. Failure data is UTF-8. Cancellation is cooperative. Wait for every job before unloading. The four leading little-endian doubles give unit in metres, longitude and latitude of origin, then projection scale. Seven arrays follow. Each has a signed 32-bit element count and that many 32-bit integers. They hold verified group indices, features, parts (role and first point), interleaved XY, four-value spans, graph (vertex and node) pairs and heights. Each feature has 21 entries in this order.

```
layer kind block heightDm minHeightDm heightSource hasParts marking startCut endCut
hasLine keyLow keyHigh pieceStartDm class subclass oneWay firstPart firstSpan firstNode firstHeight
```

Offsets count records, except heights which count values. Use the next record or the end of the array to delimit each slice. Keys, key halves and distances are unsigned. A final field mask describes optional data. Selected reads validate the whole directory and only the payloads requested.

## What the reader refuses

The reader refuses a city file that breaks the format, with the format's message for the fault, naming the row group (`row group 3 (layer segments, block 0): …`) where the fault lies in one. It checks the header (coordinate system, extent, block grid, a tile's `tile` and a joined file's `tile_grid`, the shapes of `cut_anchors` and `anchorless_rows`), the order of the row groups (layers ascending, never the same layer and block twice in a row), and in every row it decodes the part sizes and roles (rings in every layer, lines and points in infrastructure, one kind of geometry per row), the first vertex at the feature's origin, the line piece columns (all four or none, a key and a distance null together), the road graph's columns (both or neither, nodes inside the feature and ascending, numbers first appearing as 0, 1, 2), spans and heights. When the segment layer is read, `cut_anchors` must hold one anchor per cut end off the ground and `anchorless_rows` must name segment rows with one cut end. A selective read checks the header and the layers it returns. Rows of a layer code the reader does not know are skipped, and a layer is read without the columns it does not need.

## Header facts

Set bit 31 of the layer mask (`TBR_HEADER_FACTS`, `MapLayers.Header`) to receive the header facts after the result, after the optional field section. Without the bit the result holds no header facts and ends with the optional field section; `tbr_abi_version` returns 1 either way. The reader refuses a layer mask holding a bit it does not know (`invalid layer mask`). The block holds three fields, each led by a little-endian signed 32-bit count:

```
cutAnchorCount, cutAnchors[cutAnchorCount]          (signed 32-bit integers)
anchorlessRowCount, anchorlessRows[anchorlessRowCount]
headerLength, header[headerLength]                  (UTF-8 JSON bytes)
```

`cutAnchors` holds three integers per cut end off the ground of the segment layer (a cut code 1 or 2 at a vertex whose height is not 0), in file order of the rows, a row's start before its end: the distance in centimetres along the line from the cut point to the nearest ground anchor at or beyond the cut, then that anchor's x and y less the cut point's, in units; −1, 0, 0 when the line holds no anchor beyond. A game slopes a deck that leaves the tile towards that anchor instead of down to the ground at the border. `anchorlessRows` lists the segment rows, counted from 0 in the layer, whose line holds no ground anchor but its own ends, such as a tunnel all the way: a game takes the row's own ends as its anchors. Both counts are 0 when the header holds no such field. The header is the file's header as stored: a tile's `tile`, the `release`, and the `license` and `attribution` from which the file's credit is built.

## Completion from C and Unity

Native callers poll with `tbr_start` and `tbr_poll`. To receive an event instead, use `tbr_start_notify` with a C function pointer and a caller-owned token. A rejected start returns zero without a callback. An accepted job calls the function once with the token and status (ready 1, failed 2, cancelled 3). Prepare the token before submission because the worker may finish before the start function returns.

Signal the consumer and return from the callback. Read the result using the returned job handle and call `tbr_release` on another thread. Release joins the worker. Keep the callback and token alive until release returns. Cancellation requests do not end this lifetime.

For Unity on Windows x64, copy `terrabake_reader.dll` into `Assets/Plugins/x86_64` and the matching `MapReader.cs` into a runtime scripts folder. Enable the plugin for the Windows x64 Editor and player. The adapter imports the C functions directly, `tbr_start_notify` among them, so `MapReader.cs` needs the `terrabake_reader.dll` of the same package.

Call from an async method on the Unity main thread. Pass a local file path or an array of file bytes.

```csharp
using TerraBake;

// Inside an async method, with a CancellationToken named token
MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments, token);
// Access Unity objects here, after awaiting on the Unity context.
```

The examples above read any city file they are given: a tile of a baked set, a joined city file or a file of a published snapshot.

The static reverse P/Invoke callback only signals completion. The adapter copies and decodes the data on the task scheduler and releases the native handle before returning the managed tile. Avoid synchronous waits on the Unity main thread.

At a domain reload (leaving play mode, a script reload) nothing is to be called: when the domain that holds `MapReader.cs` is unloaded, the adapter refuses new reads, cancels every read it has pending, waits until each has ended and releases it, so the reader never calls into the unloaded domain. The new domain starts its own reads. A component that stops earlier cancels and awaits its own reads:

```csharp
// Inside an async method; stop is the component's CancellationTokenSource
Task<MapTile> pending = MapReader.ReadAsync(path, MapLayers.All, stop.Token);
stop.Cancel();
try { await pending; } catch (OperationCanceledException) { }
```

Every job of this DLL reads, so a read never waits for a bake of the baker's DLL. In the baker's DLL, `load`, `dump`, `stats`, `inspect` and `serve` run beside a bake; a second writer is refused.

The reader reads `line_key` and `piece_start_dm` columns stored as signed integers of the same width (the same bits) and a file holding a row group of 0 rows. A pinned snapshot compares the numbers of a tile's header with those of its manifest by value: `1000` and `1000.0` agree.

## Optional companions and snapshots

```csharp
var region = MapReader.Pin(localSnapshots, "alps-01");
var tile = await region.ReadAsync(null, 0, 0, MapLayers.Segments,
    MapFields.StreetNames | MapFields.Places, token);
if (tile.StreetNames != null)
    foreach (var name in tile.StreetNames) { /* name may be null */ }
```

Use a strip number in place of null for a world grid. Pin reads a small local manifest and checks compatibility before returning a handle bound to that directory. Retain the previous directory for rollback. Loose files use `MapReader.ReadAsync(cityPath, layers, extraPath, fields, token)` or the corresponding byte-array overload. Pass `MapLayers.None` to load just extra fields. Street names align with segment rows. Roof shapes, facade materials and nullable floor counts align with building rows. Place positions are absolute integer XY in the tile's coordinate system. Preserve each place's source identifiers and the published credits.

The native field bits 0 through 4 denote street names, places, roof shape, facade material and floors. A trailing zero mask terminates a base-only result. A nonzero available mask is followed by the loaded mask and one array per loaded bit, in bit order. Array counts and UTF-8 byte lengths are little-endian signed 32-bit integers. A negative length of -1 denotes missing text. Names, roofs and materials are text arrays. Floor counts are signed 32-bit integers with -1 for unknown. Each point packs ID text, signed 32-bit X and Y, category and primary name text, then a counted array of dataset, licence and record ID text triples. A loaded zero-length array is distinct from a disabled field.

In Rust use `snapshot::pin`, `read_file` or `read_memory` and `extras::file` or `extras::memory` with the returned header. For plain reads omit the companion entirely.
