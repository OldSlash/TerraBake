# Game tile measurements

## Reader
On Windows x64 the release reader example opened 100 saved 1 km Tokyo city tiles in filename order from the same drive. Each mask ran in its own process. Pass zero includes startup effects and the operating system file cache was not flushed. The next column uses the median of the five subsequent passes. Other builds ran on this host. Peak working set is the maximum Windows process peak observed by polling at 5 ms intervals. Byte counts are logical reads at the file interface. They exclude companion files, disk prefetch and managed copies.

| Request | Rows | Bytes | First pass ms | Repeat ms | Peak bytes |
|---|---:|---:|---:|---:|---:|
| All city layers | 339703 | 8624261 | 1177.489 | 879.329 | 13062144 |
| Segments | 78674 | 3523596 | 467.967 | 315.009 | 10117120 |

Build the measure example with the reader manifest and pass mask 2047 or 2 followed by the same sorted paths. These observations describe a desktop Rust decode, with different amounts of output for each mask. They do not predict Unity frame time.

The synthetic reference generator compares Python and Node dumps and records full byte counts and dump hashes. Its empty, mixed and graph inputs occupy 2045, 18549 and 6467 bytes. Both readers rejected the 18549-byte payload mutation. The selective reader checks metadata for all groups, then verifies CRCs only on the groups it returns. Use the full validator for publication.
## Initial Windows x64 packaging

After the reader split the isolated package had one project DLL (11,183,104 bytes) and the full package had eight DLLs totalling 110,897,296 bytes. These are unpacked DLL file sizes from that build, excluding notices and examples. Windows import inspection showed system and Visual C++ runtime imports only for the separate reader. The smoke tests exercised mixed tiles, a polygon with a hole, road graph keys, failure, cancellation and repeated release in a C# host and through the C API.

## Overture transfer

Run `python native/tests/metadata_http.py target/map-full/citybake-rs.exe` on the local ten-object fixture. The pre-change baseline for one tile transferred 38,412 footer bytes during planning and 38,412 again for every fetch. After the change planning still reads 38,412. Both following fetches report ten hits and zero metadata bytes. The first group transfer is 8,344 bytes including the five-byte HTTP 503 body. The repeat transfers 8,339. The server counts agree. After the credit-line encoding fix, tile SHA-256 starts with `8ecbb11c1029` in every cold and warm case. Renaming, resizing, a different release or origin, a changed strong ETag at equal length, damaged entries and missing validators all cause fresh reads.

The cold estimate still uses serialized metadata and compressed column lengths. Rust counts actual range response body chunks including failures. Suffix over-read counts as metadata, including data pages in small files. Listing, headers, TLS and catalog traffic are excluded. Python counts bytes returned by Arrow, including repeated calls, but cannot observe internal SDK retries. It retains the whole suffix to satisfy Arrow reads. The Python fixture uses a versioned input stream, a 65,536-byte cold suffix and zero repeated metadata bytes. Live S3 behaviour depends on the SDK exposing a strong ETag.

Entries in `<data-root>/source-footers` survive runs until manually evicted. World jobs share the world data root. Native and Python entries use separate extensions. Each entry is scoped to full object path, size and strong ETag, digest checked, range checked and atomically replaced. Re-listing remote files takes precedence over saved planning summaries. Local test folders retain their offline planning summaries. Use another data root for a different local mirror. Entries larger than 128 MiB bypass persistent caching.

## Border checks

No saved pair for strip 139 at (-1,998) and (0,998) was present. Checked the Python and Rust grids in `data/native-bench/bpar-gridcity` independently. Each had 121 tiles, 220 internal borders, 44 open borders, 726 checked ends, 69 open ends, 20 matching elevated anchors and zero failures. The six-tile `bpar-gridterrain3/rs` grid had seven internal and ten open borders with zero failures. The synthetic 0.9 m displacement reports the two tiles, key, layer and both integer positions. No tolerance change.

`native/tests/deck_orders.py` runs the six-tile bridge in Python and Rust jointly and in two piece orders with a stop after the first piece. All six runs match the reference row-group checksums, tile coordinates, spans, heights and resolved anchor metadata. Each checks seven borders and four anchors with ten open borders and no failures. An early whole-file difference came from an incorrectly encoded copyright symbol in the native credit line. After correcting it the test also requires full byte equality across all six runs.

## Optional fields

The four-tile synthetic CLI fixture in `native/tests/extras_parity.py` uses five segment rows, including an unnamed road and a split road, three buildings, one point on the shared edge and one point inside a building. Each single-field cost includes a complete companion footer per tile. The all-fields measurement shares those footers. Sizes exclude the existing city, sources and notice files.

