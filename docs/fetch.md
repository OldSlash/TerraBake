# Fetch and inspection

`citybake fetch` (`citybake_cli.fetch.fetch`) takes the ten Overture types the bake reads
(`citybake_cli.overture.TYPES`: building, building part, segment, connector, water, place,
land, land cover, land use, infrastructure) from one release, over each area's region, into
`data/raw/<area>/<release>/` with a manifest. How a bake later reads a chunk's rows from
these files is in [bake.md](bake.md).

- **The region** (`fetch_region`). The fetch takes the area's tiles by `[tiles]` of the bake
  settings (`--bake-settings`, default `bake.toml`; the unit from its `[format]`): in point
  mode the tiles of the anchor that meet the outline, in grid mode those of each strip it
  reaches, or for an area given as `tiles` exactly the tiles it lists. The rectangle of those tiles (per strip in grid mode) is widened on every side by
  the margin, `[tiles] margin_m` or `--margin` for one fetch, and its edges are taken at
  points at most 100 m apart through the inverse of the tiles' system; the fetch takes the
  smallest box in degrees holding all those points. An edge straight in metres bends in
  degrees by about 1.4 cm per km at Tokyo, growing with the square of its length, so the
  box misses the region by well under a millimetre between the points (computed). With
  the shipped settings Tokyo's region is the square of 16 × 16 km around its anchor, and
  22 × 22 km with `--margin 6000`. Before the first request (the catalogue's included),
  the size warning is printed for every area.
- **Two steps per type.** First the remote read, with pyarrow (`read_type`), once per type
  for all areas of the run: the type's files are opened as one dataset, their footers read
  in parallel (32 threads, `FOOTER_THREADS`), and only the row groups whose `bbox`
  statistics overlap one of the run's region boxes (the boxes joined by `OR`, `box_filter`)
  are fetched, with every column. The scanner's batches go one by one into a local work
  file, `data/raw/.work-<release>/<type>.parquet` (`pyarrow.parquet.ParquetWriter`, zstd),
  so that a type is never held in memory whole; the work file keeps the GeoParquet entry of
  the schema without the source file's bounding box (`work_schema`), so that DuckDB reads
  the geometry as its GEOMETRY type. The peak of Arrow's allocator during the read is
  recorded through a proxy memory pool (`measuring_pool`). Then DuckDB runs the type's SQL
  file (`sql/fetch_<type>.sql`) over that work file once per area: the box filter on all
  four sides of `bbox`, the geometry as plain WKB (`ST_AsWKB`, in DuckDB's core; no spatial
  extension), a JSON text copy of each nested column the bake reads, the rows ordered by
  place and then id, written with `COPY` in row groups of 16 384 rows (`ROW_GROUP_ROWS`),
  zstd. The work file is removed after the type. DuckDB sorts beyond memory in its spill
  folder.
- **Bounded memory.** A type of a large area does not fit in memory: central Bangkok's
  raw files take 414 MB in Arrow memory for 100 km² (measured on this machine with
  `Table.nbytes`; buildings 146 MB, places 140 MB), so the types of an area of
  100 × 100 km could need up to about 46 GB at that density (an estimate), against 31.4 GB
  on the machine. The streamed read holds only what the scanner reads ahead: batches of
  16 384 rows, 4 of them ahead in each file and up to 4 files at a time (`SCAN_BATCH_ROWS`,
  `SCAN_READAHEAD_BATCHES` in `fetch.py`), whatever the area. With pyarrow's defaults
  (131 072 rows a batch, 16 ahead) the peak still grew with the type: on a synthetic type
  of 400 000 rows in row groups of 2 048 (74 MB in Arrow memory) it was 48 to 63 MB, against
  14 to 15 MB with the settings above, and 14 MB for 100 000 rows as for 400 000 (measured
  on this machine, five reads each). Their effect on the time of a read from the bucket is
  not measured; the fetch of the areas records it.
- **Order by place.** `sql/place_key.sql` defines `place_key(bbox)` as DuckDB macros, run
  once per connection (`connect`): the Morton code of the box centre on a fixed grid of
  2²⁴ × 2²⁴ cells over the whole world (a cell is about 2.4 m of longitude at the equator
  and 1.2 m of latitude). The column ⌊(x + 180) · 2²⁴ / 360⌋ and the row
  ⌊(y + 90) · 2²⁴ / 180⌋, each kept within 0 to 2²⁴ − 1, have their bits interleaved, the
  column's in the even places and the row's in the odd places, spread with integer shifts
  and masks in five steps (16, 8, 4, 2, 1). The grid does not depend on the fetch, so two
  fetches order the rows they share alike. Ordering two million synthetic rows by the key
  took 0.46 s against 0.29 s by id alone (measured on this machine with DuckDB 2.0.1).
- **Row groups of 16 384 rows, in Morton order.** Tokyo's 224 624 buildings in 100 km² put
  about 7 km² of dense city in one group (computed). No copy of the 100 × 100 km Bangkok
  fetch in Morton or Hilbert order at 16 384, 8 192 or 4 096 rows a group let a bake read
  its chunks faster (the fetch's files 34.5 s, the copies 42 to 150 s; measured on this
  machine), though the smallest groups decode 2.6 times fewer rows, because every group
  read costs a call and a filter.
- **An existing fetch must cover the region** (`covers`). An area already fetched from the
  current release is skipped when the `box` of its manifest holds the new region's box;
  otherwise the fetch stops before reading any data (after the catalogue, which names the
  release), naming the area and saying to run it with `--force`, since a raw folder is never
  overwritten silently. A smaller margin than the fetched one is covered.
- **Why pyarrow for the remote read.** Over the network DuckDB fetches the deeply nested
  columns of segments in many small requests. Measured on Kamikōchi's six row groups of
  segments: 413 s with DuckDB, 138 s with its `prefetch_all_parquet_files` setting, 21 s
  with pyarrow; DuckDB reads the same rows from a local file in well under a second.
  pyarrow also skips row groups under an `OR` of the boxes (segments: 57 of 16 384 row
  groups for the five areas), which DuckDB does not (water: 4352 of 4352 row groups read
  under `OR`). So pyarrow reads the bucket, and DuckDB writes each area's file from the
  local work file.
- **One release per run**, the catalogue's `latest` (`citybake_cli.overture.latest_release`,
  from `https://stac.overturemaps.org/catalog.json`), recorded in every manifest.
