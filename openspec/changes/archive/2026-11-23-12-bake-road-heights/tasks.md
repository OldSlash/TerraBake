# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/12-bake-road-heights` from `main` after
  `change/11-fetch-infrastructure` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Flags

- [x] 2.1 Read `is_indoor` and `is_covered` into spans of kinds 5 and 6 from the flags of the
  segment's subtype; verify the scenarios "Indoor footway" and "Covered rail" with tests.
- [x] 2.2 Set the one-way flag from the JSON copy of `access_restrictions`; verify the
  scenarios "Motorway carriageway" and "Bicycles only" with tests, and that the count on
  Tokyo equals the inspection's count of change 11.

## 3. Format

- [x] 3.1 Add `zs` and `oneway` to the segment columns and the span kinds 5 and 6 to the
  schema, the writer, the Python reader, `reader.js` and both dumps, with the length check
  of `zs`; verify with tests in Python and under Node that both readers return the
  scenario "Heights read back" and refuse "Heights of the wrong length".
- [x] 3.2 Add segments with heights, an empty `zs`, the one-way flag and indoor and covered
  spans to the golden files and write their dumps by hand; verify both readers print the
  hand-written dumps and the damaged variants still give the format error.
- [x] 3.3 Update the format section of `docs/ARCHITECTURE.md`; verify it links only to
  files in git.

## 4. Heights

- [x] 4.1 Add `[heights]` to `bake.toml` and its checked settings in the library (every value
  of the spec); verify a test refuses a negative clearance and the scenario "Height per
  level changed".
- [x] 4.2 Build the graph from the JSON copy of `connectors` (continuing ends, junctions,
  connectors inside a segment); verify on a synthetic graph of five segments that each
  connector is classified as the design says.
- [x] 4.3 Compute target heights per stretch; verify the scenarios "Road on the ground",
  "Level 2 deck" and "Bridge without a level".
- [x] 4.4 Find crossings without a shared connector and raise decks for clearance, lowest
  level first; verify "Road over rail" and "Three levels stacked" on synthetic lines.
- [x] 4.5 Lay transitions at the class's grade through continuing connectors, stop at
  junctions and record forced ramps; handle decks meeting tunnels and open approaches;
  verify "Ramp on the approach", "Long ramp", "Ramp over two segments", "Junction stops a
  ramp", "Deck into a tunnel" and "Underpass".
- [x] 4.6 Insert and protect ramp-end vertices, interpolate heights at clip points, and carry
  heights through simplification by vertex index; verify "Ramp end kept", "Heights before
  clipping" and a randomized test that every written height lies between the heights of
  the protected vertices around it.
- [x] 4.7 Describe the height rules in the bake section of `docs/ARCHITECTURE.md` and add the
  decisions to its table; verify it links only to files in git.

## 5. Report

- [x] 5.1 Add the height figures to the report; verify "Forced ramps listed" on a fixture and
  that one-way and span counts add up.

## 6. Viewer

- [x] 6.1 Draw ribbon vertices at the file's heights, keep tunnels hidden and stretches below
  0 flat, and remove the viewer's own deck heights, one-edge ramps and line-end matching;
  verify with `node --test` on golden segments that a deck, a ramp over three edges and a
  deck meeting a tunnel get the file's heights.
- [x] 6.2 Update the viewer section of `docs/ARCHITECTURE.md`; verify it links only to files
  in git.

## 7. Views

- [x] 7.1 Add the views `chidorigafuchi-portal` and `hama-rikyu-expressway` (Tokyo, landmark
  the Inner Circular Route with reference points 35.6887 N 139.7457 E and 35.6630 N
  139.7625 E) and `minatomachi`, `yodogawa-portal`, `nakanoshima-line` (Osaka, landmarks
  the Minatomachi exit near 34.668 N 135.4955 E, the Yodogawa-Sagan Line near 34.6945 N
  135.4642 E, the Keihan Nakanoshima Line near 34.6926 N 135.5076 E) to
  `tools/find_views.py`; run it; verify `pytest tests/test_views.py` passes.

## 8. Bake and pictures

- [x] 8.1 Bake all five areas; verify the conformance check passes on every file, and record
  per area the file size, the segment layer's size and the time of the new step against
  change 10.
- [x] 8.2 Shoot every view; verify the automatic checks pass and that images differ from
  `data/screens/accepted/10/` only where roads and rail are drawn, each difference
  explained in `acceptance.md`.
- [x] 8.3 Look at every screenshot and judge it against the general checks, the existing
  items and the height items; verify one row per view in `acceptance.md`, and that the
  ramps the pictures show as steps are the ones the report lists as forced.
- [x] 8.4 Change a height setting only where pictures ask for it, re-bake and re-shoot until
  every view passes or is a recorded known issue; copy the accepted images to
  `data/screens/accepted/12/`; verify one image per view.

## 9. Verification

- [x] 9.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 9.2 Record in `acceptance.md` per area: segments with heights, the grades by class
  (highest and 95th percentile), forced ramps, decks raised, clearances short, and the
  share of ramp edges steeper than 6 %, 25 % and 100 % against change 10.
- [x] 9.3 List in `acceptance.md` what was not tested (at least: Linux; clearance over water;
  heights against any survey; Bangkok, Kamikōchi and Boston judged only by the existing
  items).

## 10. Fixes after the first review

- [x] 10.1 Treat a tunnel stretch without a level below 0 as a passage at grade, with the
  target of its level; verify the scenario "Passage through a gate" and that a level −1
  tunnel still gets its portal.
- [x] 10.2 Keep a deck's height at a vertex it runs on through, land a deck or tunnel that
  ends inside a line on the ground at 0, hold a footway deck where it meets a tunnel;
  verify "Footbridge ending inside a sidewalk" and "Footbridge over a shared vertex".
- [x] 10.3 Keep footways, paths, cycleways and steps on the ground at their target where no
  deck or tunnel meets them, and let steps climb at their grade instead of holding a deck
  height; verify "Footbridge with stairs" and "Sidewalks stay on the ground".
- [x] 10.4 Re-bake all five areas; record the spikes and dips inside decks and footway ramps
  before and after, the passages at grade, and the steep ramps against the first apply;
  update `docs/ARCHITECTURE.md` and `acceptance.md`.

## Workflow follow-up

- The owner looks at the screenshots of the new views before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/12-bake-road-heights` into `main`.