| Enabled fields | Added bytes over four tiles | Observed / total |
|---|---:|---:|
| None | 0 | |
| Street names | 4,629 | 4 / 5 |
| Places | 5,077 | 2 / 2 |
| Roof shape | 4,290 | 1 / 3 |
| Facade material | 4,291 | 0 / 3, column absent |
| Floors | 4,258 | 1 / 3 |
| All | 9,615 | |

On 100 point-mode tiles from the local Kamikōchi extract of 2026-11-18.0 the base city files totalled 1,606,478 bytes in both modes. The 100 companions added 349,862 bytes (21.8% of city bytes). The added files include 175 Places, names for 79 of 547 segment rows, two observed roofs, zero observed facades and 13 observed floor counts among 62 buildings. With each setting combination, the synthetic companion outputs agree between engines and full and independent field reads agree in Python, Rust and JavaScript. Both real-data distributions passed SHA-256 comparisons for every city file, source file, companion, set descriptor and notice. Run reports include timings and are excluded from that byte comparison.

### Cost of each field on the five test areas

Measured on 19 December 2026 on this Windows x64 host with the native baker built from `5bb5ff9`, point mode, 100 tiles of 1 km per area, local extracts of Overture `2026-11-18.0`: one bake per area with no field, then one with each of the nine fields on alone and one with all on. Bytes added are the companions (`*.extras.parquet`, 100 per area in every case) and the growth of `NOTICE.txt`; the city files are the same in every case. The whole set is every file of the area's set baked with no field (city, sources and terrain tiles, set descriptor, notices), run reports left out. Known and total values are the non-null and all rows of each field, summed over the 100 companions as the native reader decodes them. For `street_names`, `places`, `roof_shape`, `facade_material` and `num_floors` the reference baker's bakes of the same settings equal the native ones byte for byte (500 companions per field, with every city, source, set and notice file).

| Area | City bytes | Whole set bytes |
|---|---:|---:|
| Bangkok | 7,161,063 | 9,753,565 |
| Boston | 6,083,428 | 8,835,717 |
| Kamikōchi | 1,606,478 | 6,135,597 |
| Osaka | 9,267,238 | 12,376,474 |
| Tokyo | 8,740,546 | 12,449,532 |

