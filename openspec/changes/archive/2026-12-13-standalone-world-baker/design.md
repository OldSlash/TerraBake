# Design

## Context

The existing panel already edits the complete server schema. Its Start gate expects a persisted area. Rust has atomic run snapshots, a serial worker, explicit grid addresses and publication of individual city bakes. The viewer discovers tiles through HTTP directory listings, which the native static handler currently refuses.

## Goals / Non-Goals

Preserve the existing point and advanced workflows, renderer and formats. Support manual batches of world city tiles. Keep automatic land selection, disk budgeting of planetary plans and terrain joins with their existing workflows.

## Decisions

- Reuse the panel and its check API. Reading the panel and area model showed that the rectangle, step list and form already carry defaults. Generate a unique writable area for an unnamed point, collapse the detailed controls and recheck at submission to prevent stale previews.
- Read world tile size from world.toml and use the same projected strips as the native planner. The default point edge differs from the world edge. Use the existing grid metadata for compatibility checks and bound viewport requests before enumerating tiles. Clip drawing and picking at strip boundaries.
- Follow the grouped acquisition and step publication in native/world.rs. Snapshot one explicit selection for fetch and one area per tile for city bake under the same key. This reuses native progress, cancellation and history and avoids downloading the same input for each adjacent cell. Limit interactive batches by count and geographic span. A new bake of published output needs explicit consent.
- Use an installed Edge app window and a private loopback port. The viewer already depends on WebGL and local JavaScript. Shipping a second browser or a second copy of the Rust engine would duplicate large binaries. Assemble a desktop-only ZIP with a Natural Earth overview from the fetched source, required DLLs and licence notices.

## Risks / Trade-offs

- Per-tile publication repeats some input verification. Keep interactive selections local and direct large jobs to the planner.
- Coarse geography limits close-up detail. Retain coordinate entry and the higher resolution local map option.
- Installed Edge and a writable folder are prerequisites. Surface startup errors and document the package size and assumptions.

## Migration Plan

Unpack into a new writable folder. Existing command-line releases can continue to consume the same baked files. Roll back by reopening the previous distribution with its data intact.
