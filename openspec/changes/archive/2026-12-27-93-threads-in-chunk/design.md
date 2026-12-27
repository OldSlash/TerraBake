# Design

## Context

Read in the code:

- `write_grid` (`native/pipeline.rs`) takes N chunks at once, waits for the slowest, then encodes
  their tiles in parallel. Inside a chunk `raw::run` and `network::bake` run on one thread.
- `terrain::bake` (`native/terrain/bake.rs`) goes tile by tile on one thread. `Fetch::sample`
  needs `&mut self` for its store of decoded elevation tiles and for the fields that say what the
  last point found. A table of all grid points of the chunk, 24 bytes each, serves the report
  alone.
- `Args::threads` gives every command but `bake` and `publish` one worker by default.

Measured on this machine, 10 × 10 km, one run each unless said otherwise:

- **Where the time of a city chunk goes** (Tokyo, one worker, mean of three bakes, of about 7.1 s
  of transform): 0.87 s reading, 2.53 s rows to features, 3.04 s heights and cuts of the network,
  about 0.7 s the rest. Encoding takes 4.9 to 5.3 s more.
- **Where the memory goes** (Tokyo, one worker, sampled every 10 ms): the peak of 265 MB falls in
  the transform of the last chunk; while that chunk is encoded the process holds 192 to 195 MB.
- **What encoding costs per worker** (Tokyo as one chunk): eight workers hold about 22 MB more than
  one while encoding, and the peak of the bake is the same 351 MB.
- **What a terrain worker costs**: one compressor at level 19 on a tile of 201 × 201 heights takes
  5.9 MB, eight take 42.3 MB, about 5.3 MB each (a program that only compresses such tiles).
- **How the terrain splits**: compression takes about 7.2 of 10.3 s (Bangkok) and 7.1 of 12.0 s
  (Tokyo), found by baking at level 1. Eight terrain bakes of Bangkok side by side took 11.7 s
  against 10.3 s for one, so neither the disk nor the memory bus holds them back.

## Goals / Non-Goals

**Goals:**

- The peak stays under the ceiling of the proposal. The memory comes first: a step that breaks the
  ceiling is made smaller or stays on one thread.
- Tokyo's city bake takes no more than 10 % longer than with four chunks at once (5.5 s); the
  terrain bake takes at most a third of its time with one worker.

**Non-Goals:**

- One network for several chunks. It changes the figures the report gives for each chunk.
- A faster algorithm for the heights.

## Decisions

### One chunk at a time, the workers inside it

`write_grid` goes through the chunks one by one; the pool serves `transform` and `encode`.

- *N chunks at once* is what the bake does now: about 133 MB for each further worker (Tokyo).
- *One reading of the segments for all chunks of a batch, copied to each* was built and measured
  before: the time fell by 0.5 to 2.9 % and the peak grew by 37 to 45 %.
- *One larger chunk* (10 × 10 tiles) peaks at 351 MB, 32 % above one worker, so the chunk stays at
  8 tiles.
- *Encoding a chunk while the next is transformed* would hold the rows of two chunks. It is not
  done.

### Rows in parts, joined in reading order

`Chunk::row` writes into the chunk's tiles, areas, roads and figures. It becomes a function of the
row that writes into a part of its own. A batch of 4 096 rows is split into runs of rows, the runs
are read by the workers, and the parts are joined in row order, so the order of the rows and of the
report's entries stays. Of several rows that fail, the first in row order is reported. The next
batch may be decoded beside the rows of the current one; no more than two batches are held.

Row groups read side by side would be simpler, but each reader holds its own decoded pages, so the
memory would grow with the workers.

### The network

On one thread stay `connect`, the settling of the `crossings`, `pins` and `bridges::share`: each step
reads what the step before wrote. In parallel:

- the two bounds of a pass (`lo`, `hi`), which read the same nodes and write two lists, and beside
  those of the second pass the count of the ramps that do not fit (`clashes`), which reads the same
  nodes and moves none;
