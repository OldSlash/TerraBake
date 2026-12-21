# Design

## Context

The release audit reproduced broken sidecar order, a wrong set release, a false cache hit, a stalled HTTP cancellation, a malformed map accepted by the DLL, missing or damaged world output and inconsistent distance encoding.

## Goals / Non-Goals

Reject invalid inputs before publishing. Rebuild damaged world tiles. Preserve valid map bytes and existing job signatures. Keep Python, diagnostic schemas and file versions unchanged.

## Decisions

- Compare sidecar keys to the row order and descriptor fields to tile metadata. The Python join checks both. Merely comparing tile peers missed a modified release. Grid releases can differ.
- Read map metadata through the existing Parquet reader and verify stored checksums. A footer-only resume accepted damaged pages. Reuse the same source checks for resume and join. Verify raw files against their manifest because the bounding box alone accepted missing data.
- Convert physical settings before making headers. The integer distance probe changed only footer metadata and derived files. Preserve integer controls.
- Poll cancellation while awaiting both response and body. A blocking request held the single writer after cancellation even when the client stopped polling. Keep publication as a separate operation.
- Split conversions and orchestration at input and publication boundaries highlighted by Clippy. Measure candidate layout, cache and I/O changes against the previous implementation using peak process memory, decode counts, bytes read or elapsed time. Keep only demonstrated gains. The audit measured result memory returning to baseline after release, so retain caller ownership and avoid changing handle semantics.

## Risks / Trade-offs

Full resume checks cost additional reads. Measure warm resume separately. Validate empty maps and sparse terrain because schema checks and compact presence tracking can otherwise reject them. Use controlled HTTP fixtures to avoid public service timing in cancellation tests.
