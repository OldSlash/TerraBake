# Design

## Context

Read in the code:

- `raw::run` takes a chunk's raw files in the order of `TYPES` of `native/acquire.rs`: buildings,
  building parts, segments, then the rest. The rows it makes stay in the chunk's tiles.
- After the segments it calls `network::bake`, which holds the parsed segments of the tiles
  widened by the margin, builds the network, and frees it once the rows are in the tiles.
- `CityBake::transform` sorts the rows of every tile by layer, place, id and distance after all
  types are read.
- `write_grid` holds the finished tiles of all chunks in work until the last of them is
  transformed, then encodes them.

Sampled over a bake of Osaka with four workers (every 25 ms), the working set peaks while the
networks are built and falls to about 0.4 GB, the finished tiles, before the encoding.

## Goals / Non-Goals

**Goals:**

- A lower peak with the same files and no more time.
- An estimate that fits the new peak.

**Non-Goals:**

- The least memory possible: `--workers` and `[tiles] chunk` already trade time for it.

## Decisions

### The segments first, in `raw::run`

`raw::run` takes the segment file before the others and keeps the order of the rest. `TYPES`
stays as it is, since the fetch and its manifest follow it too.

The trial build did exactly this. Its files were compared with the base build's by SHA-256: the
five test areas in point and in grid mode with 4 workers, Osaka and Tokyo with 1 worker, and
100 × 100 km around Bangkok with 4 workers. About 34 000 files, none different; the reports
differed in times and memory only. Peaks, one bake each but where the proposal gives medians:

| Area, mode, workers | Before | Trial |
|---|---:|---:|
| Bangkok, point, 4 | 522 MB | 384 MB |
| Boston, point, 4 | 596 MB | 541 MB |
| Kamikōchi, point, 4 | 127 MB | 131 MB |
| Bangkok, grid, 4 | 550 MB | 404 MB |
| Boston, grid, 4 | 592 MB | 574 MB |
| Kamikōchi, grid, 4 | 125 MB | 121 MB |
| Osaka, grid, 4 | 762 MB | 537 MB |
| Tokyo, grid, 4 | 869 MB | 676 MB |
| Osaka, point, 1 | 258 MB | 215 MB |
| Tokyo, point, 1 | 306 MB | 256 MB |
| Bangkok 100 × 100 km, point, 4 | 1 037 MB | 920 MB |

Not covered by the trial: the project's tests, and a bake with the infrastructure layer, the road
graph or the extras switched on. The tasks cover them.

### No limit on the networks built at once

Building at most two networks at a time would lower the peak further, but the other workers would
wait. The gain and the cost were not measured. It is left out: `--workers 2` gave 394 MB and 6.6 s
against 690 MB and 4.2 s on the base build, so whoever needs less memory has a way.

### The memory estimate

The form stays: the process plus W' times the largest chunk, a chunk's memory being one figure per
km² of its tiles and one per km² of those tiles widened by the margin. W' is the smaller of the
workers and the chunks. The figures are fitted by least squares of the relative error on the
trial's bakes of Osaka in chunks of up to 5 × 5 and 4 × 4 tiles and as one chunk:

**120 MB + W' × (0.34 MB per km² of tiles + 0.77 MB per km² of widened tiles)**

| Osaka, largest chunk | Workers | Estimate | Measured |
|---|---:|---:|---:|
| 5 × 5 tiles (shipped settings) | 1 / 2 / 4 | 222 / 323 / 527 MB | 215 / 339 / 518 MB |
| 4 × 4 tiles | 1 / 2 / 4 | 202 / 285 / 450 MB | 207 / 280 / 453 MB |
| 10 × 10 tiles | 1 | 351 MB | 352 MB |
| 2 × 2 tiles, not in the fit | 1 / 2 / 4 | 171 / 221 / 323 MB | 197 / 274 / 401 MB |

Elsewhere, at the shipped settings with 4 workers:

| Area | Estimate | Measured | Old estimate |
|---|---:|---:|---:|
| Tokyo | 527 MB | 635 MB | 698 MB |
| Boston | 527 MB | 541 MB | 698 MB |
| Bangkok | 527 MB | 384 MB | 698 MB |
| Bangkok 100 × 100 km | 811 MB | 920 MB | 1 372 MB |

So the estimate is up to 17 % too low for Tokyo, whose network is denser, and 12 % for the large
area; the old one was 32 % too high there. A larger form (the greater of the network and the
finished tiles, or a term for the area) would need figures for each kind of place, and the line
says that it is an estimate from one bake. The time figures stay: the work is the same, and the
trial's times lie within a few percent of the base build's.

## Risks / Trade-offs

- [Another order of the rows before the sort] → rows with equal sort keys would keep the order
  they were read in. They are of one layer and one id, so of one raw type, whose own order does
  not change; the compared files show it.
- [An estimate below the true peak] → the acceptance gives the estimate beside the measured peak
  of every test area, and the documents say by how much a dense area exceeds it.
- [A later layer that needs the buildings before the roads] → the comment at the order in
  `raw::run` gives its reason.
