# Proposal

## Why

Publication materializes and copies every source string into decoded city rows solely to count credits. Trusted local iterations also need a way to omit the extra comparison.

## What Changes

- Accumulate source counts while scanning staged tables and merge per-tile aggregates.
- Offer `publish --skip-credit-check` for trusted working sets. Keep detailed verification enabled by default.

## Capabilities

- `map-publication` — Stream staged credits with an explicit verification policy

## Impact

Affects publication and the shared source table scan. No changes to the file format, baking defaults, tile reader, or packaging.