- within `crossings` the search for the edges near a deck and the points where they meet, which read
  the lines alone; the pairs are put in order before the step that writes;
- the profile of each line, a function of the line and the finished nodes;
- the finishing and cutting of each line, its pieces joined in line order.

The nodes, the lines and the bridges are read by all workers and copied by none.

### The figures of a chunk beside its encoding

`Set::chunk` reads the rows of the chunk and takes about 0.17 s for a chunk of Tokyo. It runs beside
the encoding of the same rows; both only read them. No second chunk is held for it.

### Unions by tile and layer

`Areas::finish` works group by group (tile, layer, kind) and its groups do not touch each other. The
workers take whole (tile, layer) groups, since the polygon figures are counted per tile and layer;
rows and figures are joined in the order of the map.

### Terrain: anchors first, then the tiles

The one step whose order shows in the files is the list of sources copied from the strip's other
terrain tiles. So for each chunk:

1. the anchor cells of all its tiles are sampled, on one thread too (shared among six workers they
   save no time and raise Bangkok's peak from 57 to 59 MB), then those the fetch does not cover are answered
   from the strip's tiles one after another, in tile order, on one thread;
2. the workers take the tiles: each samples its raster, encodes it with the answers of step 1,
   writes it and returns its counts, its smallest and largest height, its sources and its length;
3. the results are joined in tile order.

A worker holds one raster (about 0.2 MB) and one compressor. Collecting all rasters of a chunk
before encoding would hold about 13 MB for 8 × 8 tiles and is not needed.

### One store of decoded elevation tiles

`Level` keeps its store of the last 32 decoded tiles behind a lock and hands them out as shared,
read-only tiles; what a sampled point found is returned instead of kept in `Fetch`. A worker keeps
the tiles it is reading, so it takes the lock when it moves to another elevation tile and not for
every point. A tile two workers ask for at once is decoded once. A store for each worker would cost
up to 32 MB per level and worker (Mapterhorn, computed).

### The report's points counted tile by tile

The table of points is replaced by what it was used for: per tile, the points each level gave a
height, each point counted by the tile that owns it, and per level the set of elevation tiles read.
The sets are joined for the chunk, so `decoded`, `held_at_most` and `by_level` keep their values.
Points of the chunk's rectangle that no tile holds are sampled as now, row by row, without a table.

### Six workers for the terrain, eight for the city

Computed from the measured figures, without the 24 MB of the table and with 5.6 MB per further
worker:

| Workers | Bangkok (ceiling 59 MB) | Tokyo (ceiling 88 MB) |
|---|---|---|
| 1 | 25 MB | 49 MB |
| 6 | 53 MB | 77 MB |
| 8 | 64 MB | 88 MB |

Eight break the ceiling in Bangkok. The terrain gets a default of its own in `Args::threads`, as
`publish` has one, and no new setting.

For the city eight workers add an estimated 10 to 35 MB at the peak. `[run] workers` keeps its name
and range: it is a run setting that no file holds, and a value set by hand stays valid.

### The estimate

The memory of a chunk no longer multiplies by the workers; a fixed memory per further worker is
added. The time is no longer limited by the number of chunks. The constants of `native/estimate.rs`
are fitted again on the bakes of this change.

## Risks / Trade-offs

- [The sequential part of the network limits the city's speed] → its share is measured after the
  rows and after the network; the time estimate of 4.5 to 5.5 s assumes that about half of the
  network's 3 s can be shared.
- [The peak grows more than estimated] → smaller runs of rows first, then fewer workers by default.
  A second chunk beside the first is no way out.
- [An order that shows in a file is overlooked] → both tile modes are compared with the bytes from
  before the change after each part, and the test cases bake with one and with several workers.
- [Many small tasks cost more than they save on a small area] → runs of rows, not single rows.
- [A bake with one worker] → takes the same path, so there is one code path to test. The browser
  build keeps its one thread.
- [Areas over 10 × 10 km] → the pieces kept for the seams still grow with the area, as with one
  worker now. This change does not touch that.
