# Standalone Windows x64 city reader

From the repository root, use a Rust MSVC toolchain with the Windows SDK and Visual C++ build tools. The reader manifest has no native writer build script.

```powershell
cargo build --release --locked --manifest-path reader/Cargo.toml --target-dir target
./tools/package-native.ps1 -Reader
```

Copy the resulting dist/reader package to the host. Keep the notices with the package. The full citybake distribution remains the choice for baking and whole-file verification. The reader needs no data services, Python, DuckDB, GEOS or Arrow C++ DLLs.

The C interface uses caller-owned input spans and job-owned immutable results. On success use wm_size and wm_copy before wm_release. Failure data is UTF-8. Cancellation is cooperative. Wait for every job before unloading. The four leading little-endian doubles give unit in metres, longitude and latitude of origin, then projection scale. Seven arrays follow. Each has a signed 32-bit element count and that many 32-bit integers. They hold verified group indices, features, parts (role and first point), interleaved XY, four-value spans, graph (vertex and node) pairs and heights. Each feature has 21 entries in this order.

```
layer kind block heightDm minHeightDm heightSource hasParts marking startCut endCut
hasLine keyLow keyHigh pieceStartDm class subclass oneWay firstPart firstSpan firstNode firstHeight
```

Offsets count records, except heights which count values. Use the next record or the end of the array to delimit each slice. Keys, key halves and distances are unsigned. A final field mask describes optional data. Selected reads validate the whole directory and only the payloads requested.

In a Unity async method pass a local path or a byte array. The result is independent of the native job lifetime. Always await pending jobs before unloading the DLL.

```csharp
MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments);
```

The managed example and ABI test are in native/tests. Run native/tests/reader_reference.py with target/reader-cases as the output path before running them.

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
