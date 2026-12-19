# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/50-native-terrain-differences` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The cases

- [x] 2.1 Add a paired case of both bakers to `native/tests/terrain_parity.py` for: no city
  files, a spacing finer than the data, a strip of another spacing, two sources the fetch
  lacks, a source name with a wildcard inside it, a latitude beyond 85.0511°, and an area
  widened past its fetch; verify which of them differ today, record it in `acceptance.md`,
  and drop from the tasks below a case that does not differ.

## 3. The terrain bake

- [x] 3.1 Stop the native terrain bake when the area has no city files, and compare a
  strip's tiles by tool version, spacing and unit as the reference does; verify with the
  cases of 2.1 that both bakers stop with the same message and write nothing.
- [x] 3.2 Give the reference's warning for a spacing finer than the data, with its report
  entry and terminal lines; verify with the case of 2.1 that the report entries are equal.
- [x] 3.3 List copied sources in the reference's order, ~~match source names by the
  reference's rule~~ (dropped: the wildcard case does not differ, see 2.1), clip the latitude, and name the same tile when a bake stops; verify with
  the cases of 2.1 that the files and the messages are equal.
- [x] 3.4 Read only the footer of the strip's terrain tiles the bake did not write; verify
  on a synthetic strip of 500 tiles that the files written equal those before the change,
  and record the bake's time before and after (three runs each).
- [x] 3.5 Update `docs/terrain.md` and `docs/native.md`; verify that `docs/terrain.md` no
  longer records the order of sources as a difference.

## 4. Verification

- [x] 4.1 Bake the terrain of the five test areas in point mode, and of Bangkok in grid
  mode, with the native baker; verify that no file differs from the bakes of
  `46-native-bake-fixes` but the reports.
- [x] 4.2 Run the five checks named in `AGENTS.md` once, when the code is final, and the
  native checks of `docs/native.md`; all exit 0.
- [x] 4.3 List in `acceptance.md` what was not tested.
