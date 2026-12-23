# Fetch and inspection

`terrabake fetch` (`native/acquire.rs`) takes the seven Overture types the bake reads
(building, segment, water, land, land cover, land use, infrastructure) and, on request,
three more (place, connector, building part) from one release, over each area's region, into
`data/raw/<area>/<release>/` with a manifest. How a bake later reads a chunk's rows from
these files is in [bake.md](bake.md).

- **The types by need** (`wanted`). `place` is fetched when the bake settings given to the
  fetch (`--bake-settings`, default `bake.toml`) turn `places` or `operating_status` of
  `[extras]` on, since only these two fields read it. `[types] extra` of `fetch.toml` names
  any of `building_part`, `connector` and `place` to fetch besides; only the inspection reads
  the first two. Another name stops the fetch before any request. A bake with one of the two
  fields on, over a fetch without `place`, stops before it reads a row and says to fetch
  again with `--force`.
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
- **Two steps per type.** First the remote read (`scan` of `native/acquire.rs`), once per
  type for all areas of the run: the type's files are listed, the release catalogue's boxes
  leave out the files that lie outside every region (below), the footers of the others are
  read, 12 at a time in parallel (and kept in a footer cache shared by every fetch), and only
  the row groups whose `bbox` statistics overlap one of the run's region boxes are fetched,
  each as one byte range of its compressed columns. The ranges are read up to 8 or 32 MiB at
  a time and appended unchanged, in release order, to a local work file of the type with the
  schema and key-value metadata of the type's first file, so that no nested column is decoded
  and a type is never held in memory whole. Then DuckDB runs the type's SQL file
  (`resources/sql/fetch_<type>.sql`; `Statements` of `native/db.rs`) over that work file once per area: the box filter on all
  four sides of `bbox`, the geometry as plain WKB (`ST_AsWKB`, in DuckDB's core; no spatial
  extension), a JSON text copy of each nested column the bake reads, the rows ordered by
  place and then id, written with `COPY` in row groups of 16 384 rows (`ROW_GROUP_SIZE` of
  the `COPY` in `native/db.rs`), zstd. The browser build does this second step in Rust
  ([browser-bake.md](browser-bake.md)). The work file is removed after the type. DuckDB sorts beyond memory in its spill
  folder.
- **Files left out by the catalogue's boxes** (`file_boxes`). The footers of a whole release
  take much more than those of the files an area needs: 872.8 MB in 961 files for the ten
  types of release 2026-12-16.0. The release catalogue holds one collection per type,
  `<release>/<theme>/<type>/collection.json` beside the file `--catalog` names, on the web or
  in a folder; the ten take about 210 KB. Its `extent.spatial.bbox` holds the box of the
  whole type and then one box per file, in the order of its `item` links, which end in the
  file's number (`00206/00206.json` for `part-00206-…`); a type of one file has the first box
  only. The footer of a file whose box, widened by 0.001° on every side, meets no region is
  not read. The widening is five times the largest difference found between a box and its
  footer over that release's 961 files (footers of four land cover files reach ±180.0002°,
  where the catalogue stops at ±180°; the other 957 are equal). The first listed file is
  always read: it gives the work file its schema and metadata, also for a type without a row
  in the region.
- **Every footer read when the boxes cannot be trusted.** The boxes choose only when the
  collection has one box per listed file and names every listed file's number once, and when
  the row groups of every footer that is read lie inside their file's widened box; the check
  comes before a row group is chosen, and one footer outside its box makes the fetch read
  the type's other footers too. A missing collection, another layout or a network error after
  the catalogue's retries has the same result, and none of them stops the fetch. The raw
  files hold the same rows in the same order either way. The check cannot see a wrong box of
  a file that was left out while the boxes of the files read are right. A local `--source`
  folder uses no catalogue, since its footers cost no download. The type's plan and its
  `source_files` in the manifest give the files listed, read and left out and, when every
  footer was read without the boxes choosing, the reason.
