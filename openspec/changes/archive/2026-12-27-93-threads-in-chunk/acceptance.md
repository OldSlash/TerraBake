# Acceptance

Measured on this machine (24 logical processors, 31.4 GB, Windows), release build, 10 × 10 km, 5 m
terrain, fetches of release `2026-11-18.0`. The peak is `process_peak_resident`, 1 MB = 10⁶ bytes. Each
bake is a process of its own, one after another, on an otherwise idle machine, with `--ids`.

## The state before

The branch `change/93-threads-in-chunk` begins at the tip of `main` (7a5055c). No tracked file held
uncommitted changes: the change 92 was merged already, so no file holds edits of two changes. Untracked
beside this change: `docs/ground-and-water-proposal.md` and `docs/road-surfaces-plan.md`, left alone.
The program of before was built from that commit; every bake ended with exit code 0.

## Peak and time, point mode, median of three

Before: one worker. After: the default, 8 workers for the city and 6 for the terrain.

| Bake | Before | Ceiling (120 %) | After | After of before | Time before | Time after |
|---|---|---|---|---|---|---|
| City, Tokyo | 268.9 MB | 322.7 MB | 300.7 MB | 112 % | 17.9 s | 5.8 s |
| City, Bangkok | 177.1 MB | 212.5 MB | 202.4 MB | 114 % | 11.2 s | 3.6 s |
| City, Osaka | 228.7 MB | 274.4 MB | 252.7 MB | 110 % | 16.8 s | 5.2 s |
| City, Kamikochi | 57.6 MB | 69.1 MB | 49.9 MB | 87 % | 0.7 s | 0.5 s |
| City, Boston | 236.2 MB | 283.4 MB | 266.6 MB | 113 % | 10.7 s | 4.5 s |
| Terrain, Tokyo | 73.5 MB | 88.2 MB | 83.0 MB | 113 % | 14.2 s | 2.7 s |
| Terrain, Bangkok | 49.1 MB | 58.9 MB | 57.5 MB | 117 % | 11.6 s | 2.1 s |
| Terrain, Osaka | 65.1 MB | 78.1 MB | 73.7 MB | 113 % | 12.2 s | 2.2 s |
| Terrain, Kamikochi | 70.7 MB | 84.8 MB | 81.1 MB | 115 % | 9.9 s | 1.9 s |
| Terrain, Boston | 79.6 MB | 95.5 MB | 87.4 MB | 110 % | 10.5 s | 2.2 s |

- Every peak is under its ceiling, also under the 318, 59 and 88 MB of the proposal and the spec.
- City of Tokyo with four chunks at once, before: 667.0 MB, 6.9 s (three bakes; 5.5 s in the proposal's
  single one). Now 300.7 MB and 85 % of that time; the limit was 110 %.
- Every terrain bake takes 18 to 21 % of its time before; the limit was a third.
- With one worker the terrain of Tokyo now takes 50 MB and that of Bangkok 25 MB, without the table of
  points.

## The same bytes

- Point and grid mode, five areas: 3 650 files (tiles, side files, id files, notices, `set.json`) have the
  same SHA-256 as before. The files grow by 0 bytes.
- The 20 reports are equal but for the run's own figures and the estimate's `chunk_bytes` and
  `memory_bytes`, whose constants are new. With the old constants the reports of Tokyo, Bangkok and
  Kamikochi were equal.
- Tokyo with 1, 4 and 8 workers: the same files and reports. Tokyo with the road graph, every
  infrastructure type and seven of the extras, 1 worker before against 8 now: the same files.
- The recorded test reports differ in the estimate's figures alone (47 files).
- The browser module bakes Kamikochi and Tokyo, city and terrain, to the native files (403 files each).

Grid mode was baked once for the bytes, on 8 × 8 km inside the fetches, each area in a grid folder of its
own, since a grid takes terrain of one fetch date only. No ceiling was set for these smaller areas, and
the city stays within 112 % of one worker before. The terrain does not everywhere: Tokyo 83.2 against
68.1 MB (122 %), Bangkok 57.5 against 47.2 (122 %), Osaka 72.2 against 59.4 (122 %), Kamikochi 80.0
against 65.0 (123 %), Boston 86.8 against 78.1 (111 %). The workers add the same memory there, while the
table that went was smaller. Five workers instead of six took 52.7 MB for Bangkok in point mode in the
same time (two bakes).

## The large area

Bangkok 100 × 100 km, shipped settings, once: 90.8 s and 778 MB, against 950 MB with four chunks at once.
The estimate says 0.32 GB: the pieces kept for the seams and the figures of the set grow with the area,
which it does not count.

## Decided on the way

- The anchors of the terrain are read on one thread: shared among six workers they saved no time and
  brought Bangkok to 58.9 MB, the ceiling itself; so it is 57.5 MB.
- Beyond the design, to bring Tokyo's city from 9.4 to 5.8 s: the search for the edges near a deck is
  shared, the clashes are counted beside the bounds, and the figures of a chunk are taken beside its
  encoding. All read finished data; `design.md` says so now.
- A failed city bake now names its chunk, as the spec asks: `chunk of the tiles [i, j] to [i, j]`. Before,
  the message did not.
- The help texts of the panel said "chunks baked at once" in 24 languages; they are changed in all of them,
  and `check-words.mjs` finds that every text of the panel fits. The translations are mine and no native
  speaker has read them.
- The test cases now also compare the reports of one and of four workers.

## Checks on the final code

`cargo fmt --check`, clippy with `-D warnings`, `cargo test --workspace` (its suites side by side: 183
passed, 1 ignored that reads the public catalogue), 985 tests of the viewer, the two Node tests of
`native/` and the eight of the browser module: all exit 0. The panel shows 8 as the default, and its check
gives the peak and the time of the command's line.

## Not tested

- Another machine, and one with fewer than eight processors.
- A world run on real data; its cases on made data pass.
- More than 8 workers.
- Linux (postponed by the project's rules).
- A failure of the encoding of a tile, whose message takes the same way as that of a row.
