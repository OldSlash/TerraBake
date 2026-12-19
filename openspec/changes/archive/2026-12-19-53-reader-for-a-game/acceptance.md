# Acceptance

Machine: this Windows 11 machine; Windows PowerShell 5.1; .NET Framework 4 `csc`
(4.0.30319, x64); release builds of the native crate and of the reader crate from this
branch. Logs and raw outputs: `data/53/logs/`, run log `data/53/run-log.md`.

## 1.1 Branch

| Check | Result |
|---|---|
| `git checkout -b change/53-reader-for-a-game feature/python-to-rust` | done |
| `git log -1` | `12979bc`, the base's tip (52 merged) |
| `git status` | only `openspec/changes/53-reader-for-a-game/` and `54-branch-rules-cleanup/` |

## 2.1 Reads pending at a domain unload

Host `native/tests/DomainReload.cs`: three reads of `data/baked/bangkok.city.parquet`
(4.76 MB) started in a second `AppDomain`, the domain unloaded, then 32 reader handles
taken from the default domain (the reader's limit, so no job of the unloaded domain is
left) and a read from a new domain.

| Adapter | Reads pending at the unload | Unload | Handles free after | Read from a new domain | Exit |
|---|---|---|---|---|---|
| before (base `MapReader.cs`) | 3 | returned, then the process died: unhandled `System.AppDomainUnloadedException: Attempted to access an unloaded AppDomain.` | not reached | not reached | crash |
| after, base reader DLL | 3 | no fault | 32 of 32 | 265 248 features | 0 |
| after, final reader DLL | 3 | no fault | 32 of 32 | 265 248 features | 0 |

## 2.2 Commands that write nothing beside a bake

`native/tests/abi.py` on the staged `dist/citybake/citybake_native.dll` (final package),
PATH System32 only. Writers: any command but `load`, `dump`, `stats`, `inspect`, `serve`.

| Check | Result |
|---|---|
| 100 byte-checked loads, 4 concurrent jobs, 32 retained errors | pass |
| `stats` of `tile_point.city.parquet` started while `bake boston` ran | started (handle not 0) |
| `stats` ended ready while the bake still ran | ready in 0.001 s, bake still running |
| second `bake boston` while the first ran | refused (handle 0) |
| first bake after cancel | cancelled (it was baking, not failed) |

## 3.1 Fixtures

`native/tests/reader_reference.py --testdata` writes `testdata/reader/` (each dump by the
reference reader; `viewer/tools/dump.mjs` gives the same text for each).

| File | Bytes | Case | Browser reader | Native reader, base build |
|---|---|---|---|---|
| `signed_lines.city.parquet` | 6 011 | `line_key` int64, `piece_start_dm` int32, 8 segment rows, key 2^63 stored as −2^63 | dump equal | refused: `row group 0 (layer segments, block 0): column line_key has type Int64` |
| `empty_group.city.parquet` | 3 084 | row groups of 1, 0, 1 rows (buildings, blocks 0, 1, 2), assembled by hand | dump equal | refused: `invalid row group` |
| `snapshot_tile.city.parquet` | 6 103 | golden anchor tile with `unit_m` in its settings, for 3.3 and 3.4 | dump equal | not a 3.1 case |

A group of 0 rows written by pyarrow has no data page; the reference reader refuses it
(`column layer: field 9 missing or out of range`), so the fixture's empty group is one data
page of no values per column.

## 3.2 Native reader reads both

| Check | Result |
|---|---|
| reader crate `signed_lines_and_empty_groups_are_read`: whole and typed reads, rows 8 and 2, line keys and distances equal the dump's, key of row 7 = 2^63 | ok |
| native crate `reader_fixture_dumps`: dumps of the three fixtures equal the reference's | ok |
| `citybake-rs dump` of both fixtures (`data/53/native-dump.ps1 -Tag after`) | exit 0, both equal to the reference's dump |
| reader crate `every_damaged_file_is_refused` (33 files, reference messages) | ok |
| reader crate `every_golden_city_file_is_read` (18 files) | ok |

The first native dump after the reader fix printed `attr line_key` without a value for the
signed row (the dump printed unsigned scalars only); `native/analysis.rs` now prints a
signed line column's bits unsigned, and the dumps are equal.

## 3.3 Numbers of a snapshot by value

Reader crate `tile_edge_compared_by_value`, snapshot in a temp folder around
`snapshot_tile.city.parquet` (header `size_m` 10.0, a float):

| Manifest `size_m` | Result |
|---|---|
| `10` (a whole number) | tile read, 5 rows |
| `20` | refused: `snapshot tile address or dimensions mismatch` |

## 3.4 Header facts through a pinned snapshot

| Test | Result |
|---|---|
| reader crate `header_facts_through_a_pinned_snapshot`: `cut_anchors` (15 integers) and `anchorless_rows` through the pin equal those of a read of the file; header text equal | ok |
| same test through the C ABI: `wm_snapshot_read` with `HEADER_FACTS` gives the same state and bytes as `wm_start` of the file | ok |
| `GameReaderSmoke.exe` (pinned snapshot `trial1` of `data/47/game-inputs/snapshots`) | 16 tiles, 4 cut anchors through the snapshot equal the files'; `Pinned snapshot OK`, exit 0 |

## 3.5 Documents

| Document | What it now says | C# lines |
|---|---|---|
| `reader/README.md` | domain reload handled by the adapter, a component cancels its own reads; reads never wait for a bake; signed line columns, empty groups, numbers by value | in `GameReaderSmoke.cs` (`DocumentedRead`, `DocumentedStop` compiled and run; `DocumentedCompanions` compiled) |
| `docs/native.md` | which commands are writers and which run beside them; domain reload; signed columns, empty groups, numbers by value | `MapReader.ReadAsync` line in `DocumentedAnchors` (compiled and run); `MapJobs` in `ManagedSmoke.cs` (compiled) |
| `docs/game-map-data.md` | domain reload, commands beside a bake, numbers by value | anchor loop in `DocumentedAnchors` (compiled and run) |
| `native/citybake.h` | which commands are writers | none |

`data/53/compile-cs.ps1 -Out data\53\after`: `DomainReload.exe`, `GameReaderSmoke.exe`,
`ManagedSmoke.exe` built, exit 0; `GameReaderSmoke.exe` printed
`The C# lines of the reader's documents compile and run`, exit 0.

## 4.1 Checks

Code final; no change under `src/`, `tests/` or `viewer/`, so no pytest and no node tests.

| Check | Exit | Seconds |
|---|---|---|
| `cargo test --locked --release` (39 passed, 2 ignored) | 0 | 20 |
| `cargo fmt --check` | 0 | 0 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | 4 |
| `cargo test --locked --release --manifest-path reader/Cargo.toml` (9 + 3 + 2 passed) | 0 | 4 |
| `cargo fmt --check --manifest-path reader/Cargo.toml` | 0 | 0 |
| `cargo clippy ... --manifest-path reader/Cargo.toml -- -D warnings` | 0 | 5 |
| `ruff format --check` (after formatting one line of `reader_reference.py`) | 0 | 0 |
| `ruff check` | 0 | 0 |
| `pyright` (after the reformat) | 0 | 16 |

## 4.2 Not tested

- A built Unity player, and the Unity editor's own domain reload (Mono): the domain unload
  was run in a .NET Framework host with `AppDomain.Unload`; Unity is installed here, but a
  built Unity player was not run.
- The Linux build and check (postponed by the owner's rules).
