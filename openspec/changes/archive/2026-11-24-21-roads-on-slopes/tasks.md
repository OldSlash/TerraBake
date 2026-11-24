# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/21-roads-on-slopes`. Changes 18 and 19 were applied
  before and are not committed, so the branch starts from `change/19-road-markings` (at
  the commit of change 17) with their work in the working tree, as 19 was stacked on 18;
  change 20 is planned and not applied. Verify `git log -1` shows that commit and
  `git status` lists only the files of changes 18 and 19 and the OpenSpec changes.

## 2. Level roads

- [x] 2.1 Give the terrain's ground the file's surface height (bilinear in the 5 m grid)
  beside the drawn ground's; verify with `node --test` that it equals the file's heights at
  its points and a plane's height anywhere on a plane.
- [x] 2.2 Write the pure function that makes a line level: points every 5 m at most on the
  edges where the surface or the drawn ground bends by more than 0.1 m, the surface height
  at every point, and the pull of every point; verify with `node --test` "Road over a
  hump", "Road on level ground", and that every pull is at least the drawn ground's rise
  over the ribbon at its cross section plus 0.3 m.
- [x] 2.3 Build level ribbons and cut and fill faces for stretches on the ground when
  terrain is given, in the ribbons' drawing order, each vertex with its pull; verify with
  `node --test` "Road along a slope" and "Road on an embankment", and that without terrain
  the geometry is the same as before.
- [x] 2.4 Anchor decks and trenches at the file's surface height; verify with
  `node --test` "Bridge end on a level road" and that the tests of change 18 on anchors
  still pass.
- [x] 2.5 Put ground markings on level roads with the ribbon's height and pull; verify with
  `node --test` "Crosswalk on a sloping street" and that lines along a road share the
  ribbon's points.
- [x] 2.6 Draw the level ribbons, faces and markings with a material that moves every
  vertex toward the camera by its pull in the vertex shader; verify in the browser that
  the page loads with and without terrain without console errors, and "Road cut into a
  slope" and "Road behind a ridge" in pictures (group 4).
- [x] 2.7 Describe level roads in the viewer section of `docs/ARCHITECTURE.md` with the
  decisions in the table; verify the docs link only to files in git.

## 3. View

- [x] 3.1 Add the view `slope-road` for Kamikōchi to `tools/find_views.py` at about 300 m;
  run it; verify "View exists" and that `pytest tests/test_views.py` passes.

## 4. Pictures

- [x] 4.1 Shoot every view without terrain, with and without markings, with `--compare`
  against `data/screens/accepted/19/plain` and `data/screens/accepted/19`; verify "Views
  without terrain unchanged" (the new Kamikōchi view has no accepted image yet).
- [x] 4.2 Shoot every view with `--terrain --run 21/terrain --compare data/screens/accepted/18`;
  look at every picture, every view that differs at full size, and judge it against the
  general checks, the terrain items and the road items on slopes; verify one row per view
  in `acceptance.md` with triangles and time to ready against change 18.
- [x] 4.3 Shoot the close views of markings with `--terrain --markings`; look at every
  picture; verify "Crosswalk on a sloping street" and the marking items.
- [x] 4.4 Look at Kobe (a local area) with terrain at Omote-Rokko, Shin-Kobe and Kitano,
  and measure again the slope across its three mountain roads as drawn; record the
  views' addresses and the figures in `acceptance.md`.
- [x] 4.5 Change the starting values only where pictures ask for it, re-shoot until every
  view passes or is a recorded known issue, and copy the accepted images to
  `data/screens/accepted/21/`; verify one image per view.

## 5. Verification

- [x] 5.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 5.2 List in `acceptance.md` what was not tested (at least: Linux; areas outside
  Japan with coarse elevation data, such as Bangkok's 30 m; frame rates; roads seen at
  grazing angles from inside a valley; Kobe being a local area, not a test area).

## Workflow follow-up

- The owner looks at the screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/21-roads-on-slopes` into `main`.