| Area | Field | Bytes added | % of city | % of whole set | Known / total |
|---|---|---:|---:|---:|---:|
| Bangkok | street_names | 1,018,696 | 14.23 | 10.44 | 15,354 / 47,249 |
| Bangkok | places | 6,248,373 | 87.25 | 64.06 | 108,050 / 108,050 |
| Bangkok | roof_shape | 270,964 | 3.78 | 2.78 | 79 / 191,791 |
| Bangkok | facade_material | 270,707 | 3.78 | 2.78 | 5 / 191,791 |
| Bangkok | num_floors | 291,751 | 4.07 | 2.99 | 17,541 / 191,791 |
| Bangkok | building_names | 293,059 | 4.09 | 3.00 | 6,673 / 191,791 |
| Bangkok | speed_limits | 442,934 | 6.19 | 4.54 | 9,735 / 47,249 |
| Bangkok | prohibited_transitions | 655,188 | 9.15 | 6.72 | 859 / 47,249 |
| Bangkok | operating_status | 684,006 | 9.55 | 7.01 | 208 / 108,050 |
| Bangkok | all nine | 9,087,568 | 126.90 | 93.17 | each field as in its own row |
| Boston | street_names | 794,078 | 13.05 | 8.99 | 17,147 / 60,469 |
| Boston | places | 3,658,397 | 60.14 | 41.40 | 51,875 / 51,875 |
| Boston | roof_shape | 544,685 | 8.95 | 6.16 | 6,240 / 73,287 |
| Boston | facade_material | 523,483 | 8.61 | 5.92 | 758 / 73,287 |
| Boston | num_floors | 594,672 | 9.78 | 6.73 | 10,491 / 73,287 |
| Boston | building_names | 571,210 | 9.39 | 6.46 | 2,894 / 73,287 |
| Boston | speed_limits | 541,474 | 8.90 | 6.13 | 14,262 / 60,469 |
| Boston | prohibited_transitions | 459,560 | 7.55 | 5.20 | 770 / 60,469 |
| Boston | operating_status | 2,134,195 | 35.08 | 24.15 | 41,610 / 51,875 |
| Boston | all nine | 8,742,752 | 143.71 | 98.95 | each field as in its own row |
| Kamikōchi | street_names | 138,585 | 8.63 | 2.26 | 79 / 547 |
| Kamikōchi | places | 229,341 | 14.28 | 3.74 | 175 / 175 |
| Kamikōchi | roof_shape | 121,064 | 7.54 | 1.97 | 2 / 62 |
| Kamikōchi | facade_material | 121,516 | 7.56 | 1.98 | 0 / 62 |
| Kamikōchi | num_floors | 120,857 | 7.52 | 1.97 | 13 / 62 |
| Kamikōchi | building_names | 124,254 | 7.73 | 2.03 | 28 / 62 |
| Kamikōchi | speed_limits | 131,507 | 8.19 | 2.14 | 0 / 547 |
| Kamikōchi | prohibited_transitions | 132,517 | 8.25 | 2.16 | 0 / 547 |
| Kamikōchi | operating_status | 131,322 | 8.17 | 2.14 | 0 / 175 |
| Kamikōchi | all nine | 480,996 | 29.94 | 7.84 | each field as in its own row |
| Osaka | street_names | 981,954 | 10.60 | 7.93 | 10,942 / 72,396 |
| Osaka | places | 5,082,480 | 54.84 | 41.07 | 88,161 / 88,161 |
| Osaka | roof_shape | 228,740 | 2.47 | 1.85 | 529 / 274,233 |
| Osaka | facade_material | 227,056 | 2.45 | 1.83 | 37 / 274,233 |
| Osaka | num_floors | 279,274 | 3.01 | 2.26 | 42,324 / 274,233 |
| Osaka | building_names | 371,688 | 4.01 | 3.00 | 13,574 / 274,233 |
| Osaka | speed_limits | 432,500 | 4.67 | 3.49 | 7,790 / 72,396 |
| Osaka | prohibited_transitions | 692,647 | 7.47 | 5.60 | 997 / 72,396 |
| Osaka | operating_status | 722,966 | 7.80 | 5.84 | 1,039 / 88,161 |
| Osaka | all nine | 7,894,012 | 85.18 | 63.78 | each field as in its own row |
| Tokyo | street_names | 948,374 | 10.85 | 7.62 | 14,681 / 78,678 |
| Tokyo | places | 9,879,922 | 113.04 | 79.36 | 177,680 / 177,680 |
| Tokyo | roof_shape | 272,640 | 3.12 | 2.19 | 816 / 221,782 |
| Tokyo | facade_material | 269,833 | 3.09 | 2.17 | 209 / 221,782 |
| Tokyo | num_floors | 334,268 | 3.82 | 2.68 | 34,026 / 221,782 |
| Tokyo | building_names | 444,780 | 5.09 | 3.57 | 15,656 / 221,782 |
| Tokyo | speed_limits | 439,003 | 5.02 | 3.53 | 9,669 / 78,678 |
| Tokyo | prohibited_transitions | 699,911 | 8.01 | 5.62 | 464 / 78,678 |
| Tokyo | operating_status | 466,325 | 5.34 | 3.75 | 1,835 / 177,680 |
| Tokyo | all nine | 12,634,853 | 144.55 | 101.49 | each field as in its own row |

