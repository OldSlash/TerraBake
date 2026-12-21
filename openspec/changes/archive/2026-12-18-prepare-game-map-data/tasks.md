# Tasks

## 1. P0 — selective city reads (item 1)

- [x] 1.1 Capture full-read reference values and byte counts on synthetic empty, mixed, graph and damaged tiles. Verify the reference against the Python dump and the independent JavaScript reader.
- [x] 1.2 Separate metadata and range validation from group verification in Rust. Test invalid envelopes, ranges, limits and checksums in both selected and omitted layers. Confirm full loads still reject damage anywhere.
- [x] 1.3 Implement path and memory layer selection and trace logical source ranges. Assert that segment-only reads skip building payloads, match reference values and preserve empty versus invalid selector behaviour.
- [x] 1.4 Document verification scope and measure requested bytes, latency and peak memory for full and selected reads in the same host. Record inputs, run counts, cache state and skipped cases.

## 2. P0 — independent reader package (item 2)

- [x] 2.1 Extract shared read-only Rust code behind an independent build target. Build it without staging the C++ writer or acquisition dependencies and run both reader and full-toolkit tests.
- [x] 2.2 Package the Windows x64 reader with its public interface and required notices. Inspect imports and run an isolated offline smoke test without the baker, DuckDB, GEOS, Python or Arrow C++ runtime.
- [x] 2.3 Document both distributions, their dependencies and build commands. Verify the documented reader installation in a clean directory and compare package sizes.

## 3. P0 — typed C# interface (item 3)

- [x] 3.1 Expose asynchronous native reads with owned inputs, result sizes, typed buffers and explicit release. Exercise cancellation, failed requests, bounds errors and repeated handle reuse in ABI tests.
- [x] 3.2 Add managed file and memory reads with layer selection and cancellation. Compare units, integer geometry, ring roles, offsets, spans and optional graph data to reference fixtures after native handle release.
- [x] 3.3 Extend managed smoke coverage for empty layers, damaged input, exceptions and legacy LoadAsync byte equality. Compile and run a documented C# example without a Unity scene or managed Parquet dependency.

## 4. P0 — Overture metadata reuse (item 4)

- [x] 4.1 Exercise cold planning and repeated piece fetches with an instrumented HTTP fixture. Record footer and group body bytes, retries, selected tiles and output hashes as a baseline.
- [x] 4.2 Add validated, atomically written footer entries to native planning and acquisition. Test changed source, release, key, length, same-length replacement, missing validators, interrupted writes and summary invalidation.
- [x] 4.3 Apply equivalent checks to the Python reference workflow. Compare cold and warm outputs and confirm zero repeated footer body bytes for unchanged validated objects.
- [x] 4.4 Document cache lifetime and report actual transfer counters separately from cold estimates. Reconcile counts with server logs including suffix reads and retry bodies and verify the piece plan stays unchanged.

## 5. P0 — grid seam correctness (item 5)

- [x] 5.1 Trace the recorded strip 139 deck case when data is available. Create a synthetic elevated crossing and deliberately displaced endpoint. Verify diagnostics identify both tiles, the layer, the line and positions.
- [x] 5.2 Fix any reproducible divergence at its first cause in the affected pipelines. Compare exact cuts, heights, spans and resolved anchors for a joint bake, both separate orders and a resumed job.
- [x] 5.3 Run the seam checker on available grids and document findings, counts of failing and open borders, and any missing real-data coverage. Confirm true open edges remain open.

## 6. P1 — optional data and street names (item 6)

- [x] 6.1 Add independent, disabled-by-default settings for street names, Places, roof shape, facade material and floors. Verify schema descriptions, presets, validation and round trips through existing controls.
- [x] 6.2 Define companion identity, enabled fields, source links, checksums and deterministic row order. Verify unchanged base bytes, absent optional output for legacy presets and rejection of mismatched, truncated or stale companions.
- [x] 6.3 Add primary street name dictionaries and final row links in both bakers. Test Unicode, repeated names, unnamed roads and split pieces without requiring ID export.
- [x] 6.4 Expose requested companion fields in Rust, C#, Python and JavaScript. Check matching dictionary resolution, unavailable versus empty results and unchanged plain joins. Document the per-tile scope.

## 7. P1 — Places (item 7)

- [x] 7.1 Bake point positions, identifiers, categories, available names and provenance from fetched Places. Test an edge point, missing optional fields, an empty tile and a place overlapping a building.
- [x] 7.2 Verify independent reads without other layers and cross-engine output hashes. Document selection, credits and release-specific attribution handling and check the generated notices against the fixture sources.

## 8. P1 — sparse building attributes (item 9)

- [x] 8.1 Carry observed roof shape, facade material and floor count independently in both bakers. Test missing columns, null values and invalid values without changing height inference or filling invented observations.
- [x] 8.2 Verify each field separately and together through all readers. Document per-field known and total building counts, compare them with the source fixture and report the incremental bytes per option.

## 9. P1 — resume and publication (item 10)

- [x] 9.1 Include requested companion validity in world resume checks before skipping work or clearing raw inputs. Test interrupted work, incomplete marked pieces, changed options and existing base-only grids.
- [x] 9.2 Implement offline snapshot staging for an explicit selection and validate full payloads, internal seams, sources and required companions. Test incomplete coverage, incompatible settings and mixed releases without changing the working grid.
- [x] 9.3 Write compatibility and credit metadata and publish under an immutable ID. Test cancellation, failed staging, repeated IDs, pinned older clients and rejection of unsupported requirements.
- [x] 9.4 Document publication, release pinning and rollback. Exercise the instructions with two local snapshots and confirm the first remains byte-identical and no tile inventory enters the working set descriptor.

## 10. Integration verification

- [x] 10.1 Run `.\.venv\Scripts\ruff.exe format --check`, `.\.venv\Scripts\ruff.exe check` and `.\.tools\pyright\node_modules\.bin\pyright.cmd` from the repository root. Resolve findings from this change.
- [x] 10.2 Bake representative data with extras disabled and enabled. Run `.\.venv\Scripts\python.exe -m pytest` after baking and `node --test "viewer/**/*.test.mjs"`. Check conformance output and record skipped fixtures.
- [x] 10.3 Run Rust formatting, release tests and Clippy for affected targets, native byte parity, isolated reader and managed smoke tests. Compare base and optional results across engines and retain the measured read and transfer results.
- [x] 10.4 Run `.\.tools\openspec\node_modules\.bin\openspec.cmd validate --all --strict` and verify all changed capabilities pass.
- [x] 10.5 Record what was not tested, including unavailable real grids, engine integration, platforms and release-scale runs. Distinguish host measurements from device results.
