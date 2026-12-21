# Tasks

## 1. Branch

- [x] 1.1 Create `change/56-native-leftovers` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The leftovers

- [x] 2.1 Add to `native/tests/offline.py` a paired case of an area whose outline crosses a
  strip without covering any of its tiles; verify that it differs today (the native baker
  stops with "no tiles"), make the native baker leave that strip out as the reference does,
  and verify that both bakers then list the same tiles and write the same files.
- [x] 2.2 Make `native/tests/verification.test.mjs` check that no `.<id>.partial` folder and
  no `.<id>.lock` file is left (and no `.stage-` entry); verify that it fails on a folder
  holding a leftover `.partial` and passes on the current baker.
- [x] 2.3 Correct the sentence on Unity in the acceptance of `53-reader-for-a-game`: Unity is
  installed here; a built Unity player was not run.
- [x] 2.4 Make the native baker count a tile as the reference does, when the interior of the
  outline's part meets the interior of the tile's square (DE-9IM `T********`), and add to
  `native/tests/offline.py` a paired case of a part that rounds to a line inside a tile;
  verify that it differs before (the native baker leaves the tile out) and that both bakers
  then list the same tiles and write the same files.
- [x] 2.5 Make the native baker stop as the reference does when an area's outline meets no
  tile ("area <name>: its outline meets no tile"), and add a paired point-mode case; verify
  that the messages differ before and are equal after, the program's prefix left out.
- [x] 2.6 Make `native/tests/verification.test.mjs` build its fixture itself from a tracked
  script in `native/tests/` into a temporary folder of its own, writing nothing under
  `testdata/`; say in `docs/native.md` how the test is run; verify once from the repository
  root with the packaged program, after the code is final.

## 3. Verification

- [x] 3.1 Bake the five test areas in point mode and in grid mode with the native baker;
  verify that no map file differs from the bakes before this change, only the reports.
- [x] 3.2 Run the checks of AGENTS.md for what the change touched, once, when the code is
  final; all exit 0.
- [x] 3.3 List in `acceptance.md` what was not tested.
