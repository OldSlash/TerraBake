# Attribution, report, notice, errors

- **Attribution**: `resources/attribution.toml` mirrors Overture's attribution page
  (address and date read are in it), keyed by the dataset names found in `sources`, because
  the data's own licence fields do not give the credit wording and no credit line is typed
  by hand. The baker compiles it in (`CREDITS` of `native/model.rs`: credit, licence,
  address). Each tile's credit line (`native/notice.rs`) is Overture's
  credit with its release, "(release <id>)", then the credit of each dataset its own
  features' sources name, joined by "; ": the table's datasets in the table's order, then
  those it lacks sorted by name (`credited`). The set's notice and the joined file's credit
  come from the side files. A dataset missing from the table does not stop the bake and
  none of its features is dropped, since the credit is what the licence or the provider
  gives and a missing table entry is no reason to bake nothing: it is credited by its name
  as the data gives it, "(through Overture Maps)", with the licence as Overture's page
  gives it (`credit_of`), and the notice says the table has no entry for it. Terrain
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
  rules not used, where subclasses came from, the placement check (the distance of every
  fifth placed segment's boundaries from their exact geodesic position against the bound of
  one unit plus 0.1 m), vertices per segment, heights: segments with heights and one-way by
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
  estimate, its time and memory (its Arrow peak, the process's resident memory after the
  chunk, `resident_after`, and its peak so far, `peak_resident_so_far`, and the raw rows
  and whole features kept waiting for a later chunk, `waiting_rows` and
  `waiting_features`); the warning's
  figures beside the measured peak and total time; step times; memory (the largest chunk's
  Arrow peak and the process's peak resident and private memory, `process_peak_resident`
  and `process_peak_private`); with `--trace-memory` also the process's peak working set
  (`process_peak_working_set_bytes`); settings (every table), release, tool
  version, layers baked; sources. The process's memory comes from the operating system:
  on Windows the working set and
  its peak and the peak of private bytes (`GetProcessMemoryInfo`), on Linux the resident
  set (`/proc/self/statm`) and its peak (`getrusage`), with no private peak; null elsewhere.
  The system keeps one peak per process and never lowers it, so a chunk gives the peak so
  far beside the resident memory after it, its own objects released. Measured on this
  machine on Tokyo's set from release `2026-11-18.0`: peak working set 1.30 GB, peak
  private bytes 2.20 GB, resident memory after the four chunks 0.35, 0.41, 0.47 and
  0.52 GB.
  Sums of floating-point numbers that reach the report (water areas, wall lengths) are taken
  exactly and rounded once, as Python's `math.fsum` takes them (`fsum` of
  `native/report.rs`), so they do not depend on the order of the terms.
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
  `citybake-dev compare` compares two folders of bakes
  recursively, every file by SHA-256 and the reports without their times, memory peaks and
  `placement_error_m`.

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
- The program prints an error as one line, `citybake: <message>` with its causes, to
  standard error with exit code 1; `--debug` prints the error chain instead
  (`RUST_BACKTRACE=1` adds the backtrace). A panic is a bug.
- The command line's own errors (a missing area file, a refused box, a failed fetch) are
  reported the same way.
- Exit codes: 0 success, 1 library or command error, 2 usage error (`clap`'s own).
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
  gives the size warning's figures (km², tiles, chunks,
  estimated memory per chunk and time, distortion, with their source) under `estimate`,
  beside `measured`: the process's peak resident memory and the total time; and every chunk's estimate beside its own time and memory.
- **The size warning** (`native/report.rs`, `native/panel/preview.rs`). Before a fetch's first request and before
  a bake reads its first raw row, the command prints for each area one line to standard
  error, `citybake: warning: area <name>: ...`, and goes on; no area is refused for its
  size. The line gives the area's km² (width times height, or the polygon projected in
  the anchor's system); its tiles and their edge; its chunks (on each axis the range of
  tiles, per strip in grid mode, split into the fewest runs of at most `chunk` tiles,
  longer runs first and differing by at most one; only runs that hold a tile count); the
  estimated memory of the largest chunk and the estimated time of all chunks one after the
  other, both said to be estimates and with their source; and the scale distortion
  x² / (2R²), R = 6 371 km, in centimetres per kilometre at the tile corner farthest east
  or west of the central meridian, with a note when it exceeds half the coordinate unit
  per kilometre (5 cm at 0.1 m). The estimates are per km², from the bake of the densest
  test area, Osaka (100 km², release `2026-11-18.0`, measured on this machine, an Intel
  Core Ultra 9 275HX with 31.4 GB, by the bake these estimates were first calibrated on):
  the whole bake took 26.9 s with peaks of 0.68 GB of the bake's own allocations and
  0.13 GB in Arrow's allocator; its segment layer alone 12.3 s and 0.18 GB. Segments: 1.79 MB and 0.123 s per km² of a chunk's tiles widened by the
  margin, the network it reads; every other layer: 6.29 MB and 0.146 s per km² of the
  chunk's tiles. A chunk's estimate is the sum of the two (`Chunk.estimate`); the line
  gives the largest chunk's memory and the sum of every chunk's time (`estimate`), and the
  distortion at the largest east-west distance of a tile corner from its grid's central
  meridian (`farthest_corner_m`). The chunks are those the bake bakes: a run of columns by a run of rows that holds an area tile, in baking
  order, strip by strip from west to east, in each the rows of chunks from south to north
  and each row from west to east. `citybake fetch --margin` changes the margin of the
  estimate as of the fetch. Computed with them at the shipped settings: Tokyo
  100.0 km², 100 tiles in 4 chunks, about 0.37 GB per chunk and 74 s, 0.03 cm per km at
  5.0 km; an area of 100 × 100 km, 10 000 tiles in 169 chunks, about 0.75 GB per chunk
  and 89 minutes, 3.1 cm per km at 50.0 km. Where an area is less dense than central
  Osaka they are upper bounds.
