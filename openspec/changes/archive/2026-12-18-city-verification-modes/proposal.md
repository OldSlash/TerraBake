# Proposal

## Why

Local clients need a low cost integrity check. The baker needs an explicit post-write validation step and the publisher always decodes every feature.

## What Changes

Add full, fast and crc verification at city bake and publication. Expose compressed group verification for downloaded city bytes. Keep credit policy independent.

## Capabilities

- map-publication — Select verification depth at city bake and publication

## Impact

The change covers the Rust city pipeline and standalone reader. Version changes, remote delivery and rendering changes are out of scope.