- **Bounded memory.** A type of a large area does not fit in memory: central Bangkok's
  raw files take 414 MB in Arrow memory for 100 km² (measured on this machine; buildings
  146 MB, places 140 MB), so the types of an area of 100 × 100 km could need up to about
  46 GB at that density (an estimate), against 31.4 GB on the machine. The read holds only
  the compressed ranges in flight, at most 32 MiB or one larger row group, whatever the
  area, and of the type's footers the boxes of all row groups and the entries of those that
  meet a region.
- **The limits** are in `[download]` of `fetch.toml`: `footers_at_a_time` (12),
  `groups_at_a_time` (8), `batch_mib` (32), `sort_memory_mb` (384, the memory of DuckDB's
  sort), `sort_memory_retry_mb` (768, that of a second try when the first does not fit) and
  `region` (`us-west-2`). None of them changes a row or its order. More requests at a time do
  not make a fetch faster on this machine and its line: ranges of a building file read with
  4, 12 and 24 requests in flight gave 2.3, 2.1 to 2.9 and 2.0 to 2.3 MB/s.
- **Order by place.** `resources/sql/place_key.sql` defines `place_key(bbox)` as DuckDB macros, run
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
  overwritten silently. A smaller margin than the fetched one is covered. An existing fetch
  without a type this fetch wants stops it the same way, naming the type; one with more types
  is kept.
- **Why the remote read is the baker's own.** Over the network DuckDB fetches the deeply
  nested columns of segments in many small requests. Measured on Kamikōchi's six row groups
  of segments: 413 s with DuckDB, 138 s with its `prefetch_all_parquet_files` setting;
  DuckDB reads the same rows from a local file in well under a second. DuckDB also reads
  every row group under an `OR` of the boxes (water: 4352 of 4352 row groups), where the
  row group statistics leave out most (segments: 57 of 16 384 row groups for the five
  areas). So the baker reads the bucket by row group, and DuckDB writes each area's file
  from the local work file.
- **One release per run**, the catalogue's `latest` (`native/acquire.rs`,
  from `https://stac.overturemaps.org/catalog.json`), recorded in every manifest.
- **Anonymous access.** The bucket is read with plain HTTPS requests:
  no credentials are looked up or sent. DuckDB's spill files go to `data/duckdb/tmp/` and its extension folder is
  `data/duckdb/extensions/`, so the tool writes nothing outside the project.
- **Bytes read** are the compressed size of the row groups fetched plus the footers read,
  from the files' own metadata; the stored plan (`plans/<type>.txt`) lists the files, the
  footers read and left out, per file the row groups fetched, and the total.
- **No partial result.** Each area is written into `data/raw/<area>/.<release>.partial/`
  and renamed to `<release>/` when every type and the manifest are written. An existing release
  folder is kept unless `--force` is given (see the cover rule above). The fetch holds `data/raw/<area>/.<release>.lock` while it writes;
  a second fetch of the area stops naming the release folder. Its shared scan and DuckDB's spill
  files go into `.work/` inside the first area's partial folder and are removed before the
  folder is renamed.
- **The size before the download** (`sizes`). `terrabake fetch <area>... --size-only`, with the
  other flags of the fetch, prints as JSON the release and, per type and in all, the bytes and
  the row groups that a fetch with `--force` would ask for:
  `{"areas":[…],"release":"…","total":{"bytes":…,"row_groups":…},"types":{"building":{"bytes":…,"row_groups":…},…}}`.
  It runs the first step above (`scan`) as far as the choice of the row groups, for all areas
  at once as the fetch does, and stops there: no row group is asked for and nothing is written
  under `data/raw/`. The size is not free: the footers of the files near the areas are read,
  about 16 MB for a small area (19 footers, 16.2 MB, measured for 8 × 8 km around Lake Bled).
  They stay in the footer cache, so that the fetch after it reads none of them again. The
  bytes are those of the ranges, from the first column of a row group to its last; the repeated
  part of a request that fails comes on top. The elevation tiles of `fetch-terrain` are not
  counted.