- **Anonymous access.** pyarrow's S3 filesystem with `anonymous=True` and region
  `us-west-2`: no credentials are looked up or sent. `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` are also removed from the process.
  DuckDB's spill files go to `data/duckdb/tmp/` and its extension folder is
  `data/duckdb/extensions/`, so the tool writes nothing outside the project.
- **Bytes read** are the compressed size of the row groups fetched plus the file footers,
  from the files' own metadata; the stored plan (`plans/<type>.txt`) lists, per file, the
  row groups fetched and the total.
- **No partial result.** Each area is written into `data/raw/<area>/.<release>.partial/`
  and renamed to `<release>/` when every type and the manifest are written; on any error
  every partial folder of the run and the work folder are removed. An existing release
  folder is kept unless `--force` is given (see the cover rule above). The native fetch
  uses the same partial name and holds `data/raw/<area>/.<release>.lock` while it writes;
  a second fetch of the area stops naming the release folder, and a partial folder left by
  a killed fetch is removed before the next one stages. Its shared scan and DuckDB's spill
  files go into `.work/` inside the first area's partial folder and are removed before the
  folder is renamed.
- **Retries** (`citybake_cli.retries`), in two layers. The S3 client retries each request
  up to `client_attempts` times (10). When the read of a type still fails with a network
  error, the read of that type runs again after a pause (`pauses_s`: 10, 30, 90 s; the last
  pause repeats), up to `type_retries` times (3); the types already written stay. Two
  layers, because a network drop can outlast the client's own attempts, and retrying each
  request ourselves would duplicate the client and reach into pyarrow's threads. The
  catalogue read is retried the same way, up to `catalog_retries` times (3), with a timeout
  of `catalog_s` (60 s); `s3_connect_s` and `s3_request_s` set the S3 client's timeouts (0:
  the client's own). The native baker has no client limit of its own, so with 0 it connects
  within 30 s and waits at most 120 s for the next data of a response, per read, so that a
  long download whose data keeps arriving is not cut; a positive `s3_request_s` is also its
  limit on that wait. A request that passes a limit is a failed attempt, retried and
  recorded like any other. A network error (`is_network_error`) is an `OSError` whose text holds a
  transient AWS error name (`NETWORK_CONNECTION`, `REQUEST_TIMEOUT`, `SLOW_DOWN`,
  `SERVICE_UNAVAILABLE`, `THROTTLING`, `INTERNAL_FAILURE`; pyarrow gives no error code) or
  says "timed out" or "Connection reset", a `URLError`, `TimeoutError` or `ConnectionError`,
  or an HTTP 429, 500, 502, 503 or 504; anything else stops the fetch at once.
  `with_retries` logs every retry, and the manifest lists the retries of the run
  (`run.retries`: type, attempt, error, pause) and the settings used (`settings`). These
  settings are in `fetch.toml`, apart from `bake.toml`, because `bake.toml` goes into every
  city file's header and network settings do not belong in map files.
- `--source` points the fetch at a local folder of the bucket's layout
  (`<release>/theme=<theme>/type=<type>/*`); the tests use it with small synthetic
  releases.

## Inspection

Counts are SQL over the fetched files (`citybake_cli/sql/inspect.sql`, one named query
per topic). Vertex counts, holes, geometry types, water and green areas, and overlaps are
computed with Shapely in the area's projection, the bake's own (the transverse Mercator
of the box's centre, long edges densified), clipped to the box in degrees first. The
range-measure check takes up to 2000 segments with inner connectors and compares each
connector's stated position `at` with the fraction of geodesic length (`geographiclib`,
the reference), of planar length in degrees, and of length in the area's projection.
