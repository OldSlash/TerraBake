# Acceptance, 67-fetch-only-needed

Checked on this machine (Windows 11 Home, 24 logical processors) on
`change/67-fetch-only-needed` from `main` (da3cb05). Raw outputs in `data/67/`.

## 1.1 Branch

| Check | Result |
|---|---|
| `git log -1` | da3cb05, the tip of `main` |
| `git status` | only the untracked OpenSpec folders of changes 67 to 70 |

## 2. Footers by the catalogue's boxes

A synthetic release of four files a type (one far away with the schema, one with the area's
rows, one far away, one reaching 180.0002°) behind the tests' local server. Every raw file has
the SHA-256 of the fetch from the folder, which reads every footer
(`files_chosen_by_the_catalogue` of `devkit/tests/network.rs`; seven types a case). Listed is
the sum of read and left out in every case, in the manifest and in the type's plan.

| Case | Footers read | Left out | Reason stored |
|---|---|---|---|
| boxes match | 2 | 2 | none |
| boxes match, every limit of `[download]` at its lowest | 2 | 2 | none |
| area at 180°, catalogue box ending at 180° | 2 | 2 | none |
| a box too few | 4 | 0 | the collection gives the boxes of 3 files, 4 are listed |
| 404 | 4 | 0 | HTTP 404 with the address |
| 503 after the retries | 4 | 0 | the error of the last try |
| not JSON; a box of six numbers | 4 | 0 | the collection has another layout |
| a link to another file number | 4 | 0 | the collection does not name the file |
| a file number twice | 4 | 0 | the collection names file 2 twice |
| boxes that do not hold their files | 4 | 0 | the file reaches outside its box |

No file left out was requested, and the footer bytes in the manifest are those the server
gave. A fetch cancelled while a collection stalls ends cancelled, with no footer read
(`stalls_cancelled`).

## 3. Types and limits

| Check | Result |
|---|---|
| default types | 7 fetched; `building_part`, `connector`, `place` never requested |
| `[types] extra` with each of the three; `places` or `operating_status` on | 8 fetched each time |
| unknown name in `[types] extra` | stopped, 0 requests |
| existing fetch without `place`, `places` on | stopped naming the area, the type and `--force`; manifest unchanged |
| existing fetch with `place`, shipped settings | kept |
| bake with `places`, `operating_status` or both over a fetch without `place` | stopped naming the area, the settings and `--force`; output unchanged |
| bake with the shipped settings over a fetch with and without `place` | the same files but the report |
| inspection of a default fetch | `types_not_fetched` names the three; no count of them; the other figures equal those of the full fetch |
| `[download]` left out | the design's values |
| each bound of `[download]`, and `[types]` | refused by its key |
| `testdata/viewer/settings.json` | written by `citybake-dev fixtures testdata`; no other fixture changed |

Inspections of the five full fetches of release 2026-11-18.0, on copies in `data/67/inspect/`,
against the recorded `inspection.json`:

| Area | Result |
|---|---|
| Bangkok, Boston, Osaka, Tokyo | equal bytes |
| Kamikōchi | 13 values differ from the recorded file, which an earlier program wrote (`tool` is `citybake`): the tool's name, the order of equal counts, last digits of the range measure. The program from before this change gives the same bytes as the new one on the same copy |

The program's `viewer/settings.json` holds only the default folder, so it has no copy of the
settings and did not change.

## 4. Lake Bled, release 2026-12-16.0

### 4.1 Fetch from the bucket, empty footer cache

| | Before | Now |
|---|---|---|
| Types | 10 | 7 |
| Files listed | 961 | 912 |
| Footers read | 961 | 19 |
| Footer bytes | 872.8 MB on a first fetch (0 in the kept one, all from the cache) | 16 235 345 |
| Row group bytes | 195 712 371 | 185 815 164 |
| `bytes_read` of the manifest (footers and compressed columns, cached or not) | 1 068 333 928 | 201 924 897 |
| Requests | not counted | 77 |
| Seconds | 26.0 with every footer from the cache | 29.3 with none |

Requests are derived, since the manifest does not count them: 7 listings, 7 collections, 38 for
19 footers (each over 64 KiB, so two), 24 row groups and 1 retry. The retry was a dropped
request for a row group of land use. Before and now were not timed under the same conditions:
the kept fetch had its footers in the cache, and a first fetch the old way was not repeated.

| Type | Files | Read | Left out | Rows | SHA-256 against the kept fetch |
|---|---|---|---|---|---|
| building | 512 | 2 | 510 | 18 698 | equal |
| infrastructure | 16 | 2 | 14 | 3 343 | equal |
| land | 64 | 5 | 59 | 3 915 | equal |
| land_cover | 128 | 3 | 125 | 244 | equal |
| land_use | 32 | 2 | 30 | 4 854 | equal |
| segment | 128 | 3 | 125 | 6 084 | equal |
| water | 32 | 2 | 30 | 292 | equal |

Equal bytes hold equal rows in the same order, so no row comparison was needed.

### 4.2 Bakes from the kept and the new fetch, with `--ids`

| Mode | Area | City tiles | Side files (`sources`, `ids`) | Set file and notice | Report |
|---|---|---|---|---|---|
| point | 8 × 8 km | 64 of 64 equal | 128 of 128 equal | equal | differs |
| grid | 5 × 5 km | 36 of 36 equal | 72 of 72 equal | equal | differs |

The reports differ only in seconds and process memory.

The grid pair covers 5 × 5 km round the same anchor (`data/67/areas/bled.toml`), not the whole
8 × 8 km. Both fetches were made for point mode, and the grid tiles of the whole area with
their margin reach outside such a fetch; the bake refuses it ("fetch does not cover tiles and
margin"). A smaller margin is no way out, as it must be at least twice `heights.reach_m`
(2 800 m). The margin and the height settings of the grid pair are the shipped ones.

`data/raw/bled/` has the files, sizes and times from before the bakes, and the folders of
`data/baked/` their times.

## 5.1 The checks

| Check | Exit | Seconds | Result |
|---|---|---|---|
| `cargo fmt --check` | 0 | 0.9 | |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 7.2 | no warning |
| `cargo test --workspace --locked --release` | 0 | 106.5 | 118 passed, 1 ignored |
| `node --test "viewer/**/*.test.mjs"` | 0 | 6.6 | 478 passed |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | 0 | 4.7 | 2 passed |

The program the last check, the fetch and the bakes ran was built before one comment line of
`fetch.toml` was reworded; no other source changed after the build.

## 5.2 Not tested

- A fetch of a large area, and the memory and seconds of one.
- A region at the antimeridian on real data; the synthetic case holds one at 180°.
- A world plan and a world run on real data.
- Linux, postponed by the project's rules.
- The cases in which every footer is read (no collection, another layout, a box that does not
  hold its file) on the real bucket and catalogue; they were tested on the synthetic release.
- `place`, `connector` and `building_part` fetched from the real bucket the new way, and the
  bakes and inspections made from such a fetch.
- Other values of `[download]` than the shipped ones on the real bucket, the second try of the
  sort with `sort_memory_retry_mb`, and another `region`.
- A first fetch the old way, timed under the conditions of the new one.
- The grid mode over the whole 8 × 8 km of Lake Bled.
- The new keys in the bake panel's page in a browser; their description, defaults and bounds
  were tested in the program.
- `native/tests/ManagedWorkflow.cs`, whose expected type name changed: it runs only against a
  staged release.
- A wrong box of a file that is left out cannot be noticed while the boxes of the files read
  are right; no test covers it, as nothing detects it.
