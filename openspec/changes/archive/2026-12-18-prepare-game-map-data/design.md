# Design

## Context

The city file already separates layers by Parquet row group. Its header records the layer, block, byte range and checksum. The native load in `native/lib.rs` reads a whole file, `native/codec.rs` scans all stored checksums and `native/unity/CityBake.cs` copies the result to a managed byte array. The code already has an independent JavaScript reader and a Python reference.

## Goals / Non-Goals

Keep bake costs on the production machine. Let a game open an existing city tile with a path or a memory buffer, request typed layers and know which bytes were verified. Retain full validation for publication. The first deliverable targets the existing Windows x64 toolchain and a C# test host. Network transport, Unity scenes, mobile packaging, terrain API redesign and joined-file enrichment stay outside this work.

## Decisions

### P0.1–3 — separate selective reads from whole-file validation

The current header supplies a directory, so a new container would duplicate information. In a local test of 500 existing 1 km city tiles, file lengths summed to 32.26 MB. The footer, file framing and stored segment ranges summed to 13.92 MB. These are logical byte counts, excluding other files. Record cold and warm native measurements separately before claiming any runtime speedup.

- Extract the read path to an independent Rust library with its own build target. The root `build.rs` unconditionally builds the Arrow C++ writer. Isolating the reader from that build keeps DuckDB, GEOS, Arrow C++ and the panel out of the reader package. Keep the existing Rust Parquet and Arrow decoding dependencies. Share validation code with the full package.
- Read the envelope and footer first, validate schema, coordinates, limits and every range against Parquet metadata, then read and checksum selected groups before decoding. Bound footer reads so a small file does not implicitly become a whole-file read. Use a positional file source and a memory source. Trace logical requests at this boundary. Validate cross-row constraints when their complete layer is requested.
- Keep full `load`, join, publication and resume checks strict. The selective API reports which groups it verified. Unread payloads remain unverified. An absent known layer returns empty, an unavailable optional capability has an explicit status, and an invalid selector fails.
- Provide a separate C entry surface and C# async wrapper alongside the existing jobs. Rust owns input bytes for background work. Copy flat result buffers into managed arrays before releasing the handle, including on exception paths. This avoids exposing native lifetimes to the game. The existing managed smoke test exercises byte equality only. Add a typed comparison against the reference dump with absolute integer coordinates, units, ring offsets and roles, segment spans, graph references when present and nullable optional fields.

### P0.4 — reuse full source metadata

`native/world.rs` caches planning summaries. `native/acquire.rs` still reads source footers during acquisition, as does the Python fetch path. Summaries lack the full metadata needed to assemble selected groups. Cache validated footer bytes under the shared data root, scoped by source, release, type, object key, length and a reliable object validator. Revalidate the identity even on a planning-summary hit. Bypass persistent reuse where identity cannot be established. Reject inconsistent ranges, short data and digest failures. Replace entries atomically and bound resident data.

Keep the current cold estimate for splitting pieces. Separately count transferred footer and group payload bytes and cache hits. A controlled HTTP fixture can compare the same objects and requested tiles with and without reuse. A changed validator at the same length must invalidate the entry.

### P0.5 — diagnose a cut before correcting it

`docs/world.md` records a 0.9 m deck discrepancy between tiles (-1, 998) and (0, 998) in strip 139. The report predates the proposed work. Recheck current output if available and preserve a synthetic crossing in all runs. Trace projected vertices, rounding, simplification, cuts and anchor resolution in both engines. Correct the earliest divergence if it persists. The shared-edge rule in `tile-bake` requires exact integer agreement. Relaxing the tolerance or snapping unrelated nearby lines would conceal errors. Check both bake orders, resumed work and a deliberately displaced endpoint. Keep different strips and open edges distinct.

### P1.6, 7 and 9 — optional Parquet companions

The fetch SQL already retains the source columns. A local extract contains segment primary names, place taxonomy, primary names, roof shape, facade material and floor count. Many building rows lack these attributes. Keeping sparse data in a companion avoids altering city columns, checksums or required reader dependencies. `docs/data-layout.md` already describes per-tile source and ID companions.

- Add independent off-by-default bake settings for street names, Places, roof shape, facade material and floor count. Describe them in the existing settings schema and presets. Keep extras outside the city header settings. Only project selected raw fields. Enabling an option does not change base geometry or height inference.
- When enabled, emit one Parquet companion per city tile, with separate groups for each requested kind of data and a header declaring enabled fields even for an empty result. Bind it to the release, tile, grid, effective options and an identity derived from the base row directory and checksums. Exclude mutable anchor-only metadata from this identity. Full publication also validates the complete base file. Check the identity without loading unrelated rows during a selective read.
- Use layer and final row ordinal within the tile for road and building links, as the existing source tables do. Store each distinct primary road name once in deterministic order. Each cut piece inherits the name. Retain nullable observed values per building. Count known values against emitted buildings for each field. Missing optional source columns produce explicit absence and diagnostics.
- Use owner-tile rules for place points. Carry the source identifier, position, source category, available name and source credits. Keep category data separate from settlement search and from building classifications. Preserve source-specific notices alongside the data and review the selected release's attribution terms before publishing.
- Write companions from both engines with deterministic ordering. Require matching companions on resume and ignore stale unselected files when exporting. Load them independently in Python, Rust and JavaScript. Preserve plain city joins without silently claiming to join extra data.

### P1.10 — publish immutable snapshots

The grid may contain multiple releases and `set.json` intentionally lists no tile. Add a separate offline publish operation over an explicit area or plan. Stage a self-contained snapshot under a new dataset identifier, validate the complete selection, required companions, identity, notices and internal seams, then expose the completed directory by a same-filesystem rename. Reject an occupied identifier. Keep selection bookkeeping outside the working set descriptor.

Record the dataset ID, Overture release, format compatibility, grid and units, effective bake settings identity, supported extras and attribution references in a compact manifest. Readers can open a pinned snapshot or existing loose tiles. Reject incompatible required features before returning data. Unknown optional features can be ignored. Dataset identity is independent of the tool and file versions.

## Risks / Trade-offs

- A sparse read can miss damage in omitted groups → retain full verification at publication and on explicit full reads.
- Extra files increase file count → measure bytes by option, keep extras disabled by default and read only requested groups.
- Stale inputs or handles can cross jobs → recheck validators, use temporary outputs and test cancellation, failure and repeated load/release cycles.
- Staging a release consumes disk → surface insufficient space without replacing a working snapshot.

## Migration Plan

Ship the standalone reader alongside the full package and verify legacy tiles first. Enable extras per bake after parity checks. Publish into a fresh directory, test a pinned client and retain the previous snapshot for rollback. Turning off extras and opening the previous release requires no tile conversion.