Every companion carries its own footer and directory, so a field with no value still costs about 1,310 bytes per tile (Kamikōchi's `speed_limits`, `prohibited_transitions` and `operating_status`: about 131,000 bytes over 100 tiles with zero known rows). `places` is the largest field wherever the data has many points; `operating_status` is large in Boston, where 41,610 of 51,875 places have a status.

Reproduce: `bake.toml` copies with the chosen `[extras]` keys, then `target/release/citybake-rs.exe bake bangkok boston kamikochi osaka tokyo --workers 8 --settings <copy> --baked-dir <folder>`, and `citybake-rs.exe bake-terrain` with the same areas into the folder without fields; `python native/tests/byte_parity.py <reference folder> <native folder>` compares the five shared fields; `reader/target/release/examples/extras_dump.exe <city tile> <companion>` prints a companion's values as the native reader decodes them.

Memory for the optional raw lookups grows with the current extracted area or world piece. The disabled path skips that work. Repeated per-step loading on large pieces is a candidate for profiling after the initial game integration. No world-scale, mobile or Unity scene runs were performed. All timings are for this Windows x64 host.

The final reader DLL with typed extras and snapshot pinning is 11,255,296 bytes. The Windows baker package with native publication contains eight DLLs totalling 111,240,336 bytes. A second fixture with a populated facade column preserved the observed brick value in one of three buildings. Tests also exercised the missing-column case separately. Two locally published Kamikōchi snapshots retained identical hashes across their 300 tile files. A local fixture verified that a pinned older dataset still opens, an unknown optional capability can be ignored and an unknown required one is rejected.

## Native publication

The Windows x64 Rust baker ran from a freshly extracted ZIP with only the Windows system directory on PATH. It baked local Overture inputs and published the result. For Kamikochi with all five fields enabled, the SHA-256 values of all 302 files matched the reference snapshot, including the manifest and credits. For Bangkok, Boston, Kamikochi, Osaka and Tokyo with extras disabled, the publisher verified 500 tiles from release `2026-11-18.0`. The 500 city files and 500 source tables matched the working sets byte for byte.

Run `python native/tests/snapshots.py dist/game-baker-rust/citybake-rs.exe` from the repository for the six-tile world test. Python supplies test inputs and the expected bytes. The packaged Rust executable runs the world bake and both publications. The test checks missing and damaged files, a changed building payload with an intact footer, mixed releases, wrong settings, missing credits, displaced bridge cuts, disabled fields and immutable IDs.

The C# tests called `CityBake.PublishAsync` and opened a native snapshot with `MapReader.Pin` in a separate process with only the reader DLL. A separate in-flight check cancelled after three staged files were visible, verified cleanup and reused the same ID to publish 300 tile files. These tests ran outside the Unity editor and player.

## Polygon area checks

The Rust report counts each written source once across chunks. It compares the area held by the output against the whole input area plus an allowance for simplification along the perimeter. The output must also fit within the selected tiles. An isolated run with newly baked sets initially exposed five missing `areas_consistent` fields in the water layer reports. The corrected Rust bake records the measured inputs, held area, perimeter and tile capacity for water, green areas and land use. The three layers matched the Python reference on Kamikochi. On empty layers Rust emits zeros for the held area and perimeter where Python omits those metrics. All ten area report tests passed. The 500 city files, 500 source tables, five set descriptors and five notices matched the previous bake byte for byte.

## Verification and gaps

- The initial repository pytest run reported 1,745 passed, 18 skipped and eight failures. All eight were checked again successfully. Five report checks expected `set.json` in existing local folders containing the older `index.json`. Fresh bakes in a separate output directory passed all five checks after adding the tile count to the native report. The original data was preserved. The hard-link benchmark and child-process shutdown test passed outside the Windows sandbox. The viewer settings fixture was regenerated from the server and passed its comparison. The later runs below used the corrected viewer fixture.
- A full repeat in the working directory passed 1,751 tests, skipped 18 and failed eight. Five working directories still lacked `set.json`. Windows denied the hard-link operation and the sandboxed `tasklist` probe failed. The viewer settings check passed. The eighth failure on this run was a different test. The local HTTP connection closed during a POST with WinError 10053. That test passed in isolation and on both runs with freshly baked sets. The reason for the disconnect remains unknown.
- A separate full suite on five fresh Rust sets initially passed 2,269 tests, skipped 15 and failed the five water report checks. After the Rust area accounting fix, a fresh copy with matching source and raw data hashes and 500 newly baked city tiles passed **2,274 tests with zero failures and 15 skips** in 1,329 seconds. Both fresh-set runs used normal Windows permissions outside the sandbox. Test discovery includes more cases when the baked sets exist. Skips covered unavailable terrain, graph and joined outputs, Kobe inputs and larger fetch margins. The original local data stayed in place.
- Separate synthetic regressions covered disabled settings, observation counts, corrupt and mismatched companions, edge ownership, manifest compatibility, failed or cancelled staging, damaged internal seams, repair and the Python cold/warm Arrow path. The latter test compared all ten raw Parquet hashes after a cold fetch and two post-plan fetches. On the separate real-data conformance run, Python and Node checked the baked files. The initial copy produced one additional Boston WKB parse error which did not recur on the original data or when repeated on another copy. Its cause is unconfirmed.
- The main run skipped tests needing current local set descriptors, joined data, elevation, a larger fetch margin or a Kobe extract. Five freshly baked city sets supplied 500 city tiles for independent verification. The historical Japan strip 139 pair and the large-margin extracts remain unavailable. The public network smoke test stayed disabled. The HTTP fixture and local extracts do not establish live S3 limits or throughput.
- Final checks included 451 Node tests, Rust release tests in both crates, Clippy, Ruff formatting and lint, Pyright, strict OpenSpec validation, both C# smoke programs and the packaged native workflow against local services. Archive contents were compared with the staging directories.
