# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/03-format-measurement` from `main` after
  `change/02-probe-overture-data` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Geometry in the bake library

- [x] 2.1 Implement the local projection (radii at the box centre, south-west origin,
  metres per degree as output, trigonometry only for the constants); verify with tests
  for the corner, the 0.1 % distance bound against `geographiclib` on 1000 random pairs
  in each of the five boxes, the round trip, and bit-identical repeat.
- [x] 2.2 Implement rounding with halves away from zero; verify with the two halves of
  the spec and with negative values.
- [x] 2.3 Implement clipping by layer (lines cut, area layers intersected, buildings kept
  by bounding-box centre); verify with tests for each case of the spec.
- [x] 2.4 Implement simplification with protected vertices and cleaning; verify that a
  protected vertex on a straight run survives both, and that repeated and collinear
  unprotected vertices are removed.
- [x] 2.5 Implement ring validation with the unsimplified fallback, the "invalid
  geometry" count, the winding rule and ring roles; verify with a thin outline that
  breaks when simplified, a ring that breaks both ways, and a polygon with a courtyard.
- [x] 2.6 Add `bake.toml` with the layer tolerances; verify the library reads them and
  rejects a negative tolerance.

## 3. Prototypes and references

- [x] 3.1 Write the input step of the harness: read buildings, roads and rail of an area
  with pyarrow and run them through the geometry of group 2; verify feature counts in
  and out per area, with drops by reason.
- [x] 3.2 Write candidate A with its four variants; verify that every variant reads
  back exactly what was written, on a synthetic city and on Tokyo.
- [x] 3.3 Write candidate B with its two variants; verify exact read-back the same way,
  and that DuckDB opens the file and returns the same coordinates.
- [x] 3.4 Write the two references (raw size, flat aligned arrays); verify the flat
  arrays start on 8-byte boundaries.

## 4. Measurement

- [x] 4.1 Implement the grid run with sizes, best-of-five times, memory peaks and the
  Python share; verify on one area and one cell that every number is present and
  plausible.
- [x] 4.2 Run the whole grid for all five areas; verify every cell of every area has its
  numbers in the result file.
- [x] 4.3 Apply the fixed rule of the proposal to the numbers; verify by hand on the
  Tokyo and Osaka rows that the rule's outcome is what the report states.

## 5. Report

- [x] 5.1 Write `docs/reports/M1-format.md`: the machine and build, a table per area,
  what surprised, the spread of the timings, the result of the rule and the
  recommendation with its reason; verify that every number in it comes from the result
  file.
- [x] 5.2 Update `docs/ARCHITECTURE.md` with the geometry steps and their order; verify
  it links only to files in git.

## 6. Verification and acceptance

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright` and `pytest`; verify all
  four exit 0 with the real-data tests run.
- [x] 6.2 Write `acceptance.md` in this change folder: the check results, the exactness
  results of every candidate, the rule's outcome and the decision asked of the owner.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux; water and green
  layers; roads with spans; any reader other than the prototypes and DuckDB).

## Workflow follow-up

- The owner chooses the format from the report before change 04 starts.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-03-format-measurement`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/03-format-measurement` into `main`.
