# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/54-branch-rules-cleanup` from `feature/python-to-rust`; check that `git log -1`
  shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. Language and references

- [x] 2.1 Rewrite the eight reports of the proposal in English, keeping every number,
  command and conclusion and adding none; rename `map-performance.ru.md` to
  `map-performance.md` and fix the links to it and the note in `README.md`. Verify that no
  tracked file outside `openspec/changes/archive/` holds three Cyrillic letters in a row but
  those of 2.3, and that every number of an old report is in its new text.
- [x] 2.2 Replace the commands under `.tools/task-queue/` in
  `docs/reports/native-byte-parity.md`, `native-workflows.md`, `rust-bake.md` and in
  `native/tests/plan.py` by commands of tracked scripts, and take the branch name out of
  `docs/reports/tokyo-roads-relief.md`; verify with `git grep` that no tracked file names
  `.tools/` but `.gitignore`, `build.rs`, the scripts under `tools/` and the documents that
  say where the build puts its libraries.
- [x] 2.3 Replace the Cyrillic samples of `native/tests.rs` and
  `native/tests/extras_parity.py` by samples in Latin letters and in Japanese; verify that
  the native unit tests pass and that `native/tests/extras_parity.py` ends without a
  failure.

## 3. The optional fields

- [x] 3.1 Bake the five test areas natively in point mode with each of the nine fields on
  alone and with all on; verify for the five fields both bakers bake that the companion
  files equal the reference's. Record in `docs/reports/game-map-data.md` per area and
  field: the bytes added, their percent of the city bytes and of the whole set, and the
  known and total values.
- [x] 3.2 List the nine fields with their bits and payloads in the contract table of
  `docs/game-map-data.md`, the four newer ones as the native reader packs them; verify
  each row against a companion file of 3.1 read with the native reader.

## 4. Verification

- [x] 4.1 If code or tests changed, run the five checks named in `AGENTS.md` once, when
  they are final, and the native checks of `docs/native.md`; all exit 0.
- [x] 4.2 List in `acceptance.md` what was not tested.
