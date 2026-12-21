# Tasks

## 1. Branch

- [x] 1.1 Once `46-native-bake-fixes` is merged into `feature/python-to-rust`, create
  `change/48-terrain-on-real-data` from `feature/python-to-rust`; check that `git log -1`
  shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The test areas in grid mode

- [x] 2.1 Fetch the terrain of the five test areas for their grid tiles with each baker
  into its own data folder of this change; verify that the two fetches of an area hold the
  same tiles with the same bytes, and record per area the tiles, the bytes and the zooms.
- [x] 2.2 Bake city and terrain of the five areas in grid mode with both bakers into
  folders of this change; verify with `native/tests/byte_parity.py` that the native files
  equal the reference's, and record per area the files compared and every difference.

## 3. Two areas in one strip

- [x] 3.1 Fetch and bake Osaka and the local extra area Kobe with their terrain into one
  grid, in both orders, with both bakers; verify that the files of the two bakers are equal
  after each bake, and record from the reports how many anchors took their points from the
  other area's tile and how many tiles were brought up to date.
- [x] 3.2 Join one of the two areas' terrain with both bakers; verify that the joined files
  are equal.

## 4. An edge at the finest zoom

- [x] 4.1 With Mapterhorn's coverage index, find an area of at most 10 km by 10 km whose
  finest zoom has stored tiles beside absent ones, outside any country the project leaves
  out; record how it was found, its box and its tiles by zoom.
- [x] 4.2 Fetch and bake its terrain with both bakers; verify that the fetches hold the same
  tiles, that the terrain files are equal, and record the points without data and the points
  taken from a coarser zoom along the edge.
- [x] 4.3 Shoot terrain views across the edge, open every picture and judge it against the
  visual acceptance spec: no row of points at height 0 along the edge. Record one row per
  view in `acceptance.md`, naming every view not taken.

## 5. Verification

- [x] 5.1 If code changed, run the five checks named in `AGENTS.md` once, when it is final,
  and the native checks of `docs/native.md`; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested, and every difference left for a
  change of its own.
