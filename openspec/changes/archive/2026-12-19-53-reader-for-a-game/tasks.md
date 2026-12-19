# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/53-reader-for-a-game` from `feature/python-to-rust`; check that `git log -1` shows
  its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The adapter and the job interface

- [x] 2.1 In `native/unity/MapReader.cs`, cancel, await and release every pending read
  before the application domain is unloaded; verify with a C# host under
  `native/tests/` that unloads a domain while three reads are pending: no fault, no job
  left in the reader, and a read from a new domain succeeds. Before the change the same
  host is expected to fail; record what it does.
- [x] 2.2 Count as writers only the commands that write map files or fetches in
  `native/ffi.rs`; verify with `native/tests/abi.py` on the staged package that `stats`
  starts and ends while a bake runs and that a second bake is refused.

## 3. The reader

- [x] 3.1 Write with `native/tests/reader_reference.py` a tile whose line columns are signed
  and a file with a row group of 0 rows, with their dumps from the reference reader, into
  `testdata/`; verify that the browser reader reads both and that the native reader refuses
  both today.
- [x] 3.2 Read both files in the native reader; verify with the reader crate's tests over
  `testdata/` that their dumps equal the reference's and that every damaged file is still
  refused.
- [x] 3.3 Compare the numbers of a tile's header and of the manifest by value in
  `reader/src/snapshot.rs`; verify with a snapshot whose manifest writes the tile edge as a
  whole number that its tiles are read and that a tile of another edge is refused.
- [x] 3.4 Read the header facts through a pinned snapshot in a test of the reader crate and
  in `native/tests/GameReaderSmoke.cs`; verify that the anchors equal those read from the
  file.
- [x] 3.5 Update `reader/README.md`, `docs/native.md` and `docs/game-map-data.md`: what to
  do at a domain reload, which commands run beside a bake; verify that the C# lines in the
  documents compile in the smoke test.

## 4. Verification

- [x] 4.1 Run the five checks named in `AGENTS.md` once, when the code is final, and the
  native checks of `docs/native.md`; all exit 0.
- [x] 4.2 List in `acceptance.md` what was not tested, a built Unity player first.
