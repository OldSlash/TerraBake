# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/49-native-join-differences` from `feature/python-to-rust`; check that `git log -1`
  shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The cases

- [x] 2.1 Add a paired case of both bakers for each of the six differences of the proposal
  to `native/tests/offline.py` (city) and `native/tests/terrain_parity.py` (terrain); verify
  which of them differ today, record it in `acceptance.md`, and drop from the tasks below a
  case that does not differ.

## 3. The joins

- [x] 3.1 Join the city of an area without terrain tiles in a grid whose `set.json` has a
  terrain part; verify with the case of 2.1 and with Kamikōchi in the grid of the test
  areas that the native joined files equal the reference's.
- [x] 3.2 Order pieces at the same distance as the reference does in `native/join.rs`;
  verify with the case of 2.1 that the files are equal. (Two nodes on one vertex and a part
  without area were dropped by 2.1: they do not differ, see `acceptance.md`.)
- [x] 3.3 Refuse a block edge that does not divide the tile edge when the settings are read;
  verify with the case of 2.1 that both bakers stop before reading the fetch.
- [x] 3.4 Join terrain a band of blocks at a time and remove the limit on the joined
  points; verify with two tiles at opposite corners of a grid of 10 001 by 10 001 points
  that the native file equals the reference's, and record the peak working set of both
  bakers measured with `tools/measure-native.ps1`.
- [x] 3.5 Update `docs/join.md` and `docs/native.md`; verify that `docs/native.md` no
  longer gives a limit of 100 million points.

## 4. Verification

- [x] 4.1 Bake and join the five test areas in point mode and in grid mode with the native
  baker; verify that no file differs from the bakes of `46-native-bake-fixes` but the joined
  files that were missing.
- [x] 4.2 Run the five checks named in `AGENTS.md` once, when the code is final, and the
  native checks of `docs/native.md`; all exit 0.
- [x] 4.3 List in `acceptance.md` what was not tested.
