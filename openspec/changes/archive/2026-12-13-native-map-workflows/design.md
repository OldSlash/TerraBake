# Design

## Context

The first native implementation covers local baking, joining and loading. The command registry, SQL, manifests, world plans and panel requests define the rest of the runtime.

## Goals / Non-Goals

Provide an independent native route through every command, including retries, resume, local settings, jobs and reporting. Keep Python as a verification reference. Preserve the viewer and its data contracts.

## Decisions

- Use Rust for orchestration, network requests, validation, publication, projection and scheduling. The reference queries retain nested Parquet columns and Morton order. Embed these SQL files and call the same native DuckDB engine to avoid duplicating the column contract.
- Share area grids and source descriptors between planning, fetching and baking because existing readers use the recorded boxes and provider metadata.
- Keep disk-backed checkpoints and cooperative cancellation. The run protocol resumes at completed tiles. Expose the same operations to managed clients through the existing job ABI.
- The panel already speaks loopback HTTP. Serve its static assets and implement the existing routes in Rust, restricting paths, origin, job actions and writes.
- Compare output with independent readers and local deterministic sources. Measure elapsed time, process CPU and peak working set on matched workloads and distinguish actual remote access from simulations.

## Risks / Trade-offs

Remote releases can change or be unavailable. Exercise controlled HTTP fixtures and record live checks separately. Keep external libraries replaceable and ship notices.
