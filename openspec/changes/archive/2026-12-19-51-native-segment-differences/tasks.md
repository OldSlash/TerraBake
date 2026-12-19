# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/51-native-segment-differences` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The cases

- [x] 2.1 Add a paired case of both bakers to `native/tests/offline.py` for each of the
  seven differences of the proposal; verify which of them differ today, record it in
  `acceptance.md`, and drop from the tasks below a case that does not differ.

## 3. The segments

- [x] 3.1 Read `[heights]` as the reference does and count light lines by the thickness of
  their deck; verify with the cases of 2.1 that both bakers bake with `low_bridge_m = 0`
  and that the footbridge's heights are equal.
- [x] 3.2 Drop segments that are not one line and stretches that are not a pair of numbers,
  and mark links as the reference does; verify with the cases of 2.1 that the files are
  equal.
- [x] 3.3 Round the distances of knees and humps as the reference does; verify with the case
  of 2.1 that the vertices are equal, and count in the tiles of the five test areas how
  many vertices the change moves (none is expected, the areas being byte-equal already).
- [x] 3.4 Dropped by 2.1: the loop case does not differ today (see `acceptance.md`). Keep a closed line that simplification would reduce to its ends; verify with the
  case of 2.1 that both bakers write the same row.
- [x] 3.5 Update `docs/native.md` where it lists what the native baker shares with the
  reference; verify that the text names the cases above.

## 4. Verification

- [x] 4.1 Bake the five test areas in point mode and in grid mode with the native baker;
  verify that no file differs from the bakes of `46-native-bake-fixes` but the reports.
- [x] 4.2 Run the five checks named in `AGENTS.md` once, when the code is final, and the
  native checks of `docs/native.md`; all exit 0.
- [x] 4.3 List in `acceptance.md` what was not tested.
