# Proposal

## Why

The Tokyo publication profile attributed 1.806 seconds of a 2.180 second CRC run to opening 200 newly copied files. Reusing the staged file and overlapping independent tile work reduced both CRC and full publication time in local trials.

## What Changes

Verify each copied component through its existing open file. Publish tiles with a bounded worker pool. Merge tile results in scanline order and preserve full verification as the default. Compare the new packages against the previous preview.

## Capabilities

- map-publication — Verify staged files with bounded parallelism

## Impact

The change affects native snapshot publication and the Rust reader entry points for open files. Version changes, remote delivery and rendering changes are out of scope.
