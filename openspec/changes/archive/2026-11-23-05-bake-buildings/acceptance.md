# Acceptance: 05 bake buildings

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
Python 3.14.4, Node 24.14), on the branch `change/05-bake-buildings`, made from
`change/04-city-file-format`, with Overture release 2026-11-18.0.

## Checks (task 7.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 132 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 278 passed, none skipped (real-data tests and the conformance check of the five baked areas ran) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 14 passed |

## The five areas (task 7.2)

Buildings read, written and dropped (underground / centre outside the box / below 10 m² /
invalid geometry), the height sources (measured / floors / class default / fallback),
the file, bake time and memory peaks (tracemalloc / Arrow, MiB):

| Area | Read | Written | Dropped | Height sources | File bytes | Bytes per building | Bytes per vertex | Bake s | Memory |
|---|---:|---:|---|---|---:|---:|---:|---:|---|
| Bangkok | 192 640 | 191 673 | 1 / 707 / 259 / 0 | 505 / 17 116 / 15 565 / 158 487 | 2 721 272 | 14.0 | 3.09 | 6.2 | 283 / 82 |
| Tokyo | 224 624 | 221 811 | 1 / 626 / 2 183 / 3 | 25 866 / 11 657 / 6 815 / 177 473 | 3 601 355 | 16.1 | 3.22 | 8.0 | 349 / 101 |
| Osaka | 278 721 | 274 575 | 0 / 617 / 3 529 / 0 | 145 897 / 16 238 / 15 399 / 97 041 | 4 415 941 | 15.9 | 3.22 | 9.9 | 431 / 125 |
| Kamikōchi | 62 | 62 | 0 / 0 / 0 / 0 | 0 / 13 / 1 / 48 | 35 743 | 257.9 | 32.56 | 0.02 | 0 / 0 |
| Boston | 74 649 | 73 265 | 2 / 249 / 1 133 / 0 | 69 588 / 136 / 359 / 3 182 | 1 492 036 | 19.9 | 3.43 | 3.3 | 138 / 55 |

In every report written plus dropped equals read, and the height sources add up to the
buildings written. Holes closed: Bangkok 15, Tokyo 98, Osaka 126, Boston 17. Buildings
with parts: 295, 716, 267, 0, 523. Kamikōchi's file is mostly the fixed cost of Parquet's
footer and the header (19.8 of its 35.7 kB).

The largest step of every dense area is encoding (Tokyo: 3.0 of 8.0 s, at zstd level 19);
then validate (1.0 s), clean (0.9 s), round (0.6 s) and simplify (0.5 s).

**Reproducibility (task 6.2).** All five areas baked twice: identical SHA-256 for each
(Tokyo `e8a57c73…49353`, Osaka `99b17897…d2988`, Bangkok `687657b4…1b688`, Boston
`46dbc4e9…0094f`, Kamikōchi `9b26aaf7…f0481`).

**Conformance (task 6.3).** The Python reader and the viewer's reader print byte-identical
dumps for all five baked areas and the three golden files.

**Sources named in the notices:**

| Area | Datasets |
|---|---|
| Bangkok | OpenStreetMap, Microsoft ML Buildings, Google Open Buildings |
| Tokyo | OpenStreetMap, Microsoft ML Buildings, doi:10.5281/zenodo.8174931 (Shi et al.) |
| Osaka | OpenStreetMap, Microsoft ML Buildings, doi:10.5281/zenodo.8174931 (Shi et al.) |
| Kamikōchi | OpenStreetMap, Microsoft ML Buildings |
| Boston | OpenStreetMap, Microsoft ML Buildings, Esri Community Maps, USGS Lidar |

The attribution table (`src/citybake_cli/attribution.toml`) was written from Overture's
attribution page read on 2026-11-23, and holds every dataset that change 02 counted for
buildings, segments, water, land, land cover and land use.

## Choices made while applying

- The building layer's columns: `height_dm`, `min_height_dm` (unsigned 16-bit,
  decimetres), `height_source` (unsigned 8-bit), `has_parts` (boolean); the group code
  is the common column `kind`. Added to the format spec of this change.
- Group table: subtype first, then class, filled from the subtypes and classes found in
  the five areas (73 classes); a class without an entry gives 0.
- A feature wider or taller than a block goes into the whole-map block.
- Features are counted in the notice under the dataset of their first source entry; the
  datasets of further entries (heights, for example) are listed as "named by".
- The tool's source in the notice comes from `[tool].source` in `bake.toml`, now "not
  published yet"; the owner fills it in.

## Not tested (task 7.3)

- Linux.
- The picture: change 06 judges it.
- Building parts as geometry (only the flag is kept).
- A release with a new dataset: tested only with a synthetic dataset, which stopped the
  bake as it should.
- Memory as resident size; the figures are the two allocators' peaks.
