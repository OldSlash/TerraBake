# Proposal: 34 raw reading and chunk size (optional, measured first)

## Why

Two questions about the bake's speed are open, and each is answered by a measurement:

- **Raw row groups.** The fetch writes each type's rows in Morton order of their box
  centre in row groups of at most 16 384 rows ("Raw rows ordered by place"). A row group's
  box on a Morton curve can be much wider than its rows' spread, so a chunk decodes rows it
  then drops: Tokyo's first chunk decoded 229 376 building rows to keep 41 613 (measured
  2026-11-26). Change 30 stops holding them all at once; decoding them still costs time.
- **Chunk size.** Segments are read over a chunk's tiles widened by the 3 000 m margin on
  every side. A 10 × 10 km area is baked in four chunks of 5 × 5 km, each reading the
  network over 11 × 11 km, 4.8 times its tiles; one chunk of 10 × 10 km would read
  16 × 16 km, 2.6 times (computed). Larger chunks repeat less work and need more memory
  per chunk.

**This change is optional and starts with measurements.** Each of the two items is
applied only when its own measurement passes its gate below with every file
byte-identical; an item that does not pass is recorded and dropped, and the work goes on
with the next item.

Both items change only how the bake reads and works. Nothing that a reader of a city or
terrain file does changes: the owner's rule of 2026-11-26 is that a reader gets no extra
work to make files smaller, and a longer bake is preferred to that. For that reason the
city file's vertex coordinates stay offsets from the feature's first vertex; storing steps
from the previous vertex was considered and dropped, because a reader would have to add
the steps up.

Problems this change solves:

- The raw row groups and the chunk size have not been measured against alternatives that
  keep the same result.

## What Changes

1. **Raw row groups (item 1).** A script in `experiments/reading-bench/` rewrites local
   copies of Tokyo's and the 100 × 100 km Bangkok area's fetched files with row groups of
   16 384, 8 192 and 4 096 rows, in Morton and in Hilbert order, and times the bake's read
   step on each. **Gate:** the read step of the Bangkok area at least 30 % shorter, every
   set byte-identical. **If applied:** the fetch writes the winning order and row group
   size for new fetches; fetched files of today stay valid and are not fetched again.
2. **Chunk size (item 2).** The five test areas, Kobe and the Bangkok area are baked with
   `chunk` 8 (today), 12 and 16. Every set must be byte-identical to the one of chunk 8, as
   "Tiles do not depend on the chunks or the raw order" requires; a difference is a defect
   against that requirement, recorded for the owner, and item 2 stops. **Gate:** the bake
   of all areas at least 15 % shorter and the largest resident memory of a chunk at most
   1.5 times that of chunk 8. **If applied:** the shipped `chunk` in `bake.toml` changes,
   and the spec scenarios that name the shipped chunking follow.
3. The owner may set other thresholds before the measurements.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None before the measurements; the change starts with `skip_specs: true`. If an item is
applied, its delta is written then:

- `overture-fetch`: "Raw rows ordered by place" names the order and row group size chosen
  (item 1).
- `tile-bake`, `bake-report`: the scenarios that name the shipped chunk size (item 2).

## Impact

- Measurement: `experiments/reading-bench/`, output in `data/reading-bench/`.
- Code: item 1, the fetch SQL in `src/citybake_cli/sql/` and the fetch's writer; item 2,
  `bake.toml`.
- Docs: `docs/ARCHITECTURE.md`, `AGENTS.md` (the bench commands, the chunk size if it
  changes).
- Builds on changes 29 to 31; neither item needs a new package.

## Out of scope

- Anything that changes the city or terrain file or adds work to their readers: vertex
  steps, a coarser coordinate unit, a lower zstd level, other block sizes, our own
  container.
- Fetching any area again.
- The terrain bake.
