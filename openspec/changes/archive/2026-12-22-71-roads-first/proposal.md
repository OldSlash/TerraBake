# Proposal

## Why

With four workers a bake of 100 km² peaks at about 0.7 GB, 2.7 times the memory of one worker.
Most of it is the road and rail network, which each chunk builds for its tiles and 3 km around
them. A chunk reads the buildings first, so its network is built while its buildings are already
held. Measured on Osaka (100 km², point mode, 4 workers, release build, this machine):

- everything: 690 MB; the segments alone: 515 MB; everything but the segments: 285 MB.

A trial build that reads the segments first gave the same files and a lower peak. Medians of four
bakes each, base and trial in turn, 4 workers:

| Area | Peak before | Peak in the trial | Time before | Time in the trial |
|---|---:|---:|---:|---:|
| Osaka | 695 MB | 516 MB (−26 %) | 4.22 s | 4.09 s |
| Tokyo | 730 MB | 635 MB (−13 %) | 4.39 s | 4.27 s |

The size warning's memory estimate is fitted on the old order and would then promise too much:
0.70 GB for Osaka instead of about 0.52 GB.

## What Changes

- A chunk reads its segments and bakes their network before it reads any other raw type.
- The memory estimate of the size warning, the panel's check and the report gets new figures; its
  form and the time estimate stay.
- No byte of a tile, side file, `set.json` or notice changes, and no figure of a report but its
  run times, memory and memory estimate.

Out of scope: a limit on the networks built at once, which costs time; the default of four
workers; the chunk size and the margin; smaller structures inside the network; the memory of a
fetch, a join or a terrain bake.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-bake`: the figures of the memory estimate in the size warning.
- `bake-report`: the estimate the report of Tokyo's set gives.

## Impact

- `native/raw.rs` (the order), `native/estimate.rs` (the figures), and the tests that state the
  figures in `native/estimate.rs` and `native/tests.rs`.
- `docs/bake.md` and `docs/reports.md`.
- No file format change and no new dependency.
