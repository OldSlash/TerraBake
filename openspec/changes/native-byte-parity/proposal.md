# Proposal

## Why

Decoded row equality misses differences in the stored pages, footers, source tables, JSON and notices. The existing reproducibility requirement applies to the files players receive.

## What Changes

Use the reference Parquet implementation from the Rust bake, preserve the canonical producer and serialization conventions, and verify paired files by SHA-256. Keep the current Rust reader. The Python reference, raw acquisition format and viewer behavior are outside this change.

## Capabilities

### New Capabilities

- `native-byte-parity` — compare native bake artifacts directly with the reference.

### Modified Capabilities

None. The existing format and reproducibility requirements stand.

## Impact

Native builds require the same Arrow and Parquet shared libraries as the reference. The package remains independent of a Python installation.
