# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/52-native-layer-differences` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The cases

- [x] 2.1 Add a paired case of both bakers to `native/tests/offline.py` for each of the
  first five differences of the proposal, and a comparison of the tiles both bakers list
  for an outline 1 000 km long across three strips; verify which of them differ today,
  record it in `acceptance.md` with the tiles that differ, and drop from the tasks below a
  case that does not differ.

## 3. The layers and the tiles

- [x] 3.1 Map crossing markings and take a row's first dataset as the reference does;
  verify with the cases of 2.1 that the files are equal.
- [x] 3.2 Count the distances of the pieces of water lines and walls, and treat buildings
  with a least area of 0 and building parts that simplification splits, as the reference
  does; verify with the cases of 2.1 that the files are equal.
- [x] 3.3 Cut an outline at the strip's meridians before adding points along its edges;
  verify with the outline of 2.1 that both bakers list the same tiles, and that the tiles
  of every area file of `areas/` are those they were.
- [x] 3.4 Stop for a raw column of a type the bake does not read; verify with a raw file
  whose `class` is large text that the bake stops naming the file and the column, and that
  the fetches of the five test areas are read as before.
- [x] 3.5 Update `docs/native.md` where it lists what the native baker shares with the
  reference; verify that the text names the cases above.

## 4. Verification

- [x] 4.1 Bake the five test areas in point mode and in grid mode with the native baker;
  verify that no file differs from the bakes of `46-native-bake-fixes` but the reports.
- [x] 4.2 Run the five checks named in `AGENTS.md` once, when the code is final, and the
  native checks of `docs/native.md`; all exit 0.
- [x] 4.3 List in `acceptance.md` what was not tested.
