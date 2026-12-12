# Tasks

## 1. Correctness

- [x] 1.1 Reject misordered IDs and sources and test preservation of published outputs.
- [x] 1.2 Normalize measured settings and compare integer and decimal bakes and joins.
- [x] 1.3 Repair world output with missing sources or damaged groups and measure resume.
- [x] 1.4 Reject point descriptor and tool mismatches and test valid grids.
- [x] 1.5 Reject malformed maps through CLI and DLL while accepting valid empty files.
- [x] 1.6 Test cancellation with stalled headers and body and verify writer reuse.
- [x] 1.7 Check incomplete fetch caches and preservation of existing data.

## 2. Readability and performance

- [x] 2.1 Separate raw conversions, road parsing, bake phases and reporting. Compare lint results.
- [x] 2.2 Evaluate terrain storage, sampling, output buffering, seam and report reads and retained results. Keep only measured improvements.

## 3. Verification

- [x] 3.1 Run Rustfmt, Clippy, Rust tests, packaged integration checks and byte comparisons across modes.
- [x] 3.2 Run Ruff format and lint, Pyright, pytest, Node tests and strict OpenSpec validation per AGENTS.md.
- [x] 3.3 Document measured results, rejected experiments and what was not tested.
