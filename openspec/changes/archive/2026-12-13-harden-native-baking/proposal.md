# Proposal

## Why

The native Rust audit found silent ID corruption during joins, a byte mismatch for valid integer distances, and reuse of incomplete or damaged outputs. A DLL cancellation can wait on a blocked HTTP request. Large terrain joins and retained buffers also deserve measured memory checks.

## What Changes

- Validate join inputs, map envelopes, cached fetches and world output before accepting them.
- Canonicalize physical quantities at the settings boundary and preserve the existing file format.
- Stop pending native HTTP work on cancellation.
- Simplify the most complex Rust functions. Keep performance changes only when a comparison demonstrates a benefit.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-map-jobs` — validation of reads, joins and cancellation during network I/O.
- `native-map-workflows` — raw cache integrity and world repair.
- `native-byte-parity` — equivalent spellings of measured settings.

## Impact

The existing Rust CLI, DLL and native tests are affected. Python stays the independent reference. Changing the public ABI, file version, viewer, Python implementation and run-report schema is out of scope.
