# Acceptance: 63-rust-parquet-writer

Machine: this Windows 11 machine, release builds. Raw outputs in `data/63/`.

## 2.1 Bridge settings and the crate settings that replace them

Read in `.tools/arrow/pyarrow/include/parquet/properties.h` (Arrow C++ 26.0.1 headers),
`native/arrow_bridge.cpp`, and `parquet` 57.3.3 `src/file/properties.rs`,
`src/arrow/arrow_writer/mod.rs`, `src/file/writer.rs`, `src/compression.rs`.

| Setting | Bridge (Arrow C++), map files | Bridge, source tables | Crate, map files | Crate, source tables |
|---|---|---|---|---|
| Compression | ZSTD, `compression_level(level)` | ZSTD, `kUseDefaultCompressionLevel` (resolves to 1 in Arrow's `compression_zstd.cc`; that file is not in the wheel, value not read here) | `set_compression(ZSTD(ZstdLevel::try_new(level)))` | `ZSTD(ZstdLevel::default())` = 1 (`compression.rs:575`) |
| Dictionary | `disable_dictionary()` | default on (`DEFAULT_IS_DICTIONARY_ENABLED`) | `set_dictionary_enabled(false)` | `true` (crate default `DEFAULT_DICTIONARY_ENABLED`) |
| Value encoding | `encoding(PLAIN)` | default (dictionary, fallback PLAIN) | `set_encoding(PLAIN)` | default (dictionary, fallback PLAIN under writer version 1.0) |
| Page checksums | `enable_page_checksum()` | off (`page_checksum_enabled_(false)`) | none: the crate writes no page CRC | none |
| Page index | `disable_write_page_index()` | `disable_write_page_index()` | `set_statistics_enabled(Chunk)` (no column index) + `set_offset_index_disabled(true)` | same |
| Statistics | on per chunk and in page headers (`DEFAULT_ARE_STATISTICS_ENABLED`, max 4096 bytes) | same | `Chunk`; page-header statistics off (`DEFAULT_WRITE_PAGE_HEADER_STATISTICS` false); truncated to 64 bytes (`DEFAULT_STATISTICS_TRUNCATE_LENGTH`) | same |
| Row group | `WriteTable(table, max(1, rows))`: one group per push (capped by `DEFAULT_MAX_ROW_GROUP_LENGTH` 1 048 576) | `WriteTable(table, 1048576)` | `set_max_row_group_size(usize::MAX)`, then `flush()` per push: one group per push | `DEFAULT_MAX_ROW_GROUP_SIZE` 1024*1024 |
| Data page size | `kDefaultDataPageSize` 1 MiB | same | `DEFAULT_PAGE_SIZE` 1 MiB | same |
| Rows per page | `kDefaultMaxRowsPerPage` 20 000 | same | `DEFAULT_DATA_PAGE_ROW_COUNT_LIMIT` 20 000 | same |
| Write batch size | `DEFAULT_WRITE_BATCH_SIZE` 1024 | same | `DEFAULT_WRITE_BATCH_SIZE` 1024 | same |
| Dictionary page limit | 1 MiB | same | `DEFAULT_DICTIONARY_PAGE_SIZE_LIMIT` 1 MiB | same |
| Format version / data page | `PARQUET_2_6`, data page V1 | same | `DEFAULT_WRITER_VERSION` `PARQUET_1_0` (data page V1) | same |
| Arrow schema | `store_schema()` | same | stored (`ArrowWriterOptions::skip_arrow_metadata` false) | same |
| Key-value pair | `AddKeyValueMetadata` before `Close` | same (none passed) | `append_key_value_metadata` before `into_inner` | same |
| Threads | `set_use_threads(false)` | same | single-threaded writer, no setting | same |
| Bytes so far | `BufferOutputStream::Tell` | same | `flush()` + `sync()` (the crate buffers in a `BufWriter`), then `inner()` | same |
| created_by | `parquet-cpp-arrow version 26.0.1` | same | `parquet-rs version 57.3.3` (`DEFAULT_CREATED_BY`) | same |

## 2.2 The writer

| Check | Result |
|---|---|
| `cargo build --workspace --locked --release` | exit 0 (after one `--offline` build that dropped `cc` from the root's list in Cargo.lock) |
| `git diff Cargo.lock` | 1 line removed (`"cc"` in `citybake-native`'s dependencies); no `version` line changed |
| `native/tests.rs::map_file_metadata` (2 pushes of 30 000 and 5 rows, level 19) | ok: 2 row groups ending at the bytes each push returned, every chunk ZSTD, no dictionary page, encodings PLAIN and RLE (levels) only, no column or offset index, keys `ARROW:schema` + `citymap`; `rewrite_header` keeps the group bytes, the footer reads, 30 005 rows; level 1 file larger than level 19 |
| `reject_mismatched_arrow_schema` | ok |

## 2.3 Static C runtime

Full rebuild with `.cargo/config.toml` (`+crt-static`): exit 0, 76 s. `dumpbin /dependents`
(`data/63/dumpbin-2.3.txt`):

| File | Libraries named |
|---|---|
| `citybake.exe` | kernel32, secur32, crypt32, api-ms-win-core-synch-l1-2-0, ws2_32, ntdll, bcryptprimitives, Normaliz (Windows); duckdb.dll |
| `citybake_native.dll` | the same set |

No `MSVCP140.dll`, `VCRUNTIME140*.dll`, `arrow.dll` or `parquet.dll`.

## 3.1 Committed fixtures written again

`citybake-dev fixtures testdata`: exit 0, 48 s, 62 files written. `git diff --exit-code -- 'testdata/*.dump'`: exit 0 (28 dumps unchanged). 53 of the 61 committed `.parquet` changed; the 8 unchanged are assembled byte by byte by the devkit (`golden.rs` `assemble`/handmade), not by the baker's writer: `damaged/tile_handmade-*` (3), `golden/handmade.city`, `golden/handmade.terrain`, `golden/tile_handmade.city`, `golden/tile_west.terrain`, `reader/empty_group.city`. Bytes:

| File | Before | After | % |
|---|---:|---:|---:|
| `damaged/graph-node-alone.city.parquet` | 5097 | 4640 | -9 |
| `damaged/graph-node-gap.city.parquet` | 5465 | 4971 | -9 |
| `damaged/graph-node-lengths.city.parquet` | 5465 | 4973 | -9 |
| `damaged/graph-node-negative.city.parquet` | 5470 | 4977 | -9 |
| `damaged/graph-node-order.city.parquet` | 5464 | 4971 | -9 |
| `damaged/graph-node-outside.city.parquet` | 5464 | 4971 | -9 |
| `damaged/heights-wrong.city.parquet` | 4958 | 4482 | -9.6 |
| `damaged/infrastructure-line-in-land-use.city.parquet` | 5351 | 4646 | -13.2 |
| `damaged/infrastructure-point-and-line.city.parquet` | 3788 | 3428 | -9.5 |
| `damaged/joined-blocks-across-tiles.city.parquet` | 35505 | 29630 | -16.5 |
| `damaged/joined-both-objects.city.parquet` | 35584 | 29709 | -16.5 |
| `damaged/joined-extent-off-tiles.city.parquet` | 35505 | 29630 | -16.5 |
| `damaged/spans-outside.city.parquet` | 4953 | 4477 | -9.6 |
| `damaged/terrain-two-elevations.city.parquet` | 11354 | 9494 | -16.4 |
| `damaged/tile_anchors-anchors-too-few.city.parquet` | 6076 | 5483 | -9.8 |
| `damaged/tile_anchors-corner-disagrees.city.parquet` | 6088 | 5495 | -9.7 |
| `damaged/tile_anchors-distance-below.city.parquet` | 6087 | 5494 | -9.7 |
| `damaged/tile_anchors-extent-disagrees.city.parquet` | 6088 | 5495 | -9.7 |
| `damaged/tile_anchors-field-without-end.city.parquet` | 6004 | 5439 | -9.4 |
| `damaged/tile_anchors-key-without-distance.city.parquet` | 6082 | 5490 | -9.7 |
| `damaged/tile_anchors-none-with-a-point.city.parquet` | 6088 | 5495 | -9.7 |
| `damaged/tile_anchors-row-cut-at-both-ends.city.parquet` | 6088 | 5495 | -9.7 |
| `damaged/tile_anchors-row-past-the-layer.city.parquet` | 6088 | 5495 | -9.7 |
| `damaged/tile_anchors-rows-out-of-order.city.parquet` | 6091 | 5498 | -9.7 |
| `damaged/tile_grid-corner-disagrees.city.parquet` | 16917 | 14398 | -14.9 |
| `damaged/tile_grid-extent-disagrees.city.parquet` | 16917 | 14398 | -14.9 |
| `damaged/tile_grid-key-without-distance.city.parquet` | 16912 | 14394 | -14.9 |
| `damaged/tile_point-corner-disagrees.city.parquet` | 18548 | 15812 | -14.8 |
| `damaged/tile_point-extent-disagrees.city.parquet` | 18545 | 15809 | -14.8 |
| `damaged/tile_point-key-without-distance.city.parquet` | 18546 | 15808 | -14.8 |
| `golden/buildings.city.parquet` | 4427 | 3993 | -9.8 |
| `golden/full.city.parquet` | 9414 | 7741 | -17.8 |
| `golden/full.terrain.parquet` | 4310 | 3866 | -10.3 |
| `golden/graph.city.parquet` | 5465 | 4972 | -9 |
| `golden/green.city.parquet` | 4943 | 4268 | -13.7 |
| `golden/infrastructure.city.parquet` | 3779 | 3419 | -9.5 |
| `golden/joined.city.parquet` | 35505 | 29630 | -16.5 |
| `golden/land_use.city.parquet` | 5091 | 4415 | -13.3 |
| `golden/road_points.city.parquet` | 6181 | 5374 | -13.1 |
| `golden/segments.city.parquet` | 4956 | 4478 | -9.6 |
| `golden/terrain.city.parquet` | 11350 | 9491 | -16.4 |
| `golden/tile_anchors.city.parquet` | 6088 | 5495 | -9.7 |
| `golden/tile_anchors.terrain.parquet` | 2723 | 2610 | -4.1 |
| `golden/tile_east.terrain.parquet` | 2279 | 2168 | -4.9 |
| `golden/tile_graph.city.parquet` | 6467 | 5851 | -9.5 |
| `golden/tile_grid.city.parquet` | 16917 | 14398 | -14.9 |
| `golden/tile_grid.terrain.parquet` | 2599 | 2486 | -4.3 |
| `golden/tile_point.city.parquet` | 18549 | 15813 | -14.8 |
| `golden/tile_point.terrain.parquet` | 2292 | 2181 | -4.8 |
| `golden/walls.city.parquet` | 3952 | 3584 | -9.3 |
| `golden/water.city.parquet` | 4986 | 4313 | -13.5 |
| `reader/signed_lines.city.parquet` | 6011 | 5379 | -10.5 |
| `reader/snapshot_tile.city.parquet` | 6103 | 5510 | -9.7 |
| **53 files** | 510975 | 441932 | -13.5 |

## 3.2 Bake cases recorded again

`CITYBAKE_RECORD=1 cargo test --locked --release -p citybake-devkit --test bake_cases`: exit 0, 171 s; 46 of 46 `testdata/expected/*.json` rewritten. Compared with the base commit by `data/63/cmp-expected.mjs` (every leaf, `data/63/cmp-expected-v.txt`): 11 955 differing leaves, 0 keys added or removed. Every differing key is a hash or a size:

| Key (leaf) | Leaves | What it is |
|---|---:|---|
| `files/<path>` of `*.city.parquet` / `*.sources.parquet` / `*.terrain.parquet` / `*.extras.parquet` | 771 / 751 / 151 / 24 | SHA-256 of the file |
| `file/sha256` | 4 | SHA-256 of a joined file |
| `file/bytes` | 4 | file size |
| `sizes/file_bytes`, `header_bytes`, `side_files_bytes` | 74, 74, 54 | sizes |
| `sizes/bytes_per_km2`, `bytes_per_building`, `bytes_per_building_vertex`, `bytes_per_line_vertex` | 74, 36, 36, 52 | sizes per unit |
| `sizes/tiles/largest_bytes`, `median_bytes`, `smallest_bytes` | 54 each | tile sizes |
| `sizes/layers/<layer>/columns/<column>/raw`, `stored` | 4 828 each | a column's bytes before and after compression |
| `terrain.report.json/bytes/total`, `largest`, `median`, `smallest` | 8 each | terrain file sizes |

No `NOTICE.txt`, `set.json`, `*.ids.tsv` or report hash changed, and no count, row, figure or message.
## 4.1 Install and packages

| Check | Result |
|---|---|
| `tools/get-native-deps.ps1` | the PyArrow wheel's download, digest check and extraction removed; DuckDB and its licence texts stay |
| `tools/native-env.ps1` | `.tools\arrow\pyarrow` and `.tools\arrow\pyarrow.libs` left the path |
| `tools/package-native.ps1` | no `arrow.dll`, `parquet.dll`, `pyarrow.libs/*.dll` or `licenses/arrow` |
| Client (`+crt-static`) and launcher built; `dumpbin /dependents` (`data/63/dumpbin-4.1.txt`) | `worldmaps_client.dll`: Windows libraries and `duckdb.dll`; `WorldMaps.exe`: KERNEL32, USER32, api-ms-win-core-synch-l1-2-0, ntdll; `duckdb.dll`: RstrtMgr, KERNEL32, WS2_32. None names `MSVCP140`/`VCRUNTIME140*` |
| `tools/package-desktop.ps1` | so the `-Runtime` parameter, the `vswhere` lookup and the copy of `msvcp140.dll`, `vcruntime140.dll`, `vcruntime140_1.dll` were removed |
| `licences.toml`, `THIRD-PARTY-NOTICES.md` | Arrow C++ and Parquet, Arrow's third-party code and the Microsoft runtime entries removed; DuckDB's nanoarrow/ADBC NOTICE duty now names Apache Arrow's `NOTICE.txt` that the packages hold with the `parquet` crate (`licenses/parquet-57.3.3/`) |
| `client/Cargo.lock` | one line removed (`"cc"` in `citybake-native`'s dependencies), no version line changed |
| `git grep -n -i -E 'pyarrow\|pythonhosted\|pypi\|arrow_bridge' -- tools build.rs Cargo.toml native licences.toml THIRD-PARTY-NOTICES.md` | exit 1, nothing found |
## 4.2 The install and the three packages

- `.tools/arrow/` (464 files, 66 815 521 bytes) moved to `data/63/arrow-before/`. `tools/get-native-deps.ps1`, every download logged (`data/63/deps-logged.ps1`): exit 0, 0 addresses fetched (`.tools/duckdb` complete). The addresses the script can fetch: `github.com/duckdb/duckdb` (release v2.0.1), `raw.githubusercontent.com/duckdb/duckdb` (v2.0.1 source), `raw.githubusercontent.com/martinus/robin-hood-hashing` (3.11.5), `raw.githubusercontent.com/unicode-org/cldr` (release-48); no package index.
- Builds: client (13:58), workspace again (exit 0, 13 s), reader (exit 0, 40 s). Staging, each in a fresh `powershell.exe` (5.1): baker exit 0 (after one fix, notes.md), reader exit 0, desktop exit 0.
- No `arrow.dll`, `parquet.dll`, `msvcp140*` or `vcruntime140*` file in any of the three. `dumpbin /dependents` of all 7 `.exe`/`.dll` (`data/63/imports-4.2.tsv`): 59 imports, each a file of the same package (`duckdb.dll`) or a Windows library; 0 other.

| File | Libraries it names |
|---|---|
| baker `citybake.exe`, `citybake_native.dll` | duckdb.dll (package); kernel32, secur32, crypt32, api-ms-win-core-synch-l1-2-0, ws2_32, ntdll, bcryptprimitives, Normaliz |
| baker and desktop `duckdb.dll` | RstrtMgr, KERNEL32, WS2_32 |
| reader `worldmaps_reader.dll` | bcryptprimitives, api-ms-win-core-synch-l1-2-0, KERNEL32, ntdll |
| desktop `WorldMaps.exe` | KERNEL32, USER32, api-ms-win-core-synch-l1-2-0, ntdll |
| desktop `runtime/worldmaps_client.dll` | duckdb.dll (package); advapi32, ntdll, kernel32, ole32, user32, shlwapi, comctl32, gdi32, api-ms-win-core-synch-l1-2-0, dwmapi, shell32, combase, imm32, oleaut32, secur32, crypt32, ws2_32, bcryptprimitives, Normaliz |

Sizes (bytes):

| Package | Before | Files | After | Files | Change | % |
|---|---:|---:|---:|---:|---:|---:|
| baker (`data/62/citybake` -> `data/63/citybake`) | 135 798 681 | 515 | 110 769 300 | 509 | -25 029 381 | -18.4 |
| reader (`dist/reader`, staged 19 Dec, the newest staged -> `data/63/reader`) | 12 307 699 | 147 | 12 425 910 | 147 | +118 211 | +1.0 |
| desktop folder (`releases/61/...` -> `releases/63/...`) | 127 158 596 | 560 | 100 463 291 | 585 | -26 695 305 | -21.0 |
| desktop ZIP | 48 044 322 | | 38 551 249 | | -9 493 073 | -19.8 |

| File | Before | After |
|---|---:|---:|
| `citybake.exe` | 20 634 112 | 21 703 680 (+1 069 568, static C runtime and the Parquet writer) |
| `citybake_native.dll` | 20 730 880 | 21 794 304 (+1 063 424) |
| `worldmaps_reader.dll` | 11 429 888 | 11 548 160 (+118 272) |
| `worldmaps_client.dll` | 21 460 480 | 22 542 848 (+1 082 368) |
| `arrow.dll` + `parquet.dll` | 26 460 672 | 0 |
| `msvcp140-<hash>.dll` + `msvcp140_atomic_wait-<hash>.dll` | 587 112 | 0 |
| desktop `msvcp140.dll` + `vcruntime140.dll` + `vcruntime140_1.dll` | 732 064 | 0 |

Desktop file lists, 61 against 63: 9 files only in 61 (`arrow.dll`, `parquet.dll`, the two `msvcp140-<hash>` files, `msvcp140.dll`, `vcruntime140.dll`, `vcruntime140_1.dll`, `licenses/arrow/LICENSE.txt` and `NOTICE.txt`), 34 only in 63 (all under `licenses/duckdb/`, added by change 62), hence +25.
## 6.1 Documents

Updated: `docs/ARCHITECTURE.md` (the distribution and the `native/` row), `docs/native.md` (downloader, the two DLLs, the static C runtime, the desktop package's runtime sentence, the writer paragraph), `docs/packages.md` (the reader's and the baker's dependencies, `arrow_writer`), `docs/configuration.md` (what the install fetches), `docs/city-file.md` (no page checksums; statistics per chunk, no page index), `reader/README.md` (no other DLL); local `.agents/docs/stack.md` and `commands.md`.

| Verify | Result |
|---|---|
| the task's `git grep ... -- 'docs/*.md' README.md native/START.md native/USAGE.md reader/README.md` | exit 0, 15 lines, all in `docs/reports/` (`M0-data.md` 3, `M1-format.md` 5, `POC-result.md` 3, `native-byte-parity.md` 2, `standalone-decisions.md` 2): git's `docs/*.md` also matches subfolders. These dated reports record what was measured then (the machine's Python and pyarrow, Arrow C++'s sizes) and were not rewritten |
| the same grep over the top-level documents (`':(glob)docs/*.md'`) and the four other files | exit 1, nothing found |
### 3.1, checked again: the committed dumps do not hold

`citybake-dev fixtures` writes the 61 Parquet files and `viewer/settings.json`, no `.dump`; the dump check above passed because no dump was written. The committed dumps hold each group's `header row_groups.<n>.start`, `.length` and `.crc32`. `citybake dump` of the 25 golden files that have a dump, against that dump: 21 differ, only in `row_groups.<n>.crc32` (108 lines), `.length` (108) and `.start` (66); the 4 equal are the files the devkit writes byte by byte. 3.1 is open: the 21 dumps must be written again, and the tests that compare dumps (`golden_city_dumps` and the like) fail until then.

## 5.1 The test areas (partial; stopped)

Made with the `parquet` crate's `ZSTDCodec`, which builds a new level-19 zstd context for every page (`compression.rs:537-544`). Stopped on the orchestrator's order after five steps; `final-grid48` was not finished and is not compared.

Step times (this machine, the five areas; change 60 from `data/60/steps.txt`):

| Step | 60 | 63 | Times |
|---|---:|---:|---:|
| point-bake | 15.4 s | 342.6 s | 22.2 |
| point-terrain | 45.2 s | 83.4 s | 1.8 |
| point-join-kamikochi | 3.4 s | 52.2 s | 15.4 |
| grid-bake | 17.9 s | 421.1 s | 23.5 |
| grid-terrain (exit 1 in both: Boston's terrain fetch lacks tile 15/9921/12119) | 15.2 s | 25.8 s | 1.7 |
| g48-bake and the 8 steps after it | 129.6 s in all | g48-bake stopped mid-run, the rest not run | |

Content, 60 against 63 (city and terrain dumps without the three byte-derived keys `header row_groups.<n>.start`, `.length`, `.crc32`; no other key of a dump differed in the files checked whole: 2 point tiles and the 2 joined Kamikochi files; source tables by their rows decoded with hyparquet):

| Mode | City + terrain dumps, `citybake dump` | Same, viewer reader | Source tables by rows | 63's two readers agree | Non-Parquet files |
|---|---|---|---|---|---|
| final-point | 1 002 of 1 002 equal | 1 002 of 1 002 equal | 500 of 500 equal | 1 002 of 1 002 | 530 = 530 files, none only on one side; `NOTICE.txt`, `set.json`, `*.ids.tsv` and every other text file equal; 2 892 JSON leaves differ |
| final-grid | 726 of 726 equal | 726 of 726 equal | 605 of 605 equal | 726 of 726 | 614 = 614 files; text files equal; 2 476 JSON leaves differ |

With the three keys kept, every city and terrain dump of final-point differed (1 002 of 1 002, first run). The JSON leaves that differ, all in reports: hashes and sizes (`file/sha256`, `file/bytes`, `bytes/total|largest|median|smallest`, `sizes/file_bytes`, `header_bytes`, `side_files_bytes`, `bytes_per_km2`, `bytes_per_building`, `bytes_per_building_vertex`, `bytes_per_line_vertex`, `sizes/tiles/*_bytes`, `sizes/layers/<layer>/columns/<column>/raw|stored`) and run figures (`total_seconds`, `steps_seconds/*`, `measured/*`, `memory/*`, `chunks/[]/total_seconds|memory/*`). No count, row or message differs.

Bytes, 60 / 63 (percent); "other" is ids, notices, set.json and reports:

| final-point unit | city before / after (%) | terrain | sources | other | whole set |
|---|---|---|---|---|---|
| bangkok (tiles) | 7167346 / 6739956 (-6.0) | 1608857 / 1597190 (-0.7) | 972872 / 963026 (-1.0) | 14068801 / 14068789 (-0.0) | 23817876 / 23368961 (-1.9) |
| boston (tiles) | 6090542 / 5685670 (-6.6) | 2165256 / 2153358 (-0.5) | 575794 / 568622 (-1.2) | 9168730 / 9168721 (-0.0) | 18000322 / 17576371 (-2.4) |
| kamikochi (joined) | 446278 / 384436 (-13.9) | 3928673 / 3924622 (-0.1) |  | 93015 / 92949 (-0.1) | 4467966 / 4402007 (-1.5) |
| kamikochi (tiles) | 1605717 / 1418433 (-11.7) | 4364534 / 4352832 (-0.3) | 152603 / 142948 (-6.3) | 155784 / 155728 (-0.0) | 6278638 / 6069941 (-3.3) |
| osaka (tiles) | 9269286 / 8813618 (-4.9) | 1805145 / 1793447 (-0.6) | 1292649 / 1278281 (-1.1) | 19836385 / 19836385 (0.0) | 32203465 / 31721731 (-1.5) |
| tokyo (tiles) | 8747174 / 8296718 (-5.1) | 2590434 / 2578825 (-0.4) | 1105816 / 1091619 (-1.3) | 17798418 / 17798409 (-0.0) | 30241842 / 29765571 (-1.6) |
| **all** | 33326343 / 31338831 (-6.0) | 16462899 / 16400274 (-0.4) | 4099734 / 4044496 (-1.3) | 61121133 / 61120981 (-0.0) | 115010109 / 112904582 (-1.8) |

| final-grid unit | city before / after (%) | terrain | sources | other | whole set |
|---|---|---|---|---|---|
| grid set files |  |  |  | 6075 / 6075 (0.0) | 6075 / 6075 (0.0) |
| strip -72 | 7219870 / 6728173 (-6.8) |  | 683416 / 674792 (-1.3) | 10211396 / 10211396 (0.0) | 18114682 / 17614361 (-2.8) |
| strip 100 | 8487599 / 7976631 (-6.0) | 1928147 / 1914040 (-0.7) | 1169307 / 1157453 (-1.0) | 16269006 / 16269008 (0.0) | 27854059 / 27317132 (-1.9) |
| strip 135 | 11069340 / 10526168 (-4.9) |  | 1585748 / 1568639 (-1.1) | 23601553 / 23601553 (0.0) | 36256641 / 35696360 (-1.5) |
| strip 137 | 1849384 / 1636576 (-11.5) |  | 184286 / 172583 (-6.4) | 101466 / 101466 (0.0) | 2135136 / 1910625 (-10.5) |
| strip 139 | 10606663 / 10066715 (-5.1) |  | 1340925 / 1323975 (-1.3) | 20943516 / 20943516 (0.0) | 32891104 / 32334206 (-1.7) |
| strip reports |  |  |  | 1421714 / 1421559 (-0.0) | 1421714 / 1421559 (-0.0) |
| **all** | 39232856 / 36934263 (-5.9) | 1928147 / 1914040 (-0.7) | 4963682 / 4897442 (-1.3) | 72554726 / 72554573 (-0.0) | 118679411 / 116300318 (-2.0) |

## 2.4 `parquet` and `arrow-*` 57.3.3 -> 60.2.0 (the owner's decision)

Requirements set to `"60.2.0"` in `Cargo.toml`, `reader/Cargo.toml`, `devkit/Cargo.toml`; `cargo update -p parquet -p arrow-array -p arrow-schema [-p arrow-buffer]` once per lock file (network for this fetch only). Builds with `--locked`: workspace exit 0, reader exit 0, client exit 0.

`parquet` 60.2.0, `src/compression.rs:576-591` (read in the registry): one compressor per codec, created on first use and kept:

```rust
fn compress(&mut self, input_buf: &[u8], output_buf: &mut Vec<u8>) -> Result<()> {
    let offset = output_buf.len();
    let len = zstd::zstd_safe::compress_bound(input_buf.len());
    output_buf.reserve(len);
    let mut cursor = Cursor::new(output_buf);
    cursor.set_position(offset as u64);
    let _written = self
        .compressor
        .get_or_insert_with(|| {
            zstd::bulk::Compressor::new(self.level.compression_level())
                .expect("valid zstd compression level")
        })
        .compress_to_buffer(input_buf, &mut cursor)?;
    Ok(())
}
```

Versions changed (same in all three lock files unless named; licence of each new version read in its `Cargo.toml`):

| Crate | Before | After | Licence of the new version | Why |
|---|---|---|---|---|
| parquet | 57.3.3 | 60.2.0 | Apache-2.0 | the owner's update |
| arrow-array | 57.3.3 | 60.2.0 | Apache-2.0 AND MIT | the update |
| arrow-buffer, arrow-data, arrow-ipc, arrow-schema, arrow-select | 57.3.3 | 60.2.0 | Apache-2.0 | the update |
| arrow-cmp | (none) | 60.2.0 | Apache-2.0 | new dependency of arrow 60 |
| arrow-cast, arrow-ord | 57.3.3 | removed | | no longer used |
| num-bigint | 0.4.8 | 0.5.1 | MIT OR Apache-2.0 | required by 60.2.0 (`0.5`) |
| zstd | 0.13.6 | 0.14.5 (workspace keeps 0.13.6 too, for `devkit`'s own `zstd = "0.13"`) | BSD-3-Clause | parquet 60.2.0 requires `0.14` |
| zstd-safe | 7.4.2 | 8.4.0 (workspace keeps 7.4.2 too) | BSD-3-Clause | required by zstd 0.14.5 |
| hashbrown | 0.16.1 (reader; the workspace and client also had 0.17.2) | 0.17.2 only | MIT OR Apache-2.0 | parquet 60.2.0 requires `0.17` |
| base64 (reader only) | 0.22.1 | 0.23.1 | MIT OR Apache-2.0 | parquet 60.2.0 requires `0.23` |
| atoi, lexical-core, lexical-parse-float, lexical-parse-integer, lexical-util, lexical-write-float, lexical-write-integer, paste | as before | removed | | no longer used |
| reader only: byteorder, integer-encoding, ordered-float, ryu, thrift, uuid | as before | removed | | no longer used |

All new licences are on the allowed list of `licences.toml`. Code changed for 60.2.0: `set_max_row_group_size` became `set_max_row_group_row_count(Option<usize>)` (`native/arrow_writer.rs`: `None`, no limit; `devkit/src/release.rs`); `parquet::format` and `parquet::thrift` are gone, so `native/codec.rs` reads the footer's key-value list with the `thrift` crate (0.23, as before) and rewrites only that list, splicing it in. `map_file_metadata` passes, and now also shows that a header change taken back gives the original file byte for byte (a rewrite through `ParquetMetaDataWriter` failed that: its footer came out 48 bytes shorter).
### 2.4 speed, before any test data (this machine, nothing else running, `data/63/speed-b`)

| Step | 60 (Arrow C++) | 63 on 57.3.3 | 63 on 60.2.0 |
|---|---:|---:|---:|
| point-bake | 15.4 s | 342.6 s | 14 s |
| point-terrain | 45.2 s | 83.4 s | 44.2 s |
| point-join-kamikochi (city and terrain) | 3.4 s | 52.2 s | 3.3 s |
## 3.1 on parquet 60.2.0: fixtures and committed dumps written again (replaces the 3.1 sections above, made on 57.3.3)

`citybake-dev fixtures testdata`: exit 0, 62 files. The 28 committed dumps written again by `citybake dump` from the file beside each (`data/63/redump.ps1`): 23 changed; the 5 unchanged belong to the files the devkit writes byte by byte. Every differing line (`git diff -U0`, `data/63/dump-keys-3.1.txt`) is a row group's byte range or checksum in the header:

| Key | Lines removed | Lines added |
|---|---:|---:|
| `header row_groups.<n>.crc32` | 56 | 56 |
| `header row_groups.<n>.length` | 56 | 56 |
| `header row_groups.<n>.start` | 33 | 33 |
| any other key | 0 | 0 |

53 of the 61 committed `.parquet` changed (the 8 unchanged: the byte-by-byte files `damaged/tile_handmade-*` (3), `golden/handmade.city`, `golden/handmade.terrain`, `golden/tile_handmade.city`, `golden/tile_west.terrain`, `reader/empty_group.city`). Bytes:

| File | Before | After | % |
|---|---:|---:|---:|
| `damaged/graph-node-alone.city.parquet` | 5097 | 4635 | -9.1 |
| `damaged/graph-node-gap.city.parquet` | 5465 | 4967 | -9.1 |
| `damaged/graph-node-lengths.city.parquet` | 5465 | 4968 | -9.1 |
| `damaged/graph-node-negative.city.parquet` | 5470 | 4972 | -9.1 |
| `damaged/graph-node-order.city.parquet` | 5464 | 4966 | -9.1 |
| `damaged/graph-node-outside.city.parquet` | 5464 | 4966 | -9.1 |
| `damaged/heights-wrong.city.parquet` | 4958 | 4478 | -9.7 |
| `damaged/infrastructure-line-in-land-use.city.parquet` | 5351 | 4635 | -13.4 |
| `damaged/infrastructure-point-and-line.city.parquet` | 3788 | 3423 | -9.6 |
| `damaged/joined-blocks-across-tiles.city.parquet` | 35505 | 29577 | -16.7 |
| `damaged/joined-both-objects.city.parquet` | 35584 | 29656 | -16.7 |
| `damaged/joined-extent-off-tiles.city.parquet` | 35505 | 29577 | -16.7 |
| `damaged/spans-outside.city.parquet` | 4953 | 4472 | -9.7 |
| `damaged/terrain-two-elevations.city.parquet` | 11354 | 9471 | -16.6 |
| `damaged/tile_anchors-anchors-too-few.city.parquet` | 6076 | 5478 | -9.8 |
| `damaged/tile_anchors-corner-disagrees.city.parquet` | 6088 | 5490 | -9.8 |
| `damaged/tile_anchors-distance-below.city.parquet` | 6087 | 5489 | -9.8 |
| `damaged/tile_anchors-extent-disagrees.city.parquet` | 6088 | 5490 | -9.8 |
| `damaged/tile_anchors-field-without-end.city.parquet` | 6004 | 5434 | -9.5 |
| `damaged/tile_anchors-key-without-distance.city.parquet` | 6082 | 5484 | -9.8 |
| `damaged/tile_anchors-none-with-a-point.city.parquet` | 6088 | 5490 | -9.8 |
| `damaged/tile_anchors-row-cut-at-both-ends.city.parquet` | 6088 | 5490 | -9.8 |
| `damaged/tile_anchors-row-past-the-layer.city.parquet` | 6088 | 5490 | -9.8 |
| `damaged/tile_anchors-rows-out-of-order.city.parquet` | 6091 | 5493 | -9.8 |
| `damaged/tile_grid-corner-disagrees.city.parquet` | 16917 | 14372 | -15 |
| `damaged/tile_grid-extent-disagrees.city.parquet` | 16917 | 14372 | -15 |
| `damaged/tile_grid-key-without-distance.city.parquet` | 16912 | 14368 | -15 |
| `damaged/tile_point-corner-disagrees.city.parquet` | 18548 | 15785 | -14.9 |
| `damaged/tile_point-extent-disagrees.city.parquet` | 18545 | 15782 | -14.9 |
| `damaged/tile_point-key-without-distance.city.parquet` | 18546 | 15783 | -14.9 |
| `golden/buildings.city.parquet` | 4427 | 3988 | -9.9 |
| `golden/full.city.parquet` | 9414 | 7716 | -18 |
| `golden/full.terrain.parquet` | 4310 | 3860 | -10.4 |
| `golden/graph.city.parquet` | 5465 | 4967 | -9.1 |
| `golden/green.city.parquet` | 4943 | 4258 | -13.9 |
| `golden/infrastructure.city.parquet` | 3779 | 3413 | -9.7 |
| `golden/joined.city.parquet` | 35505 | 29577 | -16.7 |
| `golden/land_use.city.parquet` | 5091 | 4406 | -13.5 |
| `golden/road_points.city.parquet` | 6181 | 5364 | -13.2 |
| `golden/segments.city.parquet` | 4956 | 4474 | -9.7 |
| `golden/terrain.city.parquet` | 11350 | 9466 | -16.6 |
| `golden/tile_anchors.city.parquet` | 6088 | 5490 | -9.8 |
| `golden/tile_anchors.terrain.parquet` | 2723 | 2608 | -4.2 |
| `golden/tile_east.terrain.parquet` | 2279 | 2167 | -4.9 |
| `golden/tile_graph.city.parquet` | 6467 | 5846 | -9.6 |
| `golden/tile_grid.city.parquet` | 16917 | 14372 | -15 |
| `golden/tile_grid.terrain.parquet` | 2599 | 2485 | -4.4 |
| `golden/tile_point.city.parquet` | 18549 | 15786 | -14.9 |
| `golden/tile_point.terrain.parquet` | 2292 | 2180 | -4.9 |
| `golden/walls.city.parquet` | 3952 | 3579 | -9.4 |
| `golden/water.city.parquet` | 4986 | 4303 | -13.7 |
| `reader/signed_lines.city.parquet` | 6011 | 5374 | -10.6 |
| `reader/snapshot_tile.city.parquet` | 6103 | 5505 | -9.8 |
| **53 files** | 510975 | 441237 | -13.6 |

## 3.2 on parquet 60.2.0 (replaces the 3.2 section above, made on 57.3.3)

`CITYBAKE_RECORD=1 cargo test --locked --release -p citybake-devkit --test bake_cases`: exit 0, 9 s (the test itself 7.8 s; on 57.3.3 168.9 s). Compared with the base commit (`data/63/cmp-expected-60-v.txt`): 46 files, 11 955 differing leaves, 0 keys added or removed. Every one is a hash or a size:

| Key (leaf) | Leaves |
|---|---:|
| `files/<path>`: SHA-256 of `*.city.parquet` / `*.sources.parquet` / `*.terrain.parquet` / `*.extras.parquet` | 771 / 751 / 151 / 24 |
| `file/sha256`, `file/bytes` (joined files) | 4, 4 |
| `sizes/file_bytes`, `header_bytes`, `side_files_bytes` | 74, 74, 54 |
| `sizes/bytes_per_km2`, `bytes_per_building`, `bytes_per_building_vertex`, `bytes_per_line_vertex` | 74, 36, 36, 52 |
| `sizes/tiles/largest_bytes`, `median_bytes`, `smallest_bytes` | 54 each |
| `sizes/layers/<layer>/raw`, `stored` (per layer) | 226 each |
| `sizes/layers/<layer>/columns/<column>/raw`, `stored` | 4 602 each |
| `terrain.report.json bytes/total`, `largest`, `median`, `smallest` | 8 each |

No `NOTICE.txt`, `set.json`, `*.ids.tsv` or report hash changed, and no count, row, figure or message.
## 4.2 on parquet 60.2.0 (replaces the 4.2 section above, made on 57.3.3)

- `tools/get-native-deps.ps1` with every download logged, `.tools/arrow` still aside: 0 addresses fetched (`.tools/duckdb` complete); its addresses are DuckDB's release and source and the two licence texts' repositories (as above); none is a package index.
- Builds of 2.4 with `--locked`, in the order client, workspace, reader. Staging, each in a fresh `powershell.exe` (5.1): baker exit 0, reader exit 0, desktop exit 0.
- No `arrow.dll`, `parquet.dll`, `msvcp140*` or `vcruntime140*` in any package. `dumpbin /dependents` of the 7 `.exe`/`.dll` (`data/63/imports-4.2-60.tsv`): 59 imports, each `duckdb.dll` of the same package or a Windows library (the same libraries as in the table above); 0 other.
- Apache Arrow's `NOTICE.txt` (owed for DuckDB's nanoarrow and ADBC code) is in every package as `licenses/parquet-60.2.0/NOTICE.txt`.

| Package (bytes) | Before | Files | After | Files | Change | % |
|---|---:|---:|---:|---:|---:|---:|
| baker (`data/62/citybake` -> `data/63/citybake`) | 135 798 681 | 515 | 105 318 190 | 488 | -30 480 491 | -22.4 |
| reader (`dist/reader`, staged 19 Dec -> `data/63/reader`) | 12 307 699 | 147 | 7 363 004 | 118 | -4 944 695 | -40.2 |
| desktop folder (`releases/61` -> `releases/63`) | 127 158 596 | 560 | 97 625 157 | 562 | -29 533 439 | -23.2 |
| desktop ZIP | 48 044 322 | | 37 831 599 | | -10 212 723 | -21.3 |

| File | Before | After |
|---|---:|---:|
| `citybake.exe` | 20 634 112 | 19 089 408 |
| `citybake_native.dll` | 20 730 880 | 19 179 008 |
| `worldmaps_reader.dll` | 11 429 888 | 6 730 752 |
| `worldmaps_client.dll` | 21 460 480 | 19 929 600 |
| `arrow.dll` + `parquet.dll` | 26 460 672 | 0 |
| baker's `msvcp140-<hash>` files | 587 112 | 0 |
| desktop `msvcp140.dll`, `vcruntime140.dll`, `vcruntime140_1.dll` | 732 064 | 0 |
## 5.2 Seams (on 60.2.0)

| Grid folder | Strips | Tiles | Borders checked | Failing | Cut ends checked | Failures |
|---|---:|---:|---:|---:|---:|---:|
| `data/63/final-grid/grid` | 5 | 605 | 1 100 | 0 | 53 678 | 0 |
| `data/63/final-grid48/baked/grid` | 5 | 605 | 1 100 | 0 | 53 678 | 0 |
| `data/63/final-grid48/baked-gsi/grid` | 3 | 363 | 660 | 0 | 28 970 | 0 |

Outputs: `data/63/seams-*.txt` and `.json`.
## 5.1 on parquet 60.2.0: the five areas, three modes (replaces the partial 5.1 above, made on 57.3.3)

`data/63/final.ps1` (`data/60/final.ps1` with `data/60` paths set to `data/63`), nothing else running; 57.3.3's folders moved to `data/63/final-57/`. Step times, this machine:

| Step | 60 (Arrow C++) | 63 (parquet 60.2.0) | 63 / 60 |
|---|---:|---:|---:|
| point-bake | 15.4 s | 13.5 s | 0.88 |
| point-terrain | 45.2 s | 44.2 s | 0.98 |
| point-join-kamikochi | 3.4 s | 3.2 s | 0.94 |
| grid-bake | 17.9 s | 15.7 s | 0.88 |
| grid-terrain (exit 1 in both: Boston's terrain fetch lacks tile 15/9921/12119) | 15.2 s | 14.9 s | 0.98 |
| g48-bake | 17.7 s | 15.7 s | 0.89 |
| g48-terrain | 21.1 s | 21.2 s | 1.00 |
| g48-bake-gsi | 10.6 s | 9.3 s | 0.88 |
| g48-terrain-gsi | 33.4 s | 42.8 s | 1.28 |
| g48-join-bangkok | 10.5 s | 10.1 s | 0.96 |
| g48-join-boston | 7.7 s | 7.5 s | 0.97 |
| g48-join-kamikochi | 4.0 s | 3.8 s | 0.95 |
| g48-join-osaka | 13.1 s | 12.8 s | 0.98 |
| g48-join-tokyo | 11.5 s | 11.1 s | 0.97 |
| **all** | 226.7 s | 225.8 s | 1.00 |

No step took more than twice its time in change 60 (the largest ratio 1.28, g48-terrain-gsi).

Content against `data/60/final-*`: city and terrain dumps by `citybake dump` and by the viewer's reader (`dump.mjs`'s calls), with the three byte-derived header keys `header row_groups.<n>.start`, `.length`, `.crc32` left out (no other key of a dump depends on the bytes); source tables by their rows decoded with hyparquet; the other files by keys and text (`data/63/cmp/`). Both dumps of the data/60 side were made again with this build.

| Mode | City + terrain dumps, `citybake dump` | Same, viewer reader | Source tables by rows | 63's two readers agree | Non-Parquet files |
|---|---|---|---|---|---|
| final-point | 1 002 of 1 002 equal | 1 002 of 1 002 equal | 500 of 500 | 1 002 of 1 002 | 530 = 530; text files (`NOTICE.txt`, `*.ids.tsv`) equal; `set.json` equal; 2 892 report leaves differ |
| final-grid | 726 of 726 equal | 726 of 726 equal | 605 of 605 | 726 of 726 | 614 = 614; text equal; 2 476 report leaves differ |
| final-grid48 | 1 583 of 1 583 equal | 1 583 of 1 583 equal | 968 of 968 | 1 583 of 1 583 | 1 012 = 1 012; text equal; 6 312 report leaves differ |

The report leaves that differ are hashes and sizes (`file/sha256`, `file/bytes`, `bytes/total|largest|median|smallest`, `sizes/file_bytes`, `header_bytes`, `side_files_bytes`, `bytes_per_*`, `sizes/tiles/*_bytes`, `sizes/layers/<layer>/raw|stored`, `sizes/layers/<layer>/columns/<column>/raw|stored`) and run figures (`total_seconds`, `steps_seconds/*`, `measured/*`, `memory/*`, `chunks/[]/total_seconds|memory/*`). No count, row or message differs.

Bytes, 60 / 63 (percent); "other" is ids, notices, `set.json` and reports:

| final-point unit | city before / after (%) | terrain | sources | other | whole set |
|---|---|---|---|---|---|
| bangkok (tiles) | 7167346 / 6744091 (-5.9) | 1608857 / 1597673 (-0.7) | 972872 / 963686 (-0.9) | 14068801 / 14068777 (-0.0) | 23817876 / 23374227 (-1.9) |
| boston (tiles) | 6090542 / 5690127 (-6.6) | 2165256 / 2154058 (-0.5) | 575794 / 566706 (-1.6) | 9168730 / 9168711 (-0.0) | 18000322 / 17579602 (-2.3) |
| kamikochi (joined) | 446278 / 384154 (-13.9) | 3928673 / 3924801 (-0.1) |  | 93015 / 92944 (-0.1) | 4467966 / 4401899 (-1.5) |
| kamikochi (tiles) | 1605717 / 1416852 (-11.8) | 4364534 / 4353345 (-0.3) | 152603 / 142949 (-6.3) | 155784 / 155727 (-0.0) | 6278638 / 6068873 (-3.3) |
| osaka (tiles) | 9269286 / 8826486 (-4.8) | 1805145 / 1793946 (-0.6) | 1292649 / 1279202 (-1.0) | 19836385 / 19836382 (-0.0) | 32203465 / 31736016 (-1.5) |
| tokyo (tiles) | 8747174 / 8308757 (-5.0) | 2590434 / 2579245 (-0.4) | 1105816 / 1092519 (-1.2) | 17798418 / 17798398 (-0.0) | 30241842 / 29778919 (-1.5) |
| **all** | 33326343 / 31370467 (-5.9) | 16462899 / 16403068 (-0.4) | 4099734 / 4045062 (-1.3) | 61121133 / 61120939 (-0.0) | 115010109 / 112939536 (-1.8) |

| final-grid unit | city before / after (%) | terrain | sources | other | whole set |
|---|---|---|---|---|---|
| grid set files |  |  |  | 6075 / 6075 (0.0) | 6075 / 6075 (0.0) |
| strip -72 | 7219870 / 6736931 (-6.7) |  | 683416 / 672460 (-1.6) | 10211396 / 10211396 (0.0) | 18114682 / 17620787 (-2.7) |
| strip 100 | 8487599 / 7982877 (-5.9) | 1928147 / 1914600 (-0.7) | 1169307 / 1158084 (-1.0) | 16269006 / 16269014 (0.0) | 27854059 / 27324575 (-1.9) |
| strip 135 | 11069340 / 10540136 (-4.8) |  | 1585748 / 1569448 (-1.0) | 23601553 / 23601553 (0.0) | 36256641 / 35711137 (-1.5) |
| strip 137 | 1849384 / 1634833 (-11.6) |  | 184286 / 172585 (-6.3) | 101466 / 101466 (0.0) | 2135136 / 1908884 (-10.6) |
| strip 139 | 10606663 / 10083744 (-4.9) |  | 1340925 / 1324808 (-1.2) | 20943516 / 20943516 (0.0) | 32891104 / 32352068 (-1.6) |
| strip reports |  |  |  | 1421714 / 1421516 (-0.0) | 1421714 / 1421516 (-0.0) |
| **all** | 39232856 / 36978521 (-5.7) | 1928147 / 1914600 (-0.7) | 4963682 / 4897385 (-1.3) | 72554726 / 72554536 (-0.0) | 118679411 / 116345042 (-2.0) |

| final-grid48/baked unit | city before / after (%) | terrain | sources | other | whole set |
|---|---|---|---|---|---|
| bangkok (joined) | 5434072 / 5276217 (-2.9) | 1474249 / 1468939 (-0.4) |  | 16567023 / 16566923 (-0.0) | 23475344 / 23312079 (-0.7) |
| boston (joined) | 4246488 / 4093099 (-3.6) | 2113929 / 2110052 (-0.2) |  | 10211576 / 10211475 (-0.0) | 16571993 / 16414626 (-0.9) |
| grid set files |  |  |  | 7442 / 7442 (0.0) | 7442 / 7442 (0.0) |
| strip -72 | 7219870 / 6736931 (-6.7) | 2628930 / 2615385 (-0.5) | 683416 / 672460 (-1.6) | 10214267 / 10214268 (0.0) | 20746483 / 20239044 (-2.4) |
| strip 100 | 8487599 / 7982877 (-5.9) | 1928147 / 1914600 (-0.7) | 1169307 / 1158084 (-1.0) | 16269006 / 16269006 (0.0) | 27854059 / 27324567 (-1.9) |
| strip 135 | 11069340 / 10540136 (-4.8) |  | 1585748 / 1569448 (-1.0) | 23601553 / 23601553 (0.0) | 36256641 / 35711137 (-1.5) |
| strip 137 | 1849384 / 1634833 (-11.6) |  | 184286 / 172585 (-6.3) | 101466 / 101466 (0.0) | 2135136 / 1908884 (-10.6) |
| strip 139 | 10606663 / 10083744 (-4.9) |  | 1340925 / 1324808 (-1.2) | 20943516 / 20943516 (0.0) | 32891104 / 32352068 (-1.6) |
| strip reports |  |  |  | 1421713 / 1421530 (-0.0) | 1421713 / 1421530 (-0.0) |
| **all** | 48913416 / 46347837 (-5.2) | 8145255 / 8108976 (-0.4) | 4963682 / 4897385 (-1.3) | 99337562 / 99337179 (-0.0) | 161359915 / 158691377 (-1.7) |

| final-grid48/baked-gsi unit | city before / after (%) | terrain | sources | other | whole set |
|---|---|---|---|---|---|
| grid set files |  |  |  | 7407 / 7407 (0.0) | 7407 / 7407 (0.0) |
| kamikochi (joined) | 472980 / 409116 (-13.5) | 4730267 / 4724968 (-0.1) |  | 100886 / 100822 (-0.1) | 5304133 / 5234906 (-1.3) |
| osaka (joined) | 7786893 / 7622638 (-2.1) | 1626738 / 1622190 (-0.3) |  | 24187848 / 24187729 (-0.0) | 33601479 / 33432557 (-0.5) |
| strip 135 | 11069340 / 10540136 (-4.8) | 2167689 / 2154149 (-0.6) | 1585748 / 1569448 (-1.0) | 23604809 / 23604809 (0.0) | 38427586 / 37868542 (-1.5) |
| strip 137 | 1849384 / 1634833 (-11.6) | 5266104 / 5252565 (-0.3) | 184286 / 172585 (-6.3) | 104759 / 104760 (0.0) | 7404533 / 7164743 (-3.2) |
| strip 139 | 10606663 / 10083744 (-4.9) | 3146638 / 3133111 (-0.4) | 1340925 / 1324808 (-1.2) | 20946807 / 20946807 (0.0) | 36041033 / 35488470 (-1.5) |
| strip reports |  |  |  | 838949 / 838849 (-0.0) | 838949 / 838849 (-0.0) |
| tokyo (joined) | 7289724 / 7126190 (-2.2) | 2463331 / 2458025 (-0.2) |  | 21329182 / 21329084 (-0.0) | 31082237 / 30913299 (-0.5) |
| **all** | 39074984 / 37416657 (-4.2) | 19400767 / 19345008 (-0.3) | 3110959 / 3066841 (-1.4) | 91120647 / 91120267 (-0.0) | 152707357 / 150948773 (-1.2) |

## 5.3 `data/baked` (on 60.2.0)

The five areas' folders and `<area>.*` files (40 items) moved to `data/baked-before/63-rust-parquet-writer/`; `data/63/final-point/<area>` and Kamikochi's joined files copied in; `citybake join bangkok boston osaka tokyo --ids --settings bake.toml --baked-dir data/baked`: exit 0, 44 s. Checks (`data/63/check-5.3.txt`): each joined file's `citybake dump` against the moved file's, without the three byte-derived header keys (with them every pair differs, as expected); `node viewer/tools/dump.mjs --bases`:

| Area | City dump equal | Terrain dump equal | City bytes before -> after | Terrain bytes before -> after | `--bases` |
|---|---|---|---|---|---|
| bangkok | yes | yes | 4 770 539 -> 4 614 072 (-3.3 %) | 1 242 133 -> 1 238 261 (-0.3 %) | exit 0, 0 of 142 979 vertices over 0.01 m |
| boston | yes | yes | 3 751 753 -> 3 604 732 (-3.9 %) | 1 752 226 -> 1 748 347 (-0.2 %) | exit 0, 0 of 183 009 over |
| kamikochi | yes | yes | 446 278 -> 384 154 (-13.9 %) | 3 928 673 -> 3 924 801 (-0.1 %) | exit 0, 0 of 7 144 over |
| osaka | yes | yes | 6 668 100 -> 6 511 002 (-2.4 %) | 1 365 741 -> 1 361 857 (-0.3 %) | exit 0, 0 of 187 688 over |
| tokyo | yes | yes | 6 144 405 -> 5 983 036 (-2.6 %) | 2 039 211 -> 2 035 323 (-0.2 %) | exit 0, 0 of 227 420 over |
### 6.1, the corrected verify

`git grep -n -i -E 'arrow c\+\+|arrow_bridge|pyarrow|arrow\.dll|parquet\.dll|msvcp140|vcruntime' -- ':(glob)docs/*.md' README.md native/START.md native/USAGE.md reader/README.md`: exit 1, nothing found. The dated reports under `docs/reports/` keep what they recorded. After 2.4 also `docs/city-file.md` and `docs/bake.md` say how `rewrite_header` now works (only the footer's key-value pairs and its length written again, every other byte kept).
## 7.1 Checks (once, code final, after `tools/native-env.ps1`, through `cmd /c`)

| Check | Exit | Time | Result |
|---|---:|---:|---|
| `cargo fmt --check` | 0 | 1 s | |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 14 s | no warning |
| `cargo test --workspace --locked --release` | 0 | 72 s | 111 passed, 0 failed, 1 ignored (`acquire::tests::public_release`, network, ignored by design) |
| `cargo test --locked --release --manifest-path reader/Cargo.toml` | 0 | 3 s | 14 passed |
| `node --test "viewer/**/*.test.mjs"` | 0 | 4 s | 478 of 478 |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | 0 | 2 s | 2 of 2 |

(An earlier `cargo fmt --check` on 57.3.3 code failed once on `native/tests.rs` and was fixed by `cargo fmt`; the run above is the one on the final code.)

## 7.2 Not tested

- A Windows machine without the Visual C++ Redistributable: the packages were not run on one; `dumpbin /dependents` of every `.exe` and `.dll` was checked instead (4.2).
- The files written on Linux: postponed by the project's rules; no WSL or Linux build.
- The named views of the visual acceptance list: not shot here; `64-interim-release-check` shoots them. The drawn content is shown equal by the dumps of both readers (5.1, 5.3), not by pictures.
- `tools/get-native-deps.ps1` into an empty `.tools/`: it ran with `.tools/arrow` aside only and fetched nothing, `.tools/duckdb` being complete; the addresses it can fetch were read in the script.
- The staged packages were not started (no bake, panel or desktop window from `data/63/citybake`, `data/63/reader` or the ZIP); their files and imports were checked.
- Arrow C++'s own ZSTD default level for source tables (in `compression_zstd.cc`, not in the wheel) was not read; the crate's default, 1, was.
- The reader package's size "before" is `dist/reader` (staged 19 December), not a package staged by change 62.