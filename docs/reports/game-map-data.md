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

Memory for the optional raw lookups grows with the current extracted area or world piece. The disabled path skips that work. Repeated per-step loading on large pieces is a candidate for profiling after the initial game integration. No world-scale, mobile or Unity scene runs were performed. All timings are for this Windows x64 host.

The final reader DLL with typed extras and snapshot pinning is 11,255,296 bytes. The final baker's eight DLLs total 111,037,072 bytes. A second fixture with a populated facade column preserved the observed brick value in one of three buildings. Tests also exercised the missing-column case separately. Two locally published Kamikōchi snapshots retained identical hashes across their 300 tile files. A local fixture verified that a pinned older dataset still opens, an unknown optional capability can be ignored and an unknown required one is rejected.

## Verification and gaps

- The full repository pytest run reported 1,745 passed, 18 skipped and eight failures. All eight were checked again successfully. Five report checks expected `set.json` in existing local folders containing the older `index.json`. Fresh bakes in a separate output directory passed all five checks after adding the tile count to the native report. The original data was preserved. The hard-link benchmark and child-process shutdown test passed outside the Windows sandbox. The viewer settings fixture was regenerated from the server and passed its comparison. No final uninterrupted all-green pytest run is claimed.
- Separate synthetic regressions covered disabled settings, observation counts, corrupt and mismatched companions, edge ownership, manifest compatibility, failed or cancelled staging, damaged internal seams, repair and the Python cold/warm Arrow path. The latter test compared all ten raw Parquet hashes after a cold fetch and two post-plan fetches. On the separate real-data conformance run, Python and Node checked the baked files. The initial copy produced one additional Boston WKB parse error which did not recur on the original data or when repeated on another copy. Its cause is unconfirmed.
- The main run skipped tests needing current local set descriptors, joined data, elevation, a larger fetch margin or a Kobe extract. Five freshly baked city sets supplied 500 city tiles for independent verification. The historical Japan strip 139 pair and the large-margin extracts remain unavailable. The public network smoke test stayed disabled. The HTTP fixture and local extracts do not establish live S3 limits or throughput.
- Final checks included 451 Node tests, Rust release tests in both crates, Clippy, Ruff formatting and lint, Pyright, strict OpenSpec validation, both C# smoke programs and the packaged native workflow against local services. Archive contents were compared with the staging directories.
