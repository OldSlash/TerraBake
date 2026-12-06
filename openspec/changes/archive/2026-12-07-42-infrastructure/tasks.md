# Tasks

## 1. Branch and reference

- [x] 1.1 Create the branch `change/42-infrastructure` from the base branch `AGENTS.md` names,
  after 41-terrain-features is merged into it; verify `git log -1` shows the base's tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 Move the sets, joined files and terrain files of the five test areas and the grid
  strips from `data/baked/` to `data/baked-before/42-infrastructure/`; verify the copies with
  `tools/compare_bakes.py`.

## 2. Format

- [x] 2.1 In `src/citymap/schema.py` add the layer `infrastructure` (code 11), its class table
  with the type of every code, and the roles 2 line and 3 point; tests that the tables match
  the spec.
- [x] 2.2 Make the Python reader and `viewer/reader.js` check the infrastructure rows (one
  geometry per row, one vertex per point, two or more per line part) and refuse roles 2 and 3
  in other layers, naming the row group; tests in both.
- [x] 2.3 Add the golden file with infrastructure, its hand-written dump and the two damaged
  variants to `testdata/`; verify both readers' dumps equal it and both refuse the variants.
- [x] 2.4 Update "Data and formats" in `docs/ARCHITECTURE.md` (layer, roles, class table);
  verify it names code 11 and the roles.

## 3. Settings

- [x] 3.1 Add `[infrastructure] types` and `tolerance_m` to `src/citybake/settings.py`: names
  checked against the eighteen types, the header holding both only when types are chosen;
  tests for left out, empty, two types, an unknown name and a tolerance below 0.
- [x] 3.2 Describe both in the settings description and add a commented `[infrastructure]`
  section to `bake.toml` with every type and none chosen; verify the description's checks
  pass and the bake panel shows eighteen boxes, none ticked.

## 4. Bake

- [x] 4.1 Add `src/citybake/layers/infrastructure.py`: the features of the chosen types less
  those of the other layers and the bridge lines, kind from the table, geometry as given,
  height where stated, the report's figures; tests per rule, one per geometry, a class not in
  the table and a multi-geometry.
- [x] 4.2 Give infrastructure features whole to the tile owning the centre of their box,
  record their overhang, and copy them in the join into their block or the whole-map block;
  tests for a line across three tiles, a point on a tile corner and a joined set.
- [x] 4.3 Update `docs/ARCHITECTURE.md` (the bake of the layer, the setting, what the viewer
  draws of it) and
  `.agents/docs/data-facts.md` (bridge lines are copies of segments; the classes seen).

## 5. Viewer

- [x] 5.1 Read the layer in `viewer/reader.js` and `viewer/tools/dump.mjs`; verify both
  readers' dumps agree on every baked file and a test under Node loads a file with the layer.
- [x] 5.2 Add `viewer/infrastructure.js` and its Node test, and draw from it in
  `viewer/main.js` the large structures of the viewer spec (areas, power and aerialway lines,
  towers and pylons), nothing for other classes, honouring `?layers=`; add the counters; apply
  the stop rule of the design (if it does not fit, leave the task open, say so and ask the
  owner); verify the tests pass and a file without the layer gives the same picture as
  before.

## 6. Bake and measure

- [x] 6.1 Bake the five test areas with the shipped settings in point mode and in grid strips
  and join; verify with `tools/compare_bakes.py` that every file equals its copy in
  `data/baked-before/42-infrastructure/` byte for byte.
- [x] 6.2 Bake the five test areas with each type alone and with all types, into a folder of
  their own, in point mode and in grid strips, and join; record in `acceptance.md`, per area
  and case, the features, the bytes and percent added to the city file and to the city and
  terrain files together, for the joined file, the point set and the strips, and the largest
  overhang.
- [x] 6.3 Verify the conformance check and both readers' dumps on every file of task 6.2.
- [x] 6.4 Shoot the drawn structures from the all-types bake of task 6.2: per area one view
  of each drawn kind the area has (bridge outlines in Tokyo and Boston, piers and quays on
  water, power lines and towers in Tokyo, aerialways in Kamikōchi), adding views to
  `viewer/views.json` only where no existing view shows them; open every PNG and judge it
  against the `visual-acceptance` spec, one row per view in `acceptance.md`, naming every
  view not taken; also shoot one existing view of each area without the layer and verify it
  is unchanged.

## 7. Verification

- [x] 7.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`, `pyright`,
  `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the
  results in `acceptance.md`.
- [x] 7.2 Verify `openspec validate 42-infrastructure --strict --no-interactive` passes.
- [x] 7.3 List in `acceptance.md` what was not tested (at least: Linux; any machine other than
  this one; the drawing of the classes not drawn and every view not taken; a class or type a
  later release adds; an area outside the five and Kobe).

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/42-infrastructure/` and the folder of
  task 6.2 are removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/42-infrastructure` into the base branch.
