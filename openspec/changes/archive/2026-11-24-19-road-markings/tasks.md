# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/19-road-markings`. Change 18 was applied just before
  and is not committed, so the branch starts from `change/18-terrain-file` (at the commit
  of change 17) with change 18's work in the working tree, as 17 was stacked on 16; verify
  `git log -1` shows that commit and `git status` lists only change 18's files and the
  OpenSpec changes.

## 2. Format

- [x] 2.1 Add the layer code 9 `road_points`, its kind table and the `marking` column to the
  schema, the writer, the Python reader, `reader.js` and both dumps; verify with tests in
  Python and under Node the scenarios "Unknown layer", "Layer absent", "Zebra in the dump"
  and "Unknown marking code read".
- [x] 2.2 Add road points of every kind and several marking codes to the golden files and
  write their dumps by hand; verify both readers print the hand-written dumps.

## 3. Bake

- [x] 3.1 Write the layer module reading `infrastructure` with the kind and marking tables;
  register it; verify on synthetic raw rows "Stop point kept", "Point outside the box",
  "Not a point", "Zebra from crossing markings", "Unmarked crossing", "Value with two
  parts", "Nothing said" and "Ladder variant".
- [x] 3.2 Add the road point figures to the report; verify "Markings counted" on a fixture.
- [x] 3.3 Describe the layer in the bake and format sections of `docs/ARCHITECTURE.md` with
  its decisions in the table; verify it links only to files in git.

## 4. Viewer

- [x] 4.1 Parse `?markings=` and add the markings switch; verify with `node --test` the
  parsing and that without it no markings mesh is built.
- [x] 4.2 Write the pure functions that build the lines along roads (which stretches, lanes
  from width, centre, lane and edge lines, dashes); verify with `node --test` "Footway
  without lines", "Lanes of a primary road", "Narrow street" and "Motorway carriageway".
- [x] 4.3 Build crosswalks and stop and give-way lines at the road points, finding the road
  by distance; verify with `node --test` "Zebra on a tertiary road", "Unmarked crossing"
  and "Stop line across a street".
- [x] 4.4 Draw ground markings and deck markings in two meshes in the drawing order, and put
  ground markings through the terrain cut; verify "Draw calls" in the page and "Street on
  a slope" with `node --test` on a synthetic slope.
- [x] 4.5 Add `--markings` to `viewer/tools/shoot.mjs`; verify with `node --test` the option
  parsing and the URL it builds.
- [x] 4.6 Describe markings in the viewer section of `docs/ARCHITECTURE.md` with the
  decisions in the table, and the shooting command in `AGENTS.md`; verify the docs link
  only to files in git.

## 5. Views and pictures

- [x] 5.1 Add the views `markings` for Tokyo, Osaka, Boston and Bangkok to
  `tools/find_views.py` at 250 m; run it; verify "View exists" and that
  `pytest tests/test_views.py` passes.
- [x] 5.2 Bake all five areas; verify the conformance check on every file, and record per
  area the road points written by kind and by marking code and the file size against
  change 18.
- [x] 5.3 Shoot every view without markings with `--compare` against the newest accepted set;
  verify "Plain views unchanged" and "No markings asked for".
- [x] 5.4 Shoot every view with `--markings --run 19/markings`, and the close views also with
  `--terrain`; look at every picture and judge it against the general checks and the
  marking items; verify one row per view in `acceptance.md`, with the draw calls,
  triangles and time to ready of the Tokyo and Osaka overviews and close views with and
  without markings.
- [x] 5.5 Change the starting values only where pictures ask for it, re-shoot until every
  view passes or is a recorded known issue, and copy the accepted images to
  `data/screens/accepted/19/`; verify one image per view.

## 6. Verification

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 6.2 List in `acceptance.md` what was not tested (at least: Linux; marking values absent
  from the five areas; Kamikōchi judged only by the general checks; lane counts against
  the real roads).

## Workflow follow-up

- The owner looks at the screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/19-road-markings` into `main`.
