# Proposal

## Why

The reader and the job interface are what a game loads. After `46-native-bake-fixes` a few
faults and untested paths remain in them. They were found by reading the code; none has
been reproduced, and Unity itself has never been run here.

Problems the change solves:

- **A read in progress when Unity reloads its scripts.** `native/unity/MapReader.cs` gives
  the reader a callback into managed code and nothing waits for pending reads when the
  script domain is unloaded: stopping play mode or recompiling while a read runs lets the
  reader's worker call into code that is gone (read).
- **Header facts through a snapshot.** The cut anchors and the header that 46 added can be
  asked for through a pinned snapshot; that path has no test.
- **Line columns stored as signed integers.** The reference reader accepts `line_key` and
  `piece_start_dm` stored signed; the native reader refuses such a file. No file in the
  repository has one (recorded in the acceptance of 46).
- **Numbers compared by their spelling.** The snapshot's check of a tile against its
  manifest compares JSON values as written, so `1000` and `1000.0` differ and every read of
  such a snapshot fails (read).
- **A group without rows.** The native reader refuses a row group of 0 rows; the reference
  reader checks only the most rows a group may hold (read).
- **Every command but `load` takes the writer's place.** The job interface lets one writer
  run at a time and counts `dump`, `stats`, `inspect` and `serve` as writers, so reading a
  file's statistics waits for a bake, and a panel service started through the library holds
  off every bake (read: `native/ffi.rs`).

## What Changes

- The C# adapter cancels pending reads and waits for them before its script domain is
  unloaded.
- The header facts are read through a pinned snapshot in the tests.
- The native reader reads line columns stored signed, and a file with a group of 0 rows, as
  the reference reader does; a fixture of each joins the repository's test files.
- The snapshot compares numbers by value.
- Commands that write nothing run beside a writer.

Out of scope: a built Unity player, which is not available here; a limit on the bytes of
results a client holds; the companion file's fields (`54-branch-rules-cleanup`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-map-jobs`: reads pending at a domain unload, commands that write nothing, and the
  files the native reader reads.
- `map-publication`: a tile compared with its snapshot by the values of its numbers.

## Impact

- `native/unity/MapReader.cs`, `reader/src/codec.rs`, `reader/src/snapshot.rs`,
  `native/ffi.rs`; tests of the reader crate and `native/tests/GameReaderSmoke.cs`.
- Two new files under `testdata/` (a tile with signed line columns, one with an empty group)
  with their dumps.
- `reader/README.md`, `docs/native.md`, `docs/game-map-data.md`.
- The reader's interface version and result layout stay as they are.
