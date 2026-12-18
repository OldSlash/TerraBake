# Shorten first display of city tile sets

## Why

A second opening of the Tokyo test set took about 6.8 seconds. Listing the directory, reading each column separately, materialising temporary feature arrays and projecting hidden tunnel ribbons all delayed the first frame.

## What Changes

- Stage a compact coordinate index in every city tile folder written by the native baker. Keep set.json independent of tile count. Let old folders continue using the listing.
- Read the selected columns of a city row group together. Preserve data checks and fault reporting.
- Translate vertices during the initial copy and compare leading coordinates before flattening multipart features.
- Construct the optional translucent tunnel geometry only when requested, with the current class filters.

## Capabilities

- tile-bake — Publish an optional folder index with the city files.
- viewer — Improve startup while preserving map contents and interactions.

## Impact

The native city bake, independent browser reader, viewer and their tests and documentation change. The binary formats, publication checks, standalone reader, terrain files, camera, visual defaults, package versions and release packaging are outside this change.