- **A broken fetch is continued.** A type written whole stays in the partial folder when the
  fetch then fails, is cancelled or is killed. `.fetch/` in the partial folder records it:
  `fetch.json`, written first, says what the fetch is for (release, source, box, region, the
  SHA-256 of each wanted type's SQL file and the tool), and `<type>.json`, written after the
  type's file and its plan, holds the type's entry of the manifest (rows, size, SHA-256). Each
  record is written under a temporary name and renamed. After an error or a cancellation the
  unfinished type and `.work/` are removed (`tidy` of `native/acquire.rs`), and the error names
  the type that failed, the partial folder, its finished types and their size; with no type
  finished the folder is removed. The next fetch of the area opens the partial folder under
  the same lock (`resume`): when `fetch.json` is what it would write itself, it takes over every
  type whose file has the recorded SHA-256 and removes the rest; otherwise it removes
  everything. A type is then read for the areas of the run that still lack it, and the bucket is
  asked for nothing of a type that every area has. That changes neither the rows of an area
  nor their order, since its own SQL statement filters by its box and orders by place and id,
  and an id occurs once in a type (counted on the raw files of the five test areas, ten types
  each). The manifest names the types taken over (`run.taken_over`); its seconds and bytes are
  those of the last run alone. The records leave the folder before it is renamed.
- **What is not continued.** `--force` starts from nothing, and when it breaks over a complete
  fetch, which stays, its partial folder is removed. A fetch removes the partial folders of
  other releases in the area's folder, and its own release's when the release is already
  complete, unless another process holds their lock (`clear`). A type is never continued in
  its middle.
- **Retries** (`native/web.rs`), in two layers. Each ranged request is tried up to
  `client_attempts` times (10), 0.1 s apart. When it still fails with a network error, it
  runs again after a pause (`pauses_s`: 10, 30, 90 s; the last pause repeats), up to
  `type_retries` times (3); the types already written stay. Two layers, because a network
  drop can outlast the quick attempts. The catalogue read is retried the same way, up to
  `catalog_retries` times (3), with a timeout of `catalog_s` (60 s); `s3_connect_s` and
  `s3_request_s` set the S3 timeouts (0: the client's own). With 0 the baker connects
  within 30 s and waits at most 120 s for the next data of a response, per read, so that a
  long download whose data keeps arriving is not cut; a positive `s3_request_s` is also its
  limit on that wait. A request that passes a limit is a failed attempt, retried and
  recorded like any other. A network error is a failed connection, a timeout, a body cut
  off or a request the server closed, or an HTTP 429, 500, 502, 503 or 504; anything else
  stops the fetch at once. Every retry is logged, and the manifest lists the retries of the run
  (`run.retries`: type, attempt, error, pause) and the settings used (`settings`). These
  settings are in `fetch.toml`, apart from `bake.toml`, because `bake.toml` goes into every
  city file's header and network settings do not belong in map files.
- `--source` points the fetch at a local folder of the bucket's layout
  (`<release>/theme=<theme>/type=<type>/*`); the tests use it with small synthetic
  releases.

## Inspection

Counts are SQL over the fetched files (`resources/sql/inspect.sql`, one named query
per topic). A fetch without `building_part`, `connector` or `place` is inspected all the
same: `types_not_fetched` of the inspection names them, and their row counts, the queries
over building parts and place categories, their lines of the source counts and, without
`connector`, the range-measure check are left out, never given as 0. Vertex counts, holes, geometry types, water and green areas, and overlaps are
computed with the crates `geo` and `i_overlay` in the area's projection, the bake's own
(the transverse Mercator of the box's centre, long edges densified), clipped to the box in
degrees first; walls along moats are measured within a buffer of 5 m with round joins and
caps of 8 segments a quarter. The
range-measure check takes up to 2000 segments with inner connectors and compares each
connector's stated position `at` with the fraction of geodesic length (`geographiclib-rs`,
the measure the others are compared with), of planar length in degrees, and of length in the area's projection.
