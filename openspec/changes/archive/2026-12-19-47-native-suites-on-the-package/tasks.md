# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/47-native-suites-on-the-package` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. Packages

- [x] 2.1 Stage the baker's package and the reader's package with
  `tools/package-native.ps1` from the release build; verify that each holds the files
  `docs/native.md` names for it, and that the packaged executable prints its version with
  only the Windows system folder on the path.

## 3. Suites on the packages

- [x] 3.1 Run `native/tests/abi.py` and `native/tests/game_abi.py` on the packaged
  libraries; verify that both end without a failure, and record their last lines in
  `acceptance.md`.
- [x] 3.2 Run `native/tests/snapshots.py`, `panel.py` and `workflows.py` on the packaged
  executable; verify that each ends without a failure. Where a check is of a behaviour
  `46-native-bake-fixes` changed on purpose, bring the suite in line with that change's
  specs and name the check in `acceptance.md`; where the code is at fault, fix the code and
  keep the check.
- [x] 3.3 Run `native/tests/readers.py` and `reports.py` on a paired bake of Kamikōchi;
  verify that the Python and browser readers read every native file.
- [x] 3.4 Run the three C# programs of `native/tests/` against the packages, the reader's
  smoke test with its companion and snapshot parts, and add to it a read of the header
  facts through a pinned snapshot; verify that every part ends without a failure and that
  the anchors read through the snapshot equal those read from the file.

## 4. Kills not yet tried

- [x] 4.1 Add to `native/tests/leftovers.py` a terrain bake, a join, a base map fetch and a
  publication killed during its final renames; verify for each that a second process
  started meanwhile stops, that nothing of the killed run is left after the command runs
  again, and that the result equals that of an undisturbed run.

## 5. Verification

- [x] 5.1 If code outside the suites changed, run the five checks named in `AGENTS.md`
  once, when it is final, and the native checks of `docs/native.md`; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested.
