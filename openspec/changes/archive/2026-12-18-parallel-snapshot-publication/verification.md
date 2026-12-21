# Verification

## Production behavior

The publisher stages independent, create-new files, checks the copied length and passes each open destination to the same reader logic as ordinary files. Tests checked the initial cursor position, independence from later source writes, refusal to overwrite, worker bounds and the defaults. Publication defaults to full verification and four workers. The explicit serial case and ordinary bake default to one. Detailed credit validation is enabled unless explicitly skipped.

The release builds passed Rust formatting checks and Clippy with warnings denied across baker, reader and desktop targets. The reader DLL and examples built. The baker suite passed 29 tests with one public-data test ignored. The reader passed seven tests. The desktop crate has no Rust unit tests. Node 24 passed 70 native workflow tests and 453 viewer tests. Strict OpenSpec validation passed. The legacy Python application and test suite are absent from this Rust workspace. Python 3.14 ran the local verification harness.

A four-tile area matched byte for byte for one, two, four and default workers, in each credit policy. Damaged city and extra group bytes and a damaged source footer failed in all three modes even with trusted credits. The failed stages left no installed ID or stage directory. Repair and retry succeeded. A tile from a second source release was rejected with one, two and four workers. A six-tile grid plan matched the previous packaged publisher under both credit policies with serial, two-worker and default execution. An incorrect release pin failed and the ID remained reusable.

## Local Windows x64 release measurements

Both command-line executables came from the respective extracted Baker ZIPs. The previous preview used the same inputs, directories on the same volume and dataset ID as the new build. Each invocation used a fresh output root. The local Tokyo selection comprised 100 one-kilometre tiles from Overture 2026-11-18.0. All credit checks remained enabled. Full verification and the new default worker count were measured by omitting the corresponding flag. Each cell reports the median wall time in milliseconds from process launch through exit using a monotonic high-resolution timer. All six orders of the three builds were measured after one warm-up per variant. The OS cache was left intact.

| Tokyo selection | Verification | Previous | New serial | New default |
| --- | --- | ---: | ---: | ---: |
| Base | full | 2772 | 892 | 476 |
| Base | fast | 2417 | 559 | 317 |
| Base | crc | 2226 | 323 | 201 |
| Road graph and nine optional fields | full | 4793 | 1729 | 907 |
| Road graph and nine optional fields | fast | 3756 | 740 | 379 |
| Road graph and nine optional fields | crc | 3410 | 390 | 244 |

Median peak working sets under full verification, from Windows GetProcessMemoryInfo, changed from 22.2 to 31.4 MiB for the base and from 29.4 to 40.2 MiB with the graph and all optional fields. Serial publication in the new build used 22.2 and 28.9 MiB respectively. The serial comparison includes the change in how bytes are copied. The parallel implementation caps live tile results at the worker count. Earlier diagnostic timing used batches of 16 tiles.

All 126 output trees, including warm-ups, were checked separately from timing. SHA-256 matched for all 31,752 files across equivalent runs, including manifest and notice. Each published Parquet component matched its original. The packaged baker library was cancelled after staging began on the larger Tokyo selection. Serial and default runs removed the incomplete stage and then published all 300 components on retry with the same ID.

## Distribution checks and limits

All three Windows x64 ZIPs passed archive integrity and extraction checks. Extracted files matched the staging trees. The packaged executable, reader and desktop libraries matched release outputs. The extracted desktop passed its WebView2 self-test. Managed baker and reader checks passed, including callbacks, cancellation, pinned reads and optional fields on real Tokyo data. SHA-256 digests were checked for the release files.

Testing used a single Windows development machine and local data. A clean-machine install, live remote fetch, storage exhaustion, power loss and a second machine were outside this run. Files inherit destination permissions. Source-specific ACLs, attributes and alternate streams are not part of the snapshot byte contract.
