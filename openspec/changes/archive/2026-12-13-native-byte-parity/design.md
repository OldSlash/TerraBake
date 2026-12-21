# Design

## Context

The paired comparison in `native/tests/compare.py` checks decoded rows. The repository comparator in `tools/compare_bakes.py` checks the actual stored bytes.

## Decisions

- Use the pinned Arrow C++ Parquet writer. The original two writers produced differing page headers, dictionary choices and schema metadata. A thin bridge maps Arrow C Data batches from Rust into the library. The bridge forwards writer properties for maps and source tables. The library handles all page and column encoding.
- Keep compression, batch boundaries, map metadata and notices under Rust control. Inspection of the Python writer shows exactly when checksums and JSON are recorded. Use the existing Thrift metadata path during seam updates, leaving all stored pages intact.
- Use the first contributing row as the final spatial tie breaker. In the Tokyo join, two pairs of roads with equal spatial keys changed order when sorted by line key. Follow the row order in `src/citybake_cli/join.py` even without ID sidecars.
- Compare every distributable path, including the side tables and notices. Record diagnostic differences separately as reports also measure implementation-specific runtime behavior.

## Risks

The native dependency increases package size. Shared-library versions, nested field names and floating-point text can affect reproducibility. Pin the distribution by digest and check byte equality with independently baked reference data.
