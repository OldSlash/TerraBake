# Tasks

## 1. Branch

- [x] 1.1 Once `44-no-tile-index` is merged into `main`, create `change/45-world-bake-prep`
  from `main`; check that `git log -1` shows the tip of `main` and `git status` lists
  nothing but uncommitted OpenSpec changes. Done otherwise, as the owner ordered: 44 is not
  merged, and 45 is built on the branch `change/44-no-tile-index` over 44's uncommitted
  changes; the two are separated when 44 is committed.

## 2. Area given as tiles

- [x] 2.1 Read `tiles` in area files and take exactly those tiles for the fetch region, the
  size warning and the bake; verify with tests of two tiles, a refused file (point mode,
  empty, repeated, strip out of range, beside another outline) and that the existing area
  files give the same tiles as before.
- [x] 2.2 Describe the form in `docs/data-layout.md` and `docs/fetch.md`.

## 3. Plan

- [x] 3.1 Fetch Natural Earth 5.1.2's land, minor islands and countries once into
  `data/world/`; confirm on the files the field that names a country and the codes of the
  excluded ones.
- [x] 3.2 Add `world.toml`, the land rule and the choice of tiles (`--box`, `--cells`,
  `--tiles`, `--skip-tiles`, `--release`; `--country` comes in 6.1); verify with tests on a synthetic outline with a
  coast, an island and an excluded country, each way of choosing, a point line and a bad
  line.
- [x] 3.3 Group tiles into pieces by the download computed from the footers, write the area
  files, the catalogue file and the summary, and add `citybake world plan <name>`; verify on
  a synthetic release that the computed download equals what a fetch then reads.
- [x] 3.4 Write `docs/world.md`, link it from `docs/ARCHITECTURE.md`.

## 4. Run

- [x] 4.1 Add `citybake world run <name>` with `--pieces`, `--keep-raw` and `--workers`:
  fetch a piece once, bake it in steps of tile lists, remove the raw data when every tile is
  done, and the disk check; verify on a synthetic release that the files equal those of one
  bake of the same tiles.
- [x] 4.2 Read done tiles from the grid (release, settings, tool version in the header) and
  mark finished pieces; verify on a synthetic release that a run stopped during a fetch,
  during a step and between pieces, and started again, gives the same files as an
  uninterrupted one, that a complete raw fetch is not fetched again, and that no file outside
  the piece's raw folder is removed.
- [x] 4.3 Run a plan of chosen tiles into a finished grid, also from another release;
  verify with a test that deletes one tile and gets it back, and with one that replaces ten
  tiles from a synthetic newer release and leaves the rest as they were but for seam headers.
- [x] 4.4 Describe the run, the choice of tiles, steps and baking tiles again in
  `docs/world.md` and `docs/bake.md`.

## 5. Trial, not the world

- [x] 5.1 Make the plan of the whole world (about 0.9 GB of footers, no map data) and record
  its summary: pieces, tiles, download, km², estimated output.
- [x] 5.2 With `--box`, plan and run two or three small neighbouring pieces around Boston
  across a strip border, with chunk 2, 4 and 8 and different chunks per step; record time,
  peak memory, download, bytes per km², compare the seams, set the chunk size and the step,
  and correct the estimates in `docs/world.md`.
- [x] 5.3 In the same trial stop a run during a step and start it again, delete one tile and
  bake it again, and bake ten tiles again from a newer release if one exists; record that
  the unchanged tiles equal those of an uninterrupted run, the time lost to the stop, and
  the seams beside a replaced tile.
- [x] 5.4 Run one small piece at a high latitude and one at 180° of longitude; record what
  happens.
- [x] 5.5 Open the Boston strips in the viewer, look at the border between two pieces and at
  a replaced tile, and record the pictures looked at in `acceptance.md`.

## 6. Japan in 4 km tiles

- [x] 6.1 Add `--country` to the plan and write `tools/check_seams.py`; verify the tool with
  a synthetic grid of two tiles holding a bridge cut at their border, passing, failing when
  one anchor is changed, and reporting an open border.
- [x] 6.2 Make the plan `japan` (`--country JPN`, tile edge 4,000 m); record its summary
  (pieces, tiles, km², download per piece and total, estimated output) before running, and
  check that the free space on `D:` covers the largest piece with the space kept free.
- [x] 6.3 Run the plan to the end, stopping it on purpose once during a step and once during
  a fetch and starting it again; record time, peak memory, download, bytes of the grid and
  of the tiles, and the number of tiles and empty tiles.
- [x] 6.4 Read back every tile with the reader (its header, `cut_anchors` and
  `anchorless_rows` against the segment layer, its credit and sources) and check that
  `set.json` and the grid's notice list the release and every dataset the tiles name; list
  tiles that fail, there should be none.
- [x] 6.5 Run `tools/check_seams.py` on the whole grid; record the borders checked, the cut
  ends off the ground, the open borders (the coast, the plan's edge) and every failure.
  Also record what is found at a border between two strips: whether a line crosses it, and
  what the files hold there.
- [x] 6.6 From the cut ends off the ground, choose at least five tiles whose bridges cross a
  tile border, among them the largest bridges of the Tokyo, Osaka and Kobe areas, and
  record the tiles and the bridges. Copy the tiles and their neighbours' headers aside, bake
  those tiles again with a plan of `--tiles`, and check that every tile is as before byte
  for byte (same release), that `tools/check_seams.py` passes, and that the bridges'
  anchors in the neighbours' headers are those they were.
- [x] 6.7 Delete one of those tiles, bake it again, and check the same as in 6.6. Then bake
  one of them again from a newer release if one exists, and record what the seam step does
  to the neighbours' headers and whether `tools/check_seams.py` passes; if no newer release
  exists, say so and list it as not tested.
- [x] 6.8 Open the viewer on two of those bridges, before and after the tiles are baked
  again, with `?window` wide enough to hold the bridge and its neighbours, shoot each view,
  open every picture and judge it: the deck is not dipping to the ground at the border and
  the border has no step, and record one row per view in `acceptance.md`, with the views not
  taken.
- [x] 6.9 Write `docs/world.md` section "Japan" with the measured figures only, and the
  `tools/check_seams.py` command in `docs/bake.md`.

## 7. Verification

- [x] 7.1 Run the five checks named in `AGENTS.md`; all exit 0.
- [x] 7.2 List in the change what was not tested, the world run first among it.
