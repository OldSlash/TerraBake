# Acceptance: 34 raw reading and chunk size

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/34-raw-reading-and-chunks` from `lean-bake` at
`75e06d6` (the merge of change 33), the raw fetches of release `2026-11-18.0` already on the
machine (none was fetched again), the shipped `bake.toml`, without `--trace-memory`, one
process, the machine otherwise idle.

## Branch and bench (tasks 1.1, 1.2)

`change/34-raw-reading-and-chunks` was made from `lean-bake` after change 33's merge; `git
log -1` showed `75e06d6`. Besides the OpenSpec change 34, `git status` listed this change's
bench (`experiments/reading-bench/`, `tests/test_reading_bench.py`), written while change
33's checks ran.

`experiments/reading-bench/bench.py` as design decision 1 says (both items, writing only
under `data/reading-bench/`). Item 1 rewrites the raw types the bake reads with DuckDB's
`COPY` (zstd, the fetch's writer) ordered by today's `place_key` or by a Hilbert key on the
same 2^24 grid, then by id; the other files are hard links, the manifest gives the new
SHA-256. It reads every chunk of the area as the bake reads it (`read_chunk`, no bake),
timing the reads, counting the rows decoded and kept, and hashing every raw layer of every
chunk (a copy with the fetch's hashes gives the bake the same input). Item 2 bakes each area
with `chunk` 8, 12 and 16 in a process of its own (`bake_area` into the bench's folder) and
compares every tile and side file with chunk 8's. `tests/test_reading_bench.py` runs both
on a synthetic fetch: every copy of item 1 holds the fetch's rows and gives the same raw
layers; item 2's settings differ only in `chunk`, and chunks of 1 and 2 tiles give the same
tiles. DuckDB cuts row groups at its vectors of 2 048 rows, so the synthetic files stay one
group; the bench's sizes are multiples of 2 048.

## Item 1: raw row groups (task 2.1)

`bench.py --item 1 tokyo --areas-dir areas` (125 s) and `bench.py --item 1 bangkok-100km
--areas-dir data/areas-extra` (1 701 s, most of it the copies' rewriting). Per copy the
read step over every chunk of the area's bake (one run), the rows decoded (the rows of the
row groups read) and kept, summed over the raw types the bake reads, and their files'
bytes; every copy gave the bake's raw layers the hashes of the fetch:

| Area | Order | Rows per group | Read s | Rows decoded | Rows kept | Bytes |
|---|---|---|---|---|---|---|
| Tokyo | the fetch | 16 384 | 1.82 | 2 465 731 | 628 578 | 357 807 214 |
| Tokyo | Morton | 16 384 | 1.80 | 2 465 731 | 628 578 | 357 805 612 |
| Tokyo | Morton | 8 192 | 1.92 | 2 023 363 | 628 578 | 360 443 451 |
| Tokyo | Morton | 4 096 | 1.96 | 1 636 279 | 628 578 | 366 964 010 |
| Tokyo | Hilbert | 16 384 | 1.75 | 2 125 690 | 628 578 | 355 177 348 |
| Tokyo | Hilbert | 8 192 | 1.85 | 1 724 282 | 628 578 | 357 960 123 |
| Tokyo | Hilbert | 4 096 | 1.96 | 1 436 023 | 628 578 | 364 364 723 |
| Bangkok 100 km | the fetch | 16 384 | 34.5 | 72 665 430 | 7 496 046 | 1 081 732 235 |
| Bangkok 100 km | Morton | 16 384 | 42.0 | 72 665 430 | 7 496 046 | 1 081 732 178 |
| Bangkok 100 km | Morton | 8 192 | 57.9 | 49 809 750 | 7 496 046 | 1 089 481 108 |
| Bangkok 100 km | Morton | 4 096 | 97.7 | 34 324 222 | 7 496 046 | 1 112 641 325 |
| Bangkok 100 km | Hilbert | 16 384 | 82.9 | 57 522 770 | 7 496 046 | 1 076 412 299 |
| Bangkok 100 km | Hilbert | 8 192 | 59.2 | 40 015 598 | 7 496 046 | 1 084 281 349 |
| Bangkok 100 km | Hilbert | 4 096 | 150.4 | 27 900 318 | 7 496 046 | 1 107 519 361 |

Smaller groups and the Hilbert order decode fewer rows (Bangkok 100 km: 72.7 million down
to 27.9 million for 7.5 million kept), but the reader of change 30 reads and filters one
row group at a time, so every group selected costs a call, its column chunks' headers and
its filter, and more, smaller groups are selected: no copy reads faster than the fetch. The
timing is noisy: the Morton copy of 16 384 rows, the fetch's own layout rewritten (the same
rows decoded), read in 42.0 s against the fetch's 34.5 s, and Hilbert's 16 384 took longer
than its 8 192; one run each, not repeated.

**Gate (the Bangkok read step at least 30 % shorter, sets identical): not met.** Every copy
gives the same input (so the same set), and none reads faster. The fetch keeps its order and
row groups; task 2.2 was not done. The copies stay in `data/reading-bench/1/` (8.4 GB;
they can be removed).

## Item 2: chunk size (tasks 3.1, 3.2)

`bench.py --item 2 --all` (355 s) and `bench.py --item 2 kobe bangkok-100km --areas-dir
data/areas-extra`. Per area and chunk size: the chunks, the bake's own time (`total_seconds`
of its report, one run), how much shorter than chunk 8, the process's peak resident memory
and the largest resident memory after a chunk (each against chunk 8's), the peak private
bytes, and the tiles (city and side files) whose SHA-256 differs from chunk 8's:

| Area | Chunk | Chunks | Bake s | Shorter | Peak resident GB | Largest after a chunk GB | Peak private GB | Tiles differing |
|---|---|---|---|---|---|---|---|---|
| Bangkok | 8 | 4 | 26.1 | | 0.74 | 0.47 | 1.85 | |
| Bangkok | 12 | 1 | 18.7 | 28.2 % | 1.23 (1.66×) | 0.53 (1.13×) | 2.28 | 0 of 200 |
| Bangkok | 16 | 1 | 18.9 | 27.6 % | 1.23 (1.66×) | 0.53 (1.11×) | 2.27 | 0 of 200 |
| Boston | 8 | 4 | 25.6 | | 0.99 | 0.55 | 2.07 | |
| Boston | 12 | 1 | 17.1 | 33.3 % | 1.29 (1.31×) | 0.53 (0.97×) | 2.39 | 0 of 200 |
| Boston | 16 | 1 | 16.9 | 34.1 % | 1.30 (1.31×) | 0.52 (0.95×) | 2.38 | 0 of 200 |
| Kamikōchi | 8 | 4 | 1.4 | | 0.28 | 0.22 | 1.09 | |
| Kamikōchi | 12 | 1 | 0.9 | 36.6 % | 0.22 (0.80×) | 0.16 (0.75×) | 1.02 | 0 of 200 |
| Kamikōchi | 16 | 1 | 0.9 | 36.0 % | 0.23 (0.83×) | 0.17 (0.79×) | 1.03 | 0 of 200 |
| Osaka | 8 | 4 | 37.6 | | 1.13 | 0.61 | 2.19 | |
| Osaka | 12 | 1 | 28.4 | 24.4 % | 1.91 (1.69×) | 0.67 (1.11×) | 2.91 | 0 of 200 |
| Osaka | 16 | 1 | 28.6 | 23.9 % | 1.88 (1.66×) | 0.65 (1.07×) | 2.89 | 0 of 200 |
| Tokyo | 8 | 4 | 41.9 | | 1.26 | 0.65 | 2.27 | |
| Tokyo | 12 | 1 | 28.7 | 31.5 % | 1.60 (1.27×) | 0.64 (0.98×) | 2.60 | 0 of 200 |
| Tokyo | 16 | 1 | 28.5 | 31.9 % | 1.75 (1.39×) | 0.65 (0.99×) | 2.79 | 0 of 200 |
| Kobe | 8 | 4 | 11.1 | | 0.57 | 0.36 | 1.62 | |
| Kobe | 12 | 1 | 8.0 | 27.6 % | 0.71 (1.25×) | 0.33 (0.91×) | 1.70 | 0 of 200 |
| Kobe | 16 | 1 | 8.1 | 27.0 % | 0.71 (1.24×) | 0.34 (0.93×) | 1.67 | 0 of 200 |
| Bangkok 100 km | 8 | 169 | 439.0 | | 1.29 | 0.92 | 2.16 | |
| Bangkok 100 km | 12 | 81 | 401.3 | 8.6 % | 1.76 (1.36×) | 0.97 (1.05×) | 2.66 | 0 of 20 000 |
| Bangkok 100 km | 16 | 49 | 399.9 | 8.9 % | 2.40 (1.86×) | 1.14 (1.24×) | 3.31 | 0 of 20 000 |

Every set equals its chunk-8 set, file by file: "Tiles do not depend on the chunks or the raw
order" holds on real data at three chunk sizes. On the 10 × 10 km areas chunk 12 and 16
are the same bake (one chunk of the whole area), 24 % to 37 % shorter: the margin of 3 km
is read and its heights set once instead of four times. On the 100 × 100 km area the
chunks stay many, and the gain shrinks to what the smaller share of margin saves.

The bench's first run of Bangkok 100 km hashed every tile of chunk 8 again for each tile
of chunk 12 (quadratic in the tiles: 20 000 times 20 000 files) and was stopped after the
chunk-12 bake had finished; the comparison now hashes chunk 8's tiles once. Chunk 12 of
Bangkok 100 km was then compared with the same hashes in one pass, and chunk 16 was baked
alone with the bench's own bake step (`--bake-one`) and compared the same way; the times
above are the bakes' own, not the bench's.

**Gate (every area's bake at least 15 % shorter, the largest resident memory of a chunk at
most 1.5 times chunk 8's): not met.** The 100 × 100 km Bangkok bake is 8.6 % shorter with
chunk 12 and 8.9 % with chunk 16. The memory half fails too when read as the process's peak
while a chunk bakes (Osaka 1.69× and Bangkok 1.66× at chunk 12, Bangkok 100 km 1.86× at
chunk 16); read as the resident memory after a chunk it would pass (at most 1.24×). `chunk`
stays 8 in `bake.toml`; no spec, test or estimate changes, and `skip_specs` stays. A 10 × 10
km area baked as one chunk is about a quarter to a third shorter: an owner who bakes small
areas can set `chunk` higher in a settings file of their own, and the files are the same.
The bench's sets stay in `data/reading-bench/2/` (they can be removed).

## Docs (task 4.1)

`docs/ARCHITECTURE.md` gains one decision row: the fetch keeps its order and row groups
(item 1, measured). Item 2 changes no decision: the existing row on chunks stands, and
`chunk` stays 8. `AGENTS.md` gains the bench's commands. Neither names a file outside git
besides `AGENTS.md`.

## Checks (tasks 5.1, 5.2)

The five checks of `AGENTS.md` on this branch, with the bench's comparison fixed:
`ruff format --check` exit 0 (428 files already formatted), `ruff check` exit 0, `pytest`
exit 0 (2 777 passed in 1 025 s, with the baked sets of `data/baked/`), `node --test
"viewer/**/*.test.mjs"` exit 0. `pyright` first found one error in the bench (the chunk-8
hashes possibly unbound); after the fix (the hashes start empty for each area) `pyright`
exit 0 (0 errors), `ruff format --check` and `ruff check` exit 0 again, and
`pytest tests/test_reading_bench.py` passed (2 tests). The whole `pytest` was not run again
after that one-line fix, which touches only the bench.

`openspec validate 34-raw-reading-and-chunks --strict --no-interactive`: valid
(`skip_specs`: no item was applied, so no spec changes).

## Not tested (task 5.3)

- Linux, and any machine other than this one: every time and memory figure is this
  machine's, one run each.
- Grid mode: item 2 baked point sets only; item 1 read the chunks of point mode.
- New fetches written in item 1's orders: no item was applied, and no area was fetched
  again.
- Terrain files: neither item reads or writes them.
- The bake with `--workers` at chunk 12 or 16: item 2 baked in one process.
- Repeated runs: each figure is one run; item 1's times are noisy (the fetch's own layout
  rewritten read in 42.0 s against the fetch's 34.5 s).
- The first differing feature on a difference: no difference was found, so that path of
  task 3.1 did not run.
