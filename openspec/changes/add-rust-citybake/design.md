# Design

## Context

The Python pipeline projects whole features, solves the road network before cutting, writes Parquet groups with checksums and completes seams across tiles. Terrain shares the grid but has a separate file. The consumer reads local coordinates, graph columns and source IDs.

## Goals / Non-Goals

Run from local fetches without a Python interpreter. Preserve reader compatibility, attribution and the Python reference. Network services, game rendering and replacing the distribution are outside the bake.

## Decisions

- The existing CLI and viewer both consume files. Share the native engine between a CLI and a library with explicit paths so a game never needs to change working directory or start the CLI.
- The existing reader checks column types, group byte ranges and CRCs. Use Parquet with the same column contract and compare decoded values separately from encoder-specific metadata.
- The geometry rules depend on GEOS repairs and topology. Keep GEOS replaceable and implement selection, projection, quantization, graph, tile ownership and ordering in Rust.
- A game loop cannot wait on disk or geometry. Return an opaque job identifier and poll a bounded worker service. Keep result bytes until release, report failures as data and contain panics. Never call managed code on a worker.
- Measure wall time, CPU time and process peak working set in fresh processes. The reports in docs/reports describe different runs, so use identical local inputs for paired runs. CPU time is a proxy for work and cannot establish energy in joules.

## Risks / Trade-offs

Different encoders can change compression and page boundaries. Cross-read outputs, compare features and record discrepancies. Treat cancellation as cooperative with a publication boundary. Document native dependencies and their distribution terms.
