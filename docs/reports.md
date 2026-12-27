# Attribution, report, notice, errors

- **Attribution**: `resources/attribution.toml` mirrors Overture's attribution page
  (address and date read are in it), keyed by the dataset names found in `sources`, because
  the data's own licence fields do not give the credit wording and no credit line is typed
  by hand. The baker compiles it in (`CREDITS` of `native/model.rs`: credit, licence,
  address). Each tile's credit line (`credit` of `native/model.rs`) is Overture's
  credit with its release, "(release <id>)", then the credit of each dataset its own
  features' sources name, joined by "; ": the table's datasets in the table's order, then
  those it lacks sorted by name (`ordered`). The set's notice and the joined file's credit
  come from the side files. A dataset missing from the table does not stop the bake and
  none of its features is dropped, since the credit is what the licence or the provider
  gives and a missing table entry is no reason to bake nothing: it is credited by its name
  as the data gives it, "(through Overture Maps)", with the licence as Overture's page
  gives it (`dataset_credit` of `native/model.rs`), and the notice says the table has no
  entry for it. Terrain
  sources have their own table ([terrain.md](terrain.md)).
- **Report** (`report.json` of a point set, `data/baked/grid/<area>.report.json` of a grid
  run): per layer the raw features read, written and dropped by reason, `outside the tiles`
  among the reasons, counted once per raw feature by its 64-bit key however many chunks read
  it: written when any chunk wrote it or a piece of it, else its drop reason, else outside
  the tiles; they add up; and the rows the layer holds in the tiles (pieces of cut lines,
  merged polygons). The figures of a whole feature are taken from the first chunk in baking
  order that writes it, the figures of tile rows per tile (tiles do not overlap), and
  medians and percentiles over the whole set: buildings (height sources, data sources, class
  defaults used, groups, holes closed, vertices before and after simplification); segments
  (by kind and class, spans by kind, boundaries on a vertex and inserted, spans dropped,
  rules not used, where subclasses came from, vertices per segment, heights: segments with heights and one-way by
  class, grades by class, every ramp steeper than allowed listed once); polygon layers (rows
  read by type, subtype and class, inputs repaired, the area of the inputs, and in the tiles:
  pieces into the merge, polygons, holes, kinds left unmerged, polygons kept unsimplified or
  dropped, their area and perimeter, the tiles' area, and whether the areas are consistent:
  the polygons in the tiles cover no more than their inputs, give or take their perimeter
  times the tolerance, and no more than the tiles; for the green layer also the forest source
  and level and forest over park or grass); the tree, wall, land use, road point and
  terrain point figures (read by class, subtype or geometry type, written and dropped by reason, wall
  lengths by kind, the subtypes and classes of land use kind 0, crossings by marking and the
  `crossing:markings` values counted as other; the infrastructure layer's rows read by type
  and geometry, those left to other layers by rule, features written by type and geometry, those
  with a height, with several parts, and the classes that took their type's "other" code);
  sizes summed over the tiles (per layer and
  column, raw and stored, header bytes, bytes per building, building vertex, line vertex and
  km² of the tiles; the smallest, median and largest tile; the tiles without features; the
  side files' bytes); the set (mode, systems, tile edge, unit, margin, chunk size, tiles and
  their km², chunks, fetched box, outline, km², largest overhang and, with an infrastructure
  layer, the largest infrastructure overhang `infrastructure_overhang_m`); per chunk its columns and
  rows of tiles, tiles, per raw type the row groups and rows read, the rows written per
  layer, its segment network (segments and the height rules' counts), the warning's
  estimate, its time and its `memory`; the warning's
  figures beside the measured peak and total time; step times; `memory`; settings (every
  table), release, tool version, layers baked; sources. Each `memory` (`memory` of
  `native/report.rs`) holds the process's memory as the operating system counts it when it
  is written: `process_resident` (the working set), `process_peak_resident` (its peak),
  `process_peak_private` (the peak of private bytes) and `arrow_pool_peak` (always null);
  a chunk's is taken after the chunk, its `process_peak_resident` never below the chunk
  before it, and the set's at the end of the bake, its `process_peak_resident` also under
  `measured`. With `--trace-memory` the set's `memory` also holds the peak working set,
  `process_peak_working_set_bytes`. The figures come from `K32GetProcessMemoryInfo` on
  Windows (`memory` of `native/pipeline.rs`) and are null on other systems. The system
  keeps one peak per process and never lowers it, so a chunk gives the peak so far beside
  the working set after it, its own objects released.
  Sums of floating-point numbers that reach the report (water areas, wall lengths) are taken
  exactly and rounded once (`fsum` of `native/report.rs`), so they do not depend on the
  order of the terms.
- **Notice of a point set** (`NOTICE.txt`): the ODbL notice with its link; that each tile
  carries its own credit in its header, and that the tiles go with this notice and the set's
  `set.json`; the credit line over every tile; each dataset with its licence, the tile
  features it is the first source of (per layer; they add up to the features in the tiles)
  and those that name it; the release; the area's name and the box of its fetched data; the
  tiles and their system; how the files were made (tool and version, where its source is
  (`[tool].source` in `bake.toml`), every setting, the page the credits are worded after).
  No summary of the bake's steps in words: the settings and the tool's version say which
  rules ran.
- **Notice of the grid** (`data/baked/grid/NOTICE.txt`, one for all strips): the ODbL notice
  with its link; that each tile carries its own credit in its header and that the tiles go
  with this notice and the grid's `set.json`; the credit line over every release and
  dataset baked into the grid; each dataset with its licence and credit; the releases; how
  the files were made (the tool, where its source is, the page the credits are worded
  after, and that each tile's header names the release, the settings and the tool version it
  was baked with). It holds no feature count, no area and no tile count, since a count
  would need every tile read at each bake. It is written from the releases and datasets of
  the grid's `set.json` alone, which each bake adds to, so that no order of bakes gives
  other bytes; a release or dataset whose tiles were all baked again without it stays
  credited. The notice of a joined file is as a point set's, with its counts.
- **Reproducible**: the same fetch, area file and settings give the same tiles, side files,
  id files, `set.json` and notices on every run, whatever the chunk size and the order of
  the raw rows: no time in any of them, rows sorted by id after reading, features sorted in
  each tile, `set.json` written with sorted keys, the results of parallel chunks taken in
  baking order; every transcendental step runs
  on `native/math.rs`; unions, differences and repairs on the unit grid run in integers
  (`i_overlay`), and the floating-point overlays scale by powers of two;
  `terrabake-dev compare` compares two folders of bakes
  recursively, every file by SHA-256 and the reports without their times and memory.

## Errors and reports

- Any damage to a city file is refused with the format's error, naming the row group by
  layer and block where it can. Before the Parquet crate sees a file, the reader
  (`reader/src/codec.rs`, `reader/src/select.rs`) parses its footer with its own
  bounds-checked Thrift reader, checks the schema and every column chunk, and hands the
  Parquet crate only verified bytes and the checked fields. The footer check: the footer length in
  range; the footer parsed with a bounds-checked reader of Thrift's compact protocol, with
  no bytes after its end; the schema and every column chunk checked against the schema and
  the data; the row groups' rows adding up to the file's; the key-value entries text; then a
  minimal footer written from the checked fields only (statistics, page indexes, bloom
  filters and other optional entries left out). The row group CRC-32s cover the data pages
  the Parquet crate then reads. The viewer's reader (`checkRawFooter` in `viewer/reader.js`) parses
  the raw footer with hyparquet's Thrift reader and checks it before hyparquet builds its
  metadata, because that step did not finish on some damaged footers (a schema with a
  negative child count): a consistent schema tree at most five levels deep, leaves of a
  known type and repetition, and as many column chunks per row group as leaves, each with
  its metadata; it then checks each row group's range and CRC-32 and reads one column at a
  time.
- The program prints an error as one line, `terrabake: <message>` with its causes, to
  standard error with exit code 1; `--debug` prints the error chain instead
  (`RUST_BACKTRACE=1` adds the backtrace). A panic is a bug.
- The command line's own errors (a missing area file, a refused box, a failed fetch) are
  reported the same way.
- Exit codes: 0 success, 1 library or command error, 2 usage error (`clap`'s own, and a flag
  the command does not read).
- A bake refuses, before reading any raw row and writing anything, with one line naming
  what and where: a fetch whose box does not hold the area's tiles widened by the margin
  (fetch again with `--force`); a point set's `set.json` that holds a terrain part for
  another mode, anchor, tile edge or unit; the grid's `set.json` written for another tile
  edge or unit; strips that hold city tiles and no `set.json` (bake into an empty folder). A
  grid tile baked from the same release, settings and tool version as the strip's held tile
  of that square, with other bytes than it but for its seams, stops the bake before anything
  is moved into place, naming the tile and both SHA-256. A failure in any chunk leaves the set or strips
  as they were and removes the partial folder.
- The report of a set (the **Report** above, written by the bake, [bake.md](bake.md))
  gives the size warning's figures under `estimate`: `km2`, `tiles`, `chunks`, `workers`
  (the threads inside a chunk), `chunk_bytes` (the memory of the largest chunk), `peak_bytes`
  (the peak of the process), `seconds`, `farthest_m` and `distortion_cm_per_km`, with their
  `source`; beside them `measured`: the process's peak working set (`process_peak_resident`)
  and the total time; and every chunk's estimate, with one worker, beside its own time and
  memory.
- **The size warning** (`native/estimate.rs`). Before a fetch's first request and before a
  bake reads its first raw row, the command prints for each area one line to standard error,
  `terrabake: warning: area <name>: ...`, and goes on; no area is refused for its size. The
  panel's check shows the same line for the same settings and workers. `world run` bakes
  piece by piece and prints none. The line gives:
  - the area's km² (width times height, or the polygon projected in the anchor's system),
    its tiles and its chunks, those the bake takes ([bake.md](bake.md));
  - the workers: those of the bake, and before a fetch those of a bake with the same
    settings and no flag, since `--workers` of a fetch is its own;
  - the peak memory of the process and the time of the bake, both said to be estimates, with
    the bake they come from;
  - the scale distortion x² / (2R²), R = 6 371 km, in centimetres per kilometre at the tile
    corner farthest east or west of its grid's central meridian, with a note when it exceeds
    half the coordinate unit per kilometre (5 cm at 0.1 m).
- **The estimate** (`Bake` of `native/estimate.rs`, for the line and the report). A chunk's
  time with one worker is 0.082 s per km² of its tiles plus 0.0098 s per km² of those tiles
  widened by `[tiles] margin_m`, the network its segments read; its memory 0.55 MB and
  0.60 MB per km² of the same two areas. One chunk is held at a time, so with W workers the
  bake takes the time of all its chunks times 0.30 + 0.70 / W, and the process 146 MB plus the
  largest chunk plus 3 MB for each worker after the first. The figures are fitted on bakes of
  Osaka (100 km², release `2026-11-18.0`, on this machine, an Intel Core Ultra 9 275HX with 24
  processors and 31.4 GB): with one worker as 16 chunks (200 MB, 19.5 s), as the four of the
  shipped settings (233 MB, 12.6 to 14.7 s) and as one (356 MB, 10.7 s), and the four with 2, 4
  and 8 workers (236, 244 and 253 MB; 7.9, 5.9 and 5.0 to 5.9 s). Computed at the shipped
  settings: Tokyo, 100 tiles in 4 chunks, about 0.25 GB and 5 s with 8 workers, 0.03 cm per km
  at 5.0 km; an area of 100 × 100 km, 10 000 tiles in 169 chunks, about 0.32 GB and 7 minutes,
  3.1 cm per km at 50.0 km. The estimate can be too low or too high (measured on the same
  machine, 8 workers): Tokyo, whose network is denser, peaks at 0.30 GB; Osaka with the
  infrastructure layer, the road graph and the extras that need no places at 0.34 GB, where the
  estimate knows nothing of those; 100 × 100 km around Bangkok at 0.78 GB, for the pieces kept
  for the seams and the figures grow with the area, in 91 s, for most of it is thinly built.
